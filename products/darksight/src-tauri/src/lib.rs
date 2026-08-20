use serde_json::Value;
use std::env;
use std::io::{BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, ChildStdout, Command, Stdio};
use std::sync::Mutex;

const DARKSIGHT_PROTOCOL_VERSION: u64 = 2;

struct ServiceCommand {
    program: PathBuf,
    args: Vec<PathBuf>,
    description: String,
}

struct ServiceProcess {
    child: Child,
    stdin: ChildStdin,
    stdout: BufReader<ChildStdout>,
}

fn verify_protocol_response(response: &Value, description: &str) -> Result<(), String> {
    let version = response
        .pointer("/result/protocolVersion")
        .and_then(Value::as_u64);
    if version == Some(DARKSIGHT_PROTOCOL_VERSION) {
        return Ok(());
    }
    Err(format!(
        "Darksight refused {description}: the UI requires service protocol {DARKSIGHT_PROTOCOL_VERSION}, but the service reported {}. Rebuild the Darksight service and restart the app.",
        version.map_or_else(|| "no protocol version".to_string(), |value| value.to_string())
    ))
}

impl ServiceProcess {
    fn spawn() -> Result<Self, String> {
        let service = service_command()?;
        let mut child = Command::new(&service.program)
            .args(&service.args)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::inherit())
            .spawn()
            .map_err(|error| format!("could not start {}: {error}", service.description))?;
        let stdin = child
            .stdin
            .take()
            .ok_or_else(|| "darksight-service stdin unavailable".to_string())?;
        let stdout = child
            .stdout
            .take()
            .ok_or_else(|| "darksight-service stdout unavailable".to_string())?;
        let mut process = Self {
            child,
            stdin,
            stdout: BufReader::new(stdout),
        };
        process.verify_protocol(&service.description)?;
        Ok(process)
    }

    fn verify_protocol(&mut self, description: &str) -> Result<(), String> {
        let response = self.request(&serde_json::json!({
            "jsonrpc": "2.0",
            "id": "__darksight_host_handshake__",
            "method": "system.hello",
            "params": {},
        }))?;
        verify_protocol_response(&response, description)
    }

    fn request(&mut self, request: &Value) -> Result<Value, String> {
        serde_json::to_writer(&mut self.stdin, request)
            .map_err(|error| format!("could not encode request: {error}"))?;
        self.stdin
            .write_all(b"\n")
            .map_err(|error| format!("could not write request: {error}"))?;
        self.stdin
            .flush()
            .map_err(|error| format!("could not flush request: {error}"))?;
        let mut line = String::new();
        let bytes = self
            .stdout
            .read_line(&mut line)
            .map_err(|error| format!("could not read response: {error}"))?;
        if bytes == 0 {
            return Err("darksight-service closed its response stream".to_string());
        }
        serde_json::from_str(&line)
            .map_err(|error| format!("darksight-service returned invalid JSON: {error}"))
    }
}

impl Drop for ServiceProcess {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

struct ServiceState(Mutex<Option<ServiceProcess>>);

fn current_target_triple() -> Result<&'static str, String> {
    match env::consts::ARCH {
        "aarch64" => Ok("aarch64-apple-darwin"),
        "x86_64" => Ok("x86_64-apple-darwin"),
        architecture => Err(format!(
            "unsupported Darksight architecture: {architecture}"
        )),
    }
}

fn service_command() -> Result<ServiceCommand, String> {
    if let Some(value) = env::var_os("DARKSIGHT_SERVICE_PATH") {
        let path = PathBuf::from(value);
        if path.is_absolute() && path.is_file() {
            return Ok(ServiceCommand {
                description: path.display().to_string(),
                program: path,
                args: Vec::new(),
            });
        }
        return Err("DARKSIGHT_SERVICE_PATH must name an absolute regular file".to_string());
    }

    // Development always runs the TypeScript source. A previously compiled
    // sidecar can therefore never shadow the code being edited.
    if cfg!(debug_assertions) {
        let source = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../src/service/server.ts")
            .canonicalize()
            .map_err(|error| format!("could not locate the Darksight service source: {error}"))?;
        let program = env::var_os("DARKSIGHT_BUN_PATH")
            .map(PathBuf::from)
            .unwrap_or_else(|| PathBuf::from("bun"));
        return Ok(ServiceCommand {
            description: format!("{} {}", program.display(), source.display()),
            program,
            args: vec![source],
        });
    }

    let executable = env::current_exe()
        .map_err(|error| format!("could not locate Darksight executable: {error}"))?;
    let directory = executable
        .parent()
        .ok_or_else(|| "Darksight executable has no parent directory".to_string())?;
    let plain = directory.join("darksight-service");
    let targeted = directory.join(format!("darksight-service-{}", current_target_triple()?));
    let path = if plain.is_file() {
        plain
    } else if targeted.is_file() {
        targeted
    } else {
        return Err(format!(
            "darksight-service was not bundled beside {}",
            executable.display()
        ));
    };
    Ok(ServiceCommand {
        description: path.display().to_string(),
        program: path,
        args: Vec::new(),
    })
}

#[tauri::command]
fn darksight_request(
    state: tauri::State<'_, ServiceState>,
    request: Value,
) -> Result<Value, String> {
    let mut service = state
        .0
        .lock()
        .map_err(|_| "darksight-service state was poisoned".to_string())?;
    if service.is_none() {
        *service = Some(ServiceProcess::spawn()?);
    }
    let first = service
        .as_mut()
        .expect("service initialized above")
        .request(&request);
    if first.is_ok() {
        return first;
    }
    *service = Some(ServiceProcess::spawn()?);
    service
        .as_mut()
        .expect("service restarted above")
        .request(&request)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(ServiceState(Mutex::new(None)))
        .invoke_handler(tauri::generate_handler![darksight_request])
        .run(tauri::generate_context!())
        .expect("error while running darksight");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_a_stale_sidecar_before_forwarding_user_requests() {
        let stale = serde_json::json!({
            "jsonrpc": "2.0",
            "id": "__darksight_host_handshake__",
            "result": { "protocolVersion": 1 }
        });
        let error = verify_protocol_response(&stale, "stale-service").unwrap_err();
        assert!(error.contains("requires service protocol 2"));
        assert!(error.contains("reported 1"));
        assert!(error.contains("restart the app"));
    }

    #[test]
    fn accepts_the_current_service_protocol() {
        let current = serde_json::json!({
            "jsonrpc": "2.0",
            "id": "__darksight_host_handshake__",
            "result": { "protocolVersion": 2 }
        });
        assert!(verify_protocol_response(&current, "current-service").is_ok());
    }
}

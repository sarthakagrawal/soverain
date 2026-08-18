use serde_json::Value;
use std::env;
use std::fs;
use std::io::{BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, ChildStdout, Command, Stdio};
use std::sync::Mutex;

struct ServiceProcess {
    child: Child,
    stdin: ChildStdin,
    stdout: BufReader<ChildStdout>,
}

impl ServiceProcess {
    fn spawn() -> Result<Self, String> {
        let path = service_path()?;
        let mut child = Command::new(&path)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::inherit())
            .spawn()
            .map_err(|error| format!("could not start {}: {error}", path.display()))?;
        let stdin = child
            .stdin
            .take()
            .ok_or_else(|| "darksight-service stdin unavailable".to_string())?;
        let stdout = child
            .stdout
            .take()
            .ok_or_else(|| "darksight-service stdout unavailable".to_string())?;
        Ok(Self {
            child,
            stdin,
            stdout: BufReader::new(stdout),
        })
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

fn executable_candidate(directory: &Path) -> Option<PathBuf> {
    let exact = directory.join("darksight-service");
    if exact.is_file() {
        return Some(exact);
    }
    let entries = fs::read_dir(directory).ok()?;
    entries
        .filter_map(Result::ok)
        .map(|entry| entry.path())
        .find(|path| {
            path.is_file()
                && path
                    .file_name()
                    .and_then(|name| name.to_str())
                    .is_some_and(|name| name.starts_with("darksight-service-"))
        })
}

fn service_path() -> Result<PathBuf, String> {
    if let Some(value) = env::var_os("DARKSIGHT_SERVICE_PATH") {
        let path = PathBuf::from(value);
        if path.is_absolute() && path.is_file() {
            return Ok(path);
        }
        return Err("DARKSIGHT_SERVICE_PATH must name an absolute regular file".to_string());
    }
    let executable = env::current_exe()
        .map_err(|error| format!("could not locate Darksight executable: {error}"))?;
    let directory = executable
        .parent()
        .ok_or_else(|| "Darksight executable has no parent directory".to_string())?;
    executable_candidate(directory).ok_or_else(|| {
        format!(
            "darksight-service was not bundled beside {}",
            executable.display()
        )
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

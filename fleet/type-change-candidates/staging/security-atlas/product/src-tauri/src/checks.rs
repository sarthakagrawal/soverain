use serde::{Deserialize, Serialize};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

pub fn seconds() -> u64 { SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_secs() }
pub fn stamp() -> String { format!("{}", seconds()) }
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Check { Os, Filevault, Gatekeeper, Firewall, Updates, Locking }
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Observation { pub id: String, pub check: Check, pub status: String, pub value: String, pub observed_at: String, pub basis: String, pub consent_id: String }
pub fn command(path: &str, args: &[&str]) -> Result<String, String> {
    let mut child = Command::new(path).args(args).stdout(Stdio::piped()).stderr(Stdio::null()).spawn().map_err(|_| "The system check could not start.")?;
    let started = Instant::now();
    loop {
        if child.try_wait().map_err(|_| "Cannot inspect check process.")?.is_some() { break; }
        if started.elapsed() > Duration::from_secs(8) { let _ = child.kill(); let _ = child.wait(); return Err("The system check timed out.".into()); }
        std::thread::sleep(Duration::from_millis(20));
    }
    let output = child.wait_with_output().map_err(|_| "The system check did not return a result.")?;
    if !output.status.success() || output.stdout.len() > 10_000 { return Err("This setting could not be determined.".into()); }
    Ok(String::from_utf8_lossy(&output.stdout).trim().to_string())
}
pub fn run(check: Check, consent: &str) -> Observation {
    let result = match check {
        Check::Os => command("/usr/bin/sw_vers", &["-productVersion"]),
        Check::Filevault => command("/usr/bin/fdesetup", &["status"]),
        Check::Gatekeeper => command("/usr/sbin/spctl", &["--status"]),
        Check::Firewall => command("/usr/libexec/ApplicationFirewall/socketfilterfw", &["--getglobalstate"]),
        Check::Updates => command("/usr/bin/defaults", &["read", "/Library/Preferences/com.apple.SoftwareUpdate", "AutomaticCheckEnabled"]),
        Check::Locking => command("/usr/bin/defaults", &["-currentHost", "read", "com.apple.screensaver", "askForPassword"]),
    };
    let (value, status) = match result {
        Err(error) => (error, "unknown"),
        Ok(value) => {
            let status = match check {
                Check::Filevault if value.contains("FileVault is On") => "protected",
                Check::Filevault if value.contains("FileVault is Off") => "attention",
                Check::Gatekeeper if value.contains("assessments enabled") => "protected",
                Check::Gatekeeper if value.contains("assessments disabled") => "attention",
                Check::Firewall if value.contains("State = 1") => "protected",
                Check::Firewall if value.contains("State = 0") => "attention",
                _ => "unknown",
            };
            (value, status)
        }
    };
    Observation { id: format!("o-{}", uuid::Uuid::new_v4()), check, status: status.into(), value, observed_at: stamp(), basis: "observation".into(), consent_id: consent.into() }
}
pub fn firewall_change(enable: bool) -> Result<(), String> {
    let script = if enable { "do shell script \"/usr/libexec/ApplicationFirewall/socketfilterfw --setglobalstate on\" with administrator privileges" } else { "do shell script \"/usr/libexec/ApplicationFirewall/socketfilterfw --setglobalstate off\" with administrator privileges" };
    let result = Command::new("/usr/bin/osascript").args(["-e", script]).stdout(Stdio::null()).stderr(Stdio::null()).status().map_err(|_| "macOS authorization could not start.")?;
    if !result.success() { return Err("The administrator action was cancelled or failed.".into()); } Ok(())
}
pub fn loopback_listener() -> Result<(), String> {
    let output = command("/usr/sbin/lsof", &["-nP", "-iTCP:1234", "-sTCP:LISTEN"])?;
    let rows: Vec<_> = output.lines().skip(1).collect();
    if rows.is_empty() || rows.iter().any(|line| !line.contains("127.0.0.1:1234")) { return Err("The model server must listen only on 127.0.0.1:1234.".into()); } Ok(())
}

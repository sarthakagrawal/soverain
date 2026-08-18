#[cfg(any(target_os = "linux", test))]
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
mod implementation;

#[cfg(not(target_os = "linux"))]
use super::{RevokeArgs, RunArgs};

#[cfg(target_os = "linux")]
pub use implementation::{probe_json, revoke, run};

#[cfg(not(target_os = "linux"))]
pub fn probe_json(protocol: &str) -> String {
    format!(
        "{{\"protocol\":\"{protocol}\",\"platform\":\"{}\",\"certifiable\":false,\"nativeNamespaces\":false,\"landlockAbi\":null,\"seccomp\":false,\"cgroupV2\":false,\"pidfd\":false,\"reason\":\"linux-required\"}}",
        std::env::consts::OS,
    )
}

#[cfg(not(target_os = "linux"))]
pub fn run(_arguments: RunArgs) -> Result<(), String> {
    Err("certified containment requires Linux".into())
}

#[cfg(not(target_os = "linux"))]
pub fn revoke(_arguments: &RevokeArgs) -> Result<(), String> {
    Err("native cgroup revocation requires Linux".into())
}

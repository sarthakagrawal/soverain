use super::{backend::{Backend,Request},vault};
use serde_json::{json,Value};
use std::{fs,sync::Arc,time::{Duration,Instant}};

fn request(backend:&Backend,op:&str,rev:Option<u64>,data:Value)->Result<Value,String>{
    backend.request(Request{operation:op.into(),expected_revision:rev,request_id:uuid::Uuid::new_v4().to_string(),data})
}
fn revision(value:&Value)->u64{value["state"]["revision"].as_u64().unwrap()}

#[test]
#[ignore]
fn native_assessment_recovery_authorization_and_lock_flow(){
    let dir=tempfile::tempdir().unwrap();let root=dir.path().canonicalize().unwrap();
    std::env::set_var("ATLAS_DATA_ROOT",&root);
    let backend=Arc::new(Backend::new().unwrap());
    assert!(Backend::new().err().unwrap().contains("already open"));
    assert!(request(&backend,"explain",None,Value::Null).unwrap_err().contains("gated"));
    let created=request(&backend,"create",None,json!({"passphrase":"Synthetic vault test passphrase"})).unwrap();
    let recovery=created["recoveryKey"].as_str().unwrap();assert_eq!(revision(&created),0);
    let id=uuid::Uuid::new_v4().to_string();
    let data=json!({"operation":"notes","profileId":"personal","notes":"ATLAS_PRIVATE_NATIVE_CANARY_740519"});
    let changed=backend.request(Request{operation:"mutate".into(),expected_revision:Some(0),request_id:id.clone(),data:data.clone()}).unwrap();
    assert_eq!(revision(&changed),1);
    let retry=backend.request(Request{operation:"mutate".into(),expected_revision:Some(0),request_id:id.clone(),data}).unwrap();
    assert_eq!(revision(&retry),1);
    assert!(backend.request(Request{operation:"mutate".into(),expected_revision:Some(0),request_id:id,data:json!({"operation":"profile","name":"Forged","jurisdiction":"US"})}).is_err());
    assert!(request(&backend,"mutate",Some(0),json!({"operation":"notes","profileId":"personal","notes":"stale"})).is_err());
    assert!(request(&backend,"shell",Some(1),json!({"command":"any"})).is_err());
    let observed=request(&backend,"checks",Some(1),json!({"checks":["os"]})).unwrap();assert_eq!(observed["state"]["observations"].as_array().unwrap().len(),1);
    let proposed=request(&backend,"propose",Some(revision(&observed)),json!({"kind":"locking"})).unwrap();
    let locked_fast=request(&backend,"approve",Some(revision(&observed)),json!({"proposalId":proposed["proposal"]["id"]})).unwrap();
    assert_eq!(locked_fast["state"]["lockMinutes"],1);
    let action=locked_fast["state"]["nativeActions"][0]["id"].clone();
    let rolled=request(&backend,"rollback",Some(revision(&locked_fast)),json!({"actionId":action})).unwrap();assert_eq!(rolled["state"]["lockMinutes"],5);
    let proposed=request(&backend,"propose",Some(revision(&rolled)),json!({"kind":"backup"})).unwrap();
    let backed=request(&backend,"approve",Some(revision(&rolled)),json!({"proposalId":proposed["proposal"]["id"]})).unwrap();
    let files=request(&backend,"backups",Some(revision(&backed)),Value::Null).unwrap();let name=files["backups"][0].clone();
    let changed=request(&backend,"mutate",Some(revision(&backed)),json!({"operation":"notes","profileId":"personal","notes":"changed after backup"})).unwrap();
    let restored=request(&backend,"restore",Some(revision(&changed)),json!({"backupId":name,"credential":recovery,"recovery":true})).unwrap();
    assert_eq!(restored["view"]["profile"]["notes"],"ATLAS_PRIVATE_NATIVE_CANARY_740519");assert!(revision(&restored)>revision(&changed));
    let changed_key=request(&backend,"change-passphrase",Some(revision(&restored)),json!({"passphrase":"New synthetic vault passphrase"})).unwrap();
    let entered=Arc::new(std::sync::Barrier::new(2));let resume=Arc::new(std::sync::Barrier::new(2));
    backend.pause_at("guardian-before-grant",entered.clone(),resume.clone());
    let other=backend.clone();let rev=revision(&changed_key);
    let enrolling=std::thread::spawn(move||request(&other,"guardian",Some(rev),json!({"checks":["os"],"repairPermissions":true})));
    entered.wait();request(&backend,"pause-guardian",None,Value::Null).unwrap();resume.wait();
    assert!(enrolling.join().unwrap().unwrap_err().contains("paused"));
    assert_eq!(request(&backend,"status",None,Value::Null).unwrap()["guardian"],false);
    let paused=request(&backend,"view",None,Value::Null).unwrap();
    let reconciled=request(&backend,"inbox",Some(revision(&paused)),Value::Null).unwrap();
    assert!(reconciled["state"]["consents"].as_array().unwrap().iter().filter(|c|c["mode"]=="guardian").all(|c|c["revoked"]==true));
    let guardian=request(&backend,"guardian",Some(revision(&reconciled)),json!({"checks":["os"],"repairPermissions":false})).unwrap();
    request(&backend,"lock",None,Value::Null).unwrap();
    assert!(request(&backend,"view",None,Value::Null).is_err());
    request(&backend,"pause-guardian",None,Value::Null).unwrap();
    assert_eq!(request(&backend,"status",None,Value::Null).unwrap()["guardian"],false);
    let pending_envelope=fs::read(fs::read_dir(root.join("inbox")).unwrap().next().unwrap().unwrap().path()).unwrap();
    let unlocked=request(&backend,"unlock",None,json!({"credential":recovery,"recovery":true})).unwrap();assert_eq!(revision(&unlocked),revision(&guardian));
    let merged=request(&backend,"inbox",Some(revision(&unlocked)),Value::Null).unwrap();
    assert!(merged["state"]["consents"].as_array().unwrap().iter().any(|c|c["mode"]=="guardian"&&c["revoked"]==true));
    let contents=vault::read_vault(&root.join("vault.atlas")).unwrap();assert!(!contents.windows(20).any(|w|w==b"ATLAS_PRIVATE_NATIVE"));
    assert!(vault::Vault::unlock(&contents,"Synthetic vault test passphrase",false).is_err());
    assert!(vault::Vault::unlock(&contents,"New synthetic vault passphrase",false).is_ok());
    let other=backend.clone();let running=std::thread::spawn(move||request(&other,"query",None,json!({"mode":"written","selector":"^profile-report"})));
    std::thread::sleep(Duration::from_millis(80));request(&backend,"lock",None,Value::Null).unwrap();
    assert!(running.join().unwrap().is_err());assert_eq!(request(&backend,"status",None,Value::Null).unwrap()["locked"],true);
    let unlocked=request(&backend,"unlock",None,json!({"credential":recovery,"recovery":true})).unwrap();
    let entered=Arc::new(std::sync::Barrier::new(2));let resume=Arc::new(std::sync::Barrier::new(2));
    backend.pause_at("restore-before-commit",entered.clone(),resume.clone());
    let other=backend.clone();let rev=revision(&unlocked);let credential=recovery.to_string();let backup=name.clone();
    let restoring=std::thread::spawn(move||request(&other,"restore",Some(rev),json!({"backupId":backup,"credential":credential,"recovery":true})));
    entered.wait();request(&backend,"lock",None,Value::Null).unwrap();resume.wait();
    assert!(restoring.join().unwrap().is_err());
    assert_eq!(request(&backend,"status",None,Value::Null).unwrap()["locked"],true);
    assert!(request(&backend,"view",None,Value::Null).is_err());
    assert!(vault::Vault::unlock(&vault::read_vault(&root.join("vault.atlas")).unwrap(),"New synthetic vault passphrase",false).is_ok());
    let unlocked=request(&backend,"unlock",None,json!({"credential":recovery,"recovery":true})).unwrap();
    let restored=request(&backend,"restore",Some(revision(&unlocked)),json!({"backupId":name,"credential":recovery,"recovery":true})).unwrap();
    vault::atomic_write(&root.join("inbox/orphaned.sealed"),&pending_envelope).unwrap();
    let reconciled=request(&backend,"inbox",Some(revision(&restored)),Value::Null).unwrap();
    assert_eq!(reconciled["quarantined"],1);
    let retained=fs::read(fs::read_dir(root.join("quarantine")).unwrap().next().unwrap().unwrap().path()).unwrap();
    assert_eq!(retained,pending_envelope);assert_eq!(fs::read_dir(root.join("inbox")).unwrap().count(),0);
    assert!(request(&backend,"view",None,Value::Null).is_ok());
    for entry in fs::read_dir(&root).unwrap().flatten(){if entry.path().is_file(){let bytes=fs::read(entry.path()).unwrap();assert!(!bytes.windows(20).any(|w|w==b"ATLAS_PRIVATE_NATIVE"));}}
}

#[test]
#[ignore]
fn native_worker_denies_files_and_external_network(){
    let app=std::path::Path::new(env!("CARGO_MANIFEST_DIR")).parent().unwrap();
    let dir=tempfile::tempdir().unwrap();let denied=dir.path().join("must-not-exist");
    let script="let writeDenied=false,networkDenied=false;try{await Bun.write(process.env.ATLAS_DENIED_PATH,'canary')}catch{writeDenied=true}try{await fetch('https://example.com',{signal:AbortSignal.timeout(3000)})}catch{networkDenied=true}if(!writeDenied||!networkDenied)process.exit(2);";
    let start=Instant::now();let status=std::process::Command::new("/usr/bin/sandbox-exec").args(["-p","(version 1)(allow default)(deny file-write*)(deny network*)(allow network-outbound (remote tcp \"localhost:1234\"))","/Users/atlantic-01/.bun/bin/bun","-e",script]).current_dir(app).env("ATLAS_DENIED_PATH",&denied).status().unwrap();
    assert!(status.success());assert!(!denied.exists());assert!(start.elapsed()<Duration::from_secs(10));
}

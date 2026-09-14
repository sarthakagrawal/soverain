use crate::{checks::{self, Check}, vault::{self, Vault}};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{collections::BTreeMap, fs, io::{Read, Write}, path::PathBuf, process::{Command, Stdio}, sync::{Arc, Mutex, atomic::{AtomicBool, AtomicU64, Ordering}}, time::{Duration, Instant}};
use tauri::Emitter;
use tauri_plugin_notification::NotificationExt;
use zeroize::Zeroizing;

const ADMIN_QUALIFIED: bool = false;
const BIOMETRIC_QUALIFIED: bool = false;
const PRIVATE_INFERENCE_QUALIFIED: bool = false;
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Request { pub operation: String, pub expected_revision: Option<u64>, pub request_id: String, pub data: Value }
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct Proposal { id: String, kind: String, revision: u64, expires: u64, before: String, effects: String, recovery: String }
struct Guardian { checks: Vec<Check>, expires: u64, id: String, public: [u8; 32], signing_public: [u8; 32], signing_secret: Zeroizing<[u8; 64]>, next: Instant, last: String, permissions: bool, notifications: bool }
pub struct Backend {
    _process_lock: fs::File,
    vault: Mutex<Option<Vault>>, pub root: PathBuf, app_root: PathBuf, stack: PathBuf, bun: PathBuf,
    busy: AtomicBool, epoch: AtomicU64, operation_epoch: AtomicU64, children: Mutex<Vec<u32>>, touched: Mutex<Instant>, timeout: AtomicU64,
    proposals: Mutex<BTreeMap<String, Proposal>>, guardian: Mutex<Option<Guardian>>, guardian_epoch: AtomicU64, public_busy: AtomicBool,
    #[cfg(test)]
    test_pause: Mutex<Option<(&'static str, Arc<std::sync::Barrier>, Arc<std::sync::Barrier>)>>,
}
impl Backend {
    pub fn new() -> Result<Self, String> {
        let app_root = PathBuf::from(std::env::var("ATLAS_APP_ROOT").unwrap_or_else(|_| env!("CARGO_MANIFEST_DIR").trim_end_matches("/src-tauri").to_string())).canonicalize().map_err(|_| "Cannot locate the app source.")?;
        let root = PathBuf::from(std::env::var("ATLAS_DATA_ROOT").unwrap_or_else(|_| app_root.join(".local/vault").to_string_lossy().into_owned()));
        vault::safe_directory(&root)?;
        let process_lock = vault::process_lock(&root)?;
        let stack = PathBuf::from(std::env::var("SOVERAIN2_ROOT").map_err(|_| "Launch through the canonical Security Atlas launcher.")?).canonicalize().map_err(|_| "Cannot locate canonical Soverain.")?;
        let bun = PathBuf::from(std::env::var("ATLAS_BUN").unwrap_or_else(|_| "/Users/atlantic-01/.bun/bin/bun".into())).canonicalize().map_err(|_| "Bun 1.3.10 is required.")?;
        Ok(Self { _process_lock: process_lock, vault: Mutex::new(None), root, app_root, stack, bun, busy: AtomicBool::new(false), epoch: AtomicU64::new(0), operation_epoch: AtomicU64::new(0), children: Mutex::new(vec![]), touched: Mutex::new(Instant::now()), timeout: AtomicU64::new(300), proposals: Mutex::new(BTreeMap::new()), guardian: Mutex::new(None), guardian_epoch: AtomicU64::new(0), public_busy: AtomicBool::new(false), #[cfg(test)] test_pause: Mutex::new(None) })
    }
    #[cfg(test)]
    pub fn pause_at(&self, phase: &'static str, entered: Arc<std::sync::Barrier>, resume: Arc<std::sync::Barrier>) { *self.test_pause.lock().unwrap() = Some((phase, entered, resume)); }
    #[cfg(test)]
    fn checkpoint(&self, phase: &str) {
        let pause = { let mut slot = self.test_pause.lock().unwrap(); if slot.as_ref().is_some_and(|p| p.0 == phase) { slot.take() } else { None } };
        if let Some((_, entered, resume)) = pause { entered.wait(); resume.wait(); }
    }
    fn path(&self) -> PathBuf { self.root.join("vault.atlas") }
    pub fn lock(&self) {
        self.epoch.fetch_add(1, Ordering::SeqCst);
        let mut children=self.children.lock().unwrap();
        for id in children.drain(..) { let _ = Command::new("/bin/kill").args(["-TERM", &id.to_string()]).status(); }
        *self.vault.lock().unwrap() = None; drop(children); self.proposals.lock().unwrap().clear();
    }
    fn worker(&self, operation: &str, docs: &BTreeMap<String, String>, data: Value) -> Result<Value, String> {
        let epoch = if operation=="encode" {self.epoch.load(Ordering::SeqCst)} else {self.operation_epoch.load(Ordering::SeqCst)};
        let mut children=self.children.lock().unwrap();
        if self.epoch.load(Ordering::SeqCst)!=epoch {return Err("The vault locked; this request was cancelled.".into());}
        let mut child = Command::new("/usr/bin/sandbox-exec").args(["-p", "(version 1)(allow default)(deny file-write*)(deny network*)(allow network-outbound (remote tcp \"localhost:1234\"))"])
            .arg(&self.bun).arg(self.app_root.join("src/worker.ts")).current_dir(&self.app_root)
            .env_clear().env("PATH", "/usr/bin:/bin:/usr/sbin:/sbin").env("SOVERAIN2_ROOT", &self.stack)
            .stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null()).spawn().map_err(|_| "Cannot start the isolated local worker.")?;
        let id = child.id(); children.push(id); drop(children);
        let input = Zeroizing::new(serde_json::to_vec(&json!({"operation":operation,"documents":docs,"data":data})).map_err(|_| "Invalid request.")?);
        let mut stdin = child.stdin.take().ok_or("Worker input unavailable.")?;
        if stdin.write_all(&input).is_err() { let _ = child.kill(); let _ = child.wait(); self.children.lock().unwrap().retain(|p| *p != id); return Err("The isolated worker could not accept input.".into()); } drop(stdin);
        let output = child.wait_with_output().map_err(|_| "The local worker was interrupted.")?;
        self.children.lock().unwrap().retain(|p| *p != id);
        if self.epoch.load(Ordering::SeqCst) != epoch { return Err("The vault locked; private work was cancelled.".into()); }
        let bytes = Zeroizing::new(output.stdout);
        if bytes.len() > 30_000_000 { return Err("Worker response exceeds the limit.".into()); }
        let envelope: Value = serde_json::from_slice(&bytes).map_err(|_| "The isolated worker did not return a valid response.")?;
        if envelope["ok"] != true { return Err(envelope["error"].as_str().unwrap_or("Local operation failed.").to_string()); }
        Ok(envelope["result"].clone())
    }
    fn snapshot(&self, expected: Option<u64>) -> Result<(vault::PrivateDocuments, u64), String> {
        let guard = self.vault.lock().unwrap(); let v = guard.as_ref().ok_or("Unlock the vault first.")?;
        if expected.is_some() && expected != Some(v.revision) { return Err("The situation changed. Review the current revision and try again.".into()); }
        Ok((vault::PrivateDocuments(v.documents.clone()), v.revision))
    }
    fn commit(&self, output: &mut Value, previous: u64, receipt: Option<(String, String)>) -> Result<(), String> {
        let mut guard = self.vault.lock().unwrap(); let v = guard.as_mut().ok_or("The vault locked.")?;
        if self.epoch.load(Ordering::SeqCst)!=self.operation_epoch.load(Ordering::SeqCst) {return Err("The vault locked; this request was cancelled.".into());}
        if v.revision != previous { return Err("The vault revision changed.".into()); }
        let mut docs: BTreeMap<String, String> = serde_json::from_value(output["documents"].take()).map_err(|_| "Invalid logical files.")?;
        if let Some((id, hash)) = receipt { docs.insert(format!("receipts/{id}.rn"), format!("{{<^request {{<^identifier {id}>}}{{<^digest {hash}>}}>}}\n")); }
        let next_revision = output["state"]["revision"].as_u64().ok_or("Missing revision.")?;
        let mut old = std::mem::replace(&mut v.documents, docs);
        v.revision = next_revision;
        self.timeout.store(output["state"]["lockMinutes"].as_u64().unwrap_or(5) * 60, Ordering::SeqCst);
        let saved = v.bytes().and_then(|bytes| vault::atomic_write(&self.path(), &bytes));
        vault::clear_documents(&mut old);
        if let Err(error) = saved { *guard = None; self.epoch.fetch_add(1, Ordering::SeqCst); return Err(error); } Ok(())
    }
    fn record(&self, docs: &BTreeMap<String, String>, data: Value, revision: u64, receipt: (String,String)) -> Result<Value, String> {
        let mut output = self.worker("record", docs, data)?; self.commit(&mut output, revision, Some(receipt))?; Ok(output)
    }
    fn repair_permissions(&self) -> Result<(), String> {
        use std::os::unix::fs::PermissionsExt;
        vault::safe_directory(&self.root)?;
        for directory in [&self.root, &self.root.join("backups"), &self.root.join("inbox"), &self.root.join("quarantine")] {
            if !directory.exists() { continue; } vault::safe_directory(directory)?;
            for entry in fs::read_dir(directory).map_err(|_| "Cannot inspect app storage.")? {
                let entry = entry.map_err(|_| "Cannot inspect app file.")?; let path = entry.path();
                if entry.file_type().map_err(|_| "Cannot inspect app file.")?.is_symlink() { return Err("A symbolic link in app storage needs review.".into()); }
                if path.is_file() && [Some("atlas"), Some("sealed")].contains(&path.extension().and_then(|s| s.to_str())) {
                    fs::set_permissions(&path, fs::Permissions::from_mode(0o600)).map_err(|_| "Cannot repair app file permissions.")?;
                    if fs::metadata(&path).map_err(|_| "Cannot verify permissions.")?.permissions().mode() & 0o777 != 0o600 { return Err("Permission verification failed.".into()); }
                }
            }
        } Ok(())
    }
    fn seal_revocation(&self, grant: &Guardian) -> Result<(), String> {
        let value = self.worker("encode", &BTreeMap::new(), json!({"consentId":grant.id,"observations":[],"revokedAt":checks::stamp()}))?;
        let sealed = vault::seal_inbox(&grant.public, value["source"].as_str().ok_or("Guardian stopped; revocation record needs review.")?.as_bytes())?;
        let signed = vault::sign_envelope(&grant.signing_public, &grant.signing_secret, &sealed);
        vault::atomic_write(&self.root.join("inbox").join(format!("{}.sealed", uuid::Uuid::new_v4())), &signed)
    }
    pub fn request(&self, mut request: Request) -> Result<Value, String> {
        uuid::Uuid::parse_str(&request.request_id).map_err(|_| "Invalid request identifier.")?;
        let guardian_epoch = self.guardian_epoch.load(Ordering::SeqCst);
        if request.operation == "lock" { self.lock(); return Ok(json!({"locked":true})); }
        if request.operation == "activity" { *self.touched.lock().unwrap() = Instant::now(); return Ok(json!({"ok":true})); }
        if request.operation == "pause-guardian" {
            let grant = { let mut guard = self.guardian.lock().unwrap(); self.guardian_epoch.fetch_add(1, Ordering::SeqCst); guard.take() };
            if self.busy.load(Ordering::SeqCst) || self.vault.lock().unwrap().is_none() {
                if let Some(g)=grant { self.seal_revocation(&g)?; }
                return Ok(json!({"paused":true,"recordPending":true}));
            }
        }
        if request.operation == "public-status" { return Ok(self.public_status()); }
        if request.operation.starts_with("biometric-") && !BIOMETRIC_QUALIFIED {return Err("Biometric unlocking requires a signed build and qualified Keychain access.".into());}
        if request.operation == "status" { return Ok(json!({"exists":self.path().exists(),"locked":self.vault.lock().unwrap().is_none(),"guardian":self.guardian.lock().unwrap().is_some(),"adminQualified":ADMIN_QUALIFIED,"inferenceQualified":PRIVATE_INFERENCE_QUALIFIED,"storage":self.root})); }
        if request.operation == "explain" && !PRIVATE_INFERENCE_QUALIFIED { return Err("Private model guidance is gated until runtime privacy and independent advice checks pass. Assessment and the sourced manual plan remain available.".into()); }
        if self.busy.swap(true, Ordering::SeqCst) { return Err("One private operation is already running.".into()); }
        struct Reset<'a>(&'a AtomicBool); impl Drop for Reset<'_> { fn drop(&mut self) { self.0.store(false, Ordering::SeqCst); } }
        let _reset = Reset(&self.busy); *self.touched.lock().unwrap() = Instant::now();
        self.operation_epoch.store(self.epoch.load(Ordering::SeqCst),Ordering::SeqCst);
        if request.operation == "demo" { self.lock(); self.operation_epoch.store(self.epoch.load(Ordering::SeqCst),Ordering::SeqCst); let data=if request.data.is_null(){json!("demo")}else{request.data}; let mut output = self.worker("initialize", &BTreeMap::new(), data)?; output["documents"].take(); return Ok(output); }
        if request.operation == "create" {
            if self.path().exists() { return Err("A vault already exists here.".into()); }
            let password = Zeroizing::new(request.data["passphrase"].take().as_str().ok_or("Missing passphrase.")?.to_string());
            let mut output = self.worker("initialize", &BTreeMap::new(), Value::Null)?;
            let docs = serde_json::from_value(output["documents"].take()).map_err(|_| "Invalid initial vault.")?;
            let (v, recovery) = Vault::create(&password, docs)?; vault::atomic_write(&self.path(), &v.bytes()?)?;
            let mut guard=self.vault.lock().unwrap(); if self.epoch.load(Ordering::SeqCst)!=self.operation_epoch.load(Ordering::SeqCst) {return Err("Vault creation finished encrypted; unlock again to continue.".into());} *guard = Some(v); output["recoveryKey"] = json!(recovery.as_str()); return Ok(output);
        }
        if request.operation == "unlock" {
            let credential = Zeroizing::new(request.data["credential"].take().as_str().ok_or("Missing credential.")?.to_string());
            let bytes = vault::read_vault(&self.path())?;
            let v = Vault::unlock(&bytes, &credential, request.data["recovery"] == true)?;
            let mut output = self.worker("view", &v.documents, Value::Null)?; output["documents"].take();
            self.timeout.store(output["state"]["lockMinutes"].as_u64().unwrap_or(5) * 60, Ordering::SeqCst);
            let mut guard=self.vault.lock().unwrap(); if self.epoch.load(Ordering::SeqCst)!=self.operation_epoch.load(Ordering::SeqCst) {return Err("Unlock cancelled by lock.".into());} *guard = Some(v); return Ok(output);
        }
        if request.operation == "biometric-unlock" {
            let capsule=vault::read_bounded(&self.root.join("biometric.keyref"),16)?;
            let account=uuid::Uuid::from_slice(&capsule).map_err(|_|"Invalid biometric reference.")?.to_string();
            let key=Zeroizing::new(self.biometric("read",&account,None)?);
            let key=Zeroizing::new(<[u8;32]>::try_from(key.as_slice()).map_err(|_|"Keychain returned invalid material.")?);
            let v=Vault::unlock_biometric(&vault::read_vault(&self.path())?,key)?;let mut output=self.worker("view",&v.documents,Value::Null)?;output["documents"].take();
            let mut guard=self.vault.lock().unwrap();if self.epoch.load(Ordering::SeqCst)!=self.operation_epoch.load(Ordering::SeqCst){return Err("Unlock cancelled by lock.".into());}*guard=Some(v);return Ok(output);
        }
        let mutation = !["view","inspect","query","propose","backups"].contains(&request.operation.as_str());
        if mutation && request.expected_revision.is_none() { return Err("An expected revision is required.".into()); }
        let (docs, revision) = self.snapshot(None)?;
        let fingerprint = format!("{:x}", Sha256::digest(serde_json::to_vec(&json!([request.operation,request.data])).unwrap()));
        let receipt = (request.request_id.clone(), fingerprint.clone());
        if let Some(existing) = docs.get(&format!("receipts/{}.rn", request.request_id)) {
            if !existing.contains(&fingerprint) { return Err("A request identifier cannot be reused for different content.".into()); }
            let mut output = self.worker("view", &docs, Value::Null)?; output["documents"].take(); return Ok(output);
        }
        if request.expected_revision.is_some() && request.expected_revision != Some(revision) { return Err("The situation changed. Review the current revision and try again.".into()); }
        match request.operation.as_str() {
            "biometric-enable"=>{
                let path=self.root.join("biometric.keyref");if path.exists(){return Err("Biometric access is already enrolled.".into());}
                let account=uuid::Uuid::new_v4();let key=self.vault.lock().unwrap().as_ref().ok_or("Vault locked.")?.biometric_key();
                self.biometric("store",&account.to_string(),Some(key.as_ref()))?;
                if let Err(error)=vault::atomic_write(&path,account.as_bytes()){let _=self.biometric("remove",&account.to_string(),None);return Err(error);}
                self.record(&docs,json!({"detail":"User enabled this-device biometric unlocking. Passphrase and offline recovery remain available."}),revision,receipt)
            }
            "biometric-disable"=>{
                let path=self.root.join("biometric.keyref");let bytes=vault::read_bounded(&path,16)?;let account=uuid::Uuid::from_slice(&bytes).map_err(|_|"Invalid biometric reference.")?;
                self.biometric("remove",&account.to_string(),None)?;fs::remove_file(path).map_err(|_|"Keychain entry removed; reference cleanup needs review.")?;
                self.record(&docs,json!({"detail":"User disabled biometric unlocking and removed the Keychain entry."}),revision,receipt)
            }
            "pause-guardian" => self.record(&docs,json!({"revokeGuardian":true,"detail":"User paused Guardian and revoked its current scopes."}),revision,receipt),
            "view" | "mutate" | "inspect" | "query" | "runtime" | "explain" => {
                if ["runtime", "explain"].contains(&request.operation.as_str()) { checks::loopback_listener()?; }
                let mut output = self.worker(&request.operation, &docs, request.data)?;
                if mutation { self.commit(&mut output, revision, Some(receipt))?; } else { output["documents"].take(); } Ok(output)
            }
            "checks" | "guardian" => {
                let scopes: Vec<Check> = serde_json::from_value(request.data["checks"].clone()).map_err(|_| "Choose valid checks.")?;
                if scopes.is_empty() || scopes.len() > 6 { return Err("Choose one to six checks.".into()); }
                let granted_at = checks::seconds(); let expires_at = granted_at + 86400;
                let observations: Vec<_> = scopes.iter().cloned().map(|c| checks::run(c, &request.request_id)).collect();
                let mode = if request.operation == "guardian" { "guardian" } else { "checks" };
                let (signing_public, signing_secret) = vault::signing_key();
                let public = self.vault.lock().unwrap().as_ref().ok_or("Vault locked.")?.public_key();
                let mut consent = json!({"id":request.request_id,"scope":scopes,"mode":mode,"grantedAt":granted_at.to_string(),"expiresAt":expires_at.to_string(),"revoked":false,"verificationKey":vault::hex(&signing_public)});
                if mode=="guardian" && request.data["repairPermissions"]==true {consent["scope"].as_array_mut().unwrap().push(json!("permissions"));}
                if mode=="guardian" && request.data["notifications"]==true {consent["scope"].as_array_mut().unwrap().push(json!("notifications"));}
                let output = self.record(&docs, json!({"observations":observations,"consent":consent,"detail":"User enabled the selected read-only checks."}), revision, receipt)?;
                if mode == "guardian" {
                    let last = observation_digest(&observations);
                    let pending = Guardian { checks: scopes, expires: expires_at, id: request.request_id, public, signing_public, signing_secret, next: Instant::now()+Duration::from_secs(900), last, permissions: request.data["repairPermissions"] == true, notifications: request.data["notifications"] == true };
                    #[cfg(test)] self.checkpoint("guardian-before-grant");
                    let mut guard = self.guardian.lock().unwrap();
                    if self.guardian_epoch.load(Ordering::SeqCst) != guardian_epoch {
                        drop(guard); self.seal_revocation(&pending)?;
                        return Err("Guardian was paused; the pending approval was cancelled.".into());
                    }
                    *guard = Some(pending);
                } Ok(output)
            }
            "propose" => {
                let kind = request.data["kind"].as_str().ok_or("Choose a supported action.")?;
                let (before, effects, recovery) = match kind {
                    "firewall" => (checks::run(Check::Firewall, &request.request_id).value, "Enable the Mac firewall after macOS administrator authorization.", "Restore the observed prior firewall state after reviewing affected services."),
                    "permissions" => ("App-owned storage only".into(), "Set private app directories to owner-only and encrypted files to owner read/write.", "No access outside app storage changes; broader sharing must be chosen separately."),
                    "locking" => (self.timeout.load(Ordering::SeqCst).to_string(), "Lock this vault after one minute without interaction.", "The previous timeout is recorded in this proposal."),
                    "backup" => (revision.to_string(), "Create a new encrypted backup and authenticate its contents.", "The existing vault remains available; older backups retain deleted records."),
                    _ => return Err("Unsupported action.".into()),
                };
                let proposal = Proposal { id: uuid::Uuid::new_v4().to_string(), kind: kind.into(), revision, expires: checks::seconds()+300, before, effects: effects.into(), recovery: recovery.into() };
                self.proposals.lock().unwrap().insert(proposal.id.clone(), proposal.clone()); Ok(json!({"proposal":proposal,"adminQualified":ADMIN_QUALIFIED}))
            }
            "approve" => {
                let id = request.data["proposalId"].as_str().ok_or("Missing proposal.")?;
                let proposal = self.proposals.lock().unwrap().remove(id).ok_or("Proposal expired or already used.")?;
                if proposal.revision != revision || proposal.expires < checks::seconds() { return Err("The proposal is stale. Request a new one.".into()); }
                if proposal.kind == "firewall" && !ADMIN_QUALIFIED { return Err("Firewall changes are gated until disposable-Mac authorization and rollback qualification passes.".into()); }
                let mut action = json!({"id":request.request_id,"kind":proposal.kind,"before":proposal.before,"at":checks::stamp(),"status":"prepared","detail":"Approval recorded before execution. An interrupted action must be reviewed before retrying."});
                self.record(&docs,json!({"action":action,"detail":"User approved the exact action; execution is pending."}),revision,receipt.clone())?;
                let (prepared_docs, prepared_revision) = self.snapshot(Some(revision+1))?;
                let mut data = json!({"detail":format!("Approved {}. Prior state: {}. Verification completed.", proposal.kind, proposal.before)});
                let effect: Result<(),String> = (|| { match proposal.kind.as_str() {
                    "permissions" => self.repair_permissions()?,
                    "locking" => { data["lockMinutes"] = json!(1); }
                    "backup" => {
                        let guard = self.vault.lock().unwrap(); let v = guard.as_ref().ok_or("Vault locked.")?; let bytes = v.bytes()?;
                        let path = self.root.join("backups").join(format!("{}-{}.atlas",checks::seconds(),request.request_id)); vault::atomic_write(&path, &bytes)?; v.verify_backup(&vault::read_vault(&path)?)?;
                    }
                    "firewall" => {
                        if checks::run(Check::Firewall, id).value != proposal.before { return Err("Firewall state changed; review a new proposal.".into()); }
                        checks::firewall_change(true)?;
                        if checks::run(Check::Firewall, id).status != "protected" { return Err("Firewall verification failed. Review System Settings.".into()); }
                    }
                    _ => return Err("Unsupported action.".into()),
                } Ok(()) })();
                action["status"]=json!(if effect.is_ok(){"verified"}else{"failed"});
                action["detail"]=json!(match &effect {Ok(_)=>"The finite operation completed and was checked.",Err(_)=>"The operation failed or was cancelled; inspect current state before further action."});
                if effect.is_err(){data["detail"]=json!("The approved action did not complete successfully. Review current state.");}
                data["action"]=action;
                let output = self.record(&prepared_docs,data,prepared_revision,receipt)?;
                effect?; Ok(output)
            }
            "rollback" => {
                let view=self.worker("view",&docs,Value::Null)?;
                let id=request.data["actionId"].as_str().ok_or("Choose a recorded action.")?;
                let mut action=view["state"]["nativeActions"].as_array().ok_or("Invalid action history.")?.iter().find(|a|a["id"]==id).ok_or("Unknown action.")?.clone();
                if action["status"]!="verified" {return Err("Only a verified action can be rolled back.".into());}
                let mut data=json!({"detail":"User approved restoration of a previously recorded setting."});
                match action["kind"].as_str().unwrap_or("") {
                    "locking"=>{if self.timeout.load(Ordering::SeqCst)!=60 {return Err("Lock settings changed; review the current setting first.".into());}let seconds=action["before"].as_str().ok_or("Invalid prior timeout.")?.parse::<u64>().map_err(|_|"Invalid prior timeout.")?;if !(60..=1800).contains(&seconds)||seconds%60!=0{return Err("Invalid prior timeout.".into());}data["lockMinutes"]=json!(seconds/60);}
                    "firewall"=>{if !ADMIN_QUALIFIED{return Err("Administrative rollback is gated pending disposable-Mac qualification.".into());}if checks::run(Check::Firewall,id).status!="protected"{return Err("Firewall state changed; review a new proposal.".into());}let before=action["before"].as_str().unwrap_or("");if before.contains("State = 0"){checks::firewall_change(false)?;if checks::run(Check::Firewall,id).status!="attention"{return Err("Rollback verification failed.".into());}}else if !before.contains("State = 1"){return Err("Prior firewall state is unknown.".into());}}
                    _=>return Err("This action has no automatic rollback. Review its recovery instructions.".into()),
                }
                action["status"]=json!("rolled-back");action["detail"]=json!("The previous setting was restored and verified.");data["action"]=action;
                self.record(&docs,data,revision,receipt)
            }
            "backups" => {
                let folder = self.root.join("backups"); let mut list = vec![];
                if folder.exists() { for entry in fs::read_dir(folder).map_err(|_| "Cannot list backups.")?.flatten() { if entry.file_type().map_err(|_| "Cannot inspect backup.")?.is_file() { list.push(entry.file_name().to_string_lossy().to_string()); } } }
                Ok(json!({"backups":list}))
            }
            "restore" => {
                let name = request.data["backupId"].as_str().ok_or("Choose a backup.")?;
                if name.contains('/') || name.contains("..") || !name.ends_with(".atlas") { return Err("Invalid backup name.".into()); }
                let path = self.root.join("backups").join(name);
                if fs::symlink_metadata(&path).map_err(|_| "Backup unavailable.")?.file_type().is_symlink() { return Err("Backup cannot be a symbolic link.".into()); }
                let credential = Zeroizing::new(request.data["credential"].take().as_str().ok_or("Enter the backup credential.")?.to_string());
                let bytes = vault::read_vault(&path)?;
                let restored = Vault::unlock(&bytes, &credential, request.data["recovery"] == true)?;
                let mut output = self.worker("record", &restored.documents, json!({"detail":"User restored an authenticated encrypted backup and revoked restored Guardian grants. Previous data remains in the pre-restore backup.","nextRevision":revision+1,"revokeGuardian":true}))?;
                let mut guard = self.vault.lock().unwrap(); let current = guard.as_ref().ok_or("Vault locked.")?;
                vault::atomic_write(&self.root.join("backups").join(format!("{}-pre-restore.atlas", checks::seconds())),&current.bytes()?)?;
                drop(guard.replace(restored)); guard.as_mut().unwrap().revision = revision; drop(guard);
                #[cfg(test)] self.checkpoint("restore-before-commit");
                if let Err(error) = self.commit(&mut output,revision,Some(receipt)) { self.lock(); return Err(error); }
                *self.guardian.lock().unwrap() = None; Ok(output)
            }
            "change-passphrase" => {
                let password = Zeroizing::new(request.data["passphrase"].take().as_str().ok_or("Missing new passphrase.")?.to_string());
                let mut output = self.worker("record", &docs, json!({"detail":"User changed the vault passphrase. Older backups retain their previous wrapping credentials."}))?;
                let old_header = { let mut guard=self.vault.lock().unwrap(); let v=guard.as_mut().ok_or("Vault locked.")?; let old=v.header.clone(); v.reset_passphrase(&password)?; old };
                if let Err(error)=self.commit(&mut output,revision,Some(receipt)) { if let Some(v)=self.vault.lock().unwrap().as_mut() {v.header=old_header;} return Err(error); } Ok(output)
            }
            "inbox" => {
                let view = self.worker("view",&docs,Value::Null)?;
                let allowed: Vec<String> = view["state"]["consents"].as_array().ok_or("Invalid consent record.")?.iter().filter(|c|c["mode"]=="guardian").filter_map(|c|c["verificationKey"].as_str().map(str::to_owned)).collect();
                let mut sources=vec![]; let mut paths=vec![]; let mut quarantined=vec![]; let mut source_bytes=2usize; let folder=self.root.join("inbox");
                if folder.exists() { for entry in fs::read_dir(folder).map_err(|_|"Cannot read background inbox.")?.take(200).flatten() {
                    if !entry.file_type().map_err(|_|"Cannot inspect inbox.")?.is_file() {continue;}
                    let decoded: Result<Value,String> = (|| {
                        let bytes=vault::read_bounded(&entry.path(),100_144)?; let (verification_key,sealed)=vault::verify_envelope(&bytes,&allowed)?;
                        let guard=self.vault.lock().unwrap(); let plaintext=guard.as_ref().ok_or("Vault locked.")?.open_inbox(sealed)?;
                        Ok(json!({"source":String::from_utf8(plaintext.to_vec()).map_err(|_|"Invalid observation encoding.")?,"verificationKey":verification_key}))
                    })();
                    match decoded {
                        Ok(source) => {let size=serde_json::to_vec(&source).map_err(|_|"Invalid observation envelope.")?.len()+1; if source_bytes+size>4_000_000 {break;} source_bytes+=size;sources.push(source);paths.push(entry.path());}
                        Err(_) => quarantined.push(entry.path()),
                    }
                } }
                let mut output=self.worker("inbox",&docs,json!({"entries":sources,"quarantined":quarantined.len()}))?; self.commit(&mut output,revision,Some(receipt))?;
                if !quarantined.is_empty() {
                    let destination=self.root.join("quarantine");vault::safe_directory(&destination)?;
                    for path in quarantined {fs::rename(&path,destination.join(format!("{}.sealed",uuid::Uuid::new_v4()))).map_err(|_|"Encrypted messages remain retained, but quarantine could not finish.")?;}
                }
                for path in paths {let _=fs::remove_file(path);} Ok(output)
            }
            _ => Err("The requested operation is not permitted.".into()),
        }
    }
    fn biometric(&self,operation:&str,account:&str,key:Option<&[u8]>)->Result<Vec<u8>,String>{
        if !BIOMETRIC_QUALIFIED{return Err("Biometric access has not been qualified.".into());}
        let mut child=Command::new(env!("ATLAS_BIOMETRIC_HELPER")).args([operation,account]).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null()).spawn().map_err(|_|"Keychain operation could not start.")?;
        if let Some(mut input)=child.stdin.take(){if let Some(key)=key{input.write_all(key).map_err(|_|"Keychain input failed.")?;}}
        let out=child.wait_with_output().map_err(|_|"Biometric operation was interrupted.")?;if !out.status.success(){return Err("Biometric verification was cancelled or unavailable. Use your passphrase or recovery key.".into());}Ok(out.stdout)
    }
    fn public_root(&self) -> PathBuf { self.app_root.join(".local/public-staging") }
    fn public_status(&self) -> Value {
        let root=self.public_root();
        let count=fs::read_dir(&root).ok().map(|entries|entries.flatten().filter(|entry|entry.path().extension().is_some_and(|e|e=="rn")&&entry.file_name()!="schedule.rn").count()).unwrap_or(0);
        let last=fs::metadata(root.join("schedule.rn")).and_then(|m|m.modified()).ok().and_then(|d|d.duration_since(std::time::UNIX_EPOCH).ok()).map(|d|d.as_secs());
        json!({"staged":count,"lastCompleted":last,"running":self.public_busy.load(Ordering::SeqCst),"intervalHours":24})
    }
    fn update_public(&self) -> Result<(),String> {
        if self.public_busy.swap(true,Ordering::SeqCst){return Ok(());}
        struct Reset<'a>(&'a AtomicBool);impl Drop for Reset<'_>{fn drop(&mut self){self.0.store(false,Ordering::SeqCst);}}
        let _reset=Reset(&self.public_busy);let root=self.public_root();vault::safe_directory(&root)?;
        let stage=serde_json::to_string(&root.to_string_lossy()).unwrap();let private=serde_json::to_string(&self.root.to_string_lossy()).unwrap();
        let policy=format!("(version 1)(allow default)(deny file-write*)(allow file-write* (subpath {stage}))(deny file-read* (subpath {private}))");
        let mut child=Command::new("/usr/bin/sandbox-exec").args(["-p",&policy]).arg(&self.bun).arg(self.app_root.join("src/public-updater.ts")).current_dir(&self.app_root).env_clear().env("PATH","/usr/bin:/bin").env("SOVERAIN2_ROOT",&self.stack).env("ATLAS_PUBLIC_ROOT",&root).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).spawn().map_err(|_|"Public updater could not start.")?;
        let start=Instant::now();loop{if let Some(status)=child.try_wait().map_err(|_|"Cannot inspect updater.")?{return if status.success(){Ok(())}else{Err("Public research update needs review.".into())};}if start.elapsed()>Duration::from_secs(360){let _=child.kill();let _=child.wait();return Err("Public research update timed out.".into());}std::thread::sleep(Duration::from_millis(200));}
    }
    pub fn background(self: &Arc<Self>, app: tauri::AppHandle) {
        let session_state=Arc::downgrade(self);let session_app=app.clone();
        std::thread::spawn(move||{
            let child=Command::new(env!("ATLAS_SESSION_HELPER")).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null()).spawn();
            if let Ok(mut child)=child {let _lease=child.stdin.take();if let Some(mut stream)=child.stdout.take(){let mut byte=[0u8;1];while stream.read_exact(&mut byte).is_ok(){if let Some(state)=session_state.upgrade(){state.lock();let _=session_app.emit("vault-locked",());}else{break;}}}let _=child.kill();let _=child.wait();}
            if let Some(state)=session_state.upgrade(){state.lock();let _=session_app.emit("vault-locked",());}
        });
        let public=Arc::downgrade(self);std::thread::spawn(move||loop{let Some(state)=public.upgrade()else{break};let _=state.update_public();drop(state);std::thread::sleep(Duration::from_secs(86400));});
        let weak = Arc::downgrade(self);
        std::thread::spawn(move || loop {
            std::thread::sleep(Duration::from_secs(1)); let Some(state) = weak.upgrade() else { break };
            if state.touched.lock().unwrap().elapsed().as_secs() >= state.timeout.load(Ordering::SeqCst) && state.vault.lock().unwrap().is_some() { state.lock(); let _ = app.emit("vault-locked", ()); }
            let work = {
                let mut guard = state.guardian.lock().unwrap();
                if guard.as_ref().is_some_and(|g| g.expires <= checks::seconds()) { *guard = None; }
                guard.as_mut().and_then(|g| { if Instant::now() < g.next { None } else { g.next = Instant::now()+Duration::from_secs(900); Some((g.checks.clone(),g.id.clone(),g.public,g.last.clone(),g.permissions)) } })
            };
            if let Some((scopes,id,public,last,permissions)) = work {
                let observed: Vec<_> = scopes.into_iter().map(|c| checks::run(c,&id)).collect(); let hash = observation_digest(&observed);
                if permissions {let grant=state.guardian.lock().unwrap();if grant.as_ref().is_some_and(|g|g.id==id&&g.expires>checks::seconds()){let _=state.repair_permissions();}}
                if hash == last { continue; }
                let source = state.worker("encode", &BTreeMap::new(), json!({"consentId":id,"observations":observed}));
                if let Ok(value) = source { if let Some(source) = value["source"].as_str() { if let Ok(sealed) = vault::seal_inbox(&public,source.as_bytes()) {
                    let mut grant = state.guardian.lock().unwrap(); let Some(g)=grant.as_mut().filter(|g|g.id==id && g.expires>checks::seconds()) else {continue};
                    let signed=vault::sign_envelope(&g.signing_public,&g.signing_secret,&sealed);
                    if vault::atomic_write(&state.root.join("inbox").join(format!("{}.sealed",uuid::Uuid::new_v4())),&signed).is_ok() {
                        g.last=hash;
                        let _ = app.emit("guardian-change", json!({"message":"A device setting changed. Unlock to review."}));
                        if g.notifications { let _ = app.notification().builder().title("Security Atlas").body("A device setting changed. Open and unlock Security Atlas to review.").show(); }
                    }
                } } }
            }
        });
    }
}
fn observation_digest(observations: &[checks::Observation]) -> String { format!("{:x}",Sha256::digest(serde_json::to_vec(&observations.iter().map(|o|(&o.check,&o.status,&o.value)).collect::<Vec<_>>()).unwrap())) }

#[tauri::command]
pub async fn bridge(window: tauri::WebviewWindow, state: tauri::State<'_, Arc<Backend>>, request: Request) -> Result<Value, String> {
    if window.label() != "main" { return Err("Only the trusted local interface may request operations.".into()); }
    let notifications = request.operation == "guardian" && request.data["notifications"] == true;
    let state = state.inner().clone(); let running = state.clone();
    let result = tauri::async_runtime::spawn_blocking(move || running.request(request)).await.unwrap_or_else(|_| Err("The native operation was interrupted.".into()));
    if result.is_err() && state.vault.lock().unwrap().is_none() { let _ = window.emit("vault-locked", ()); }
    if result.is_ok() && notifications { let _ = window.notification().request_permission(); }
    result
}

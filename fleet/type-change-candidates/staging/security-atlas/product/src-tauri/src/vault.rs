use libsodium_sys as sodium;
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use std::{collections::BTreeMap, fs::{self, OpenOptions}, io::{Read, Write}, os::unix::fs::{OpenOptionsExt, PermissionsExt}, path::Path, sync::Once};
use zeroize::{Zeroize, Zeroizing};

const MAGIC: &[u8; 8] = b"SATLAS01";
const HEADER: usize = 200;
const LIMIT: usize = 24 * 1024 * 1024;
pub fn process_lock(root: &Path) -> Result<std::fs::File, String> {
    use std::os::fd::AsRawFd;
    let file = OpenOptions::new().read(true).write(true).create(true).mode(0o600)
        .custom_flags(libc::O_NOFOLLOW | libc::O_CLOEXEC).open(root.join(".session.lock"))
        .map_err(|_| "Cannot secure exclusive access to this vault.")?;
    if !file.metadata().map_err(|_| "Cannot inspect the vault lock.")?.is_file() { return Err("Invalid vault lock file.".into()); }
    if unsafe { libc::flock(file.as_raw_fd(), libc::LOCK_EX | libc::LOCK_NB) } != 0 {
        return Err("This vault is already open in another Security Atlas instance. Close that instance first.".into());
    }
    Ok(file)
}
pub fn read_bounded(path: &Path, limit: usize) -> Result<Vec<u8>, String> {
    let meta = fs::symlink_metadata(path).map_err(|_| "Cannot inspect encrypted file.")?;
    if !meta.is_file() || meta.len() > limit as u64 { return Err("Encrypted file is invalid or exceeds its limit.".into()); }
    let mut bytes = Vec::new();
    std::fs::File::open(path).map_err(|_| "Cannot open encrypted file.")?.take(limit as u64 + 1).read_to_end(&mut bytes).map_err(|_| "Cannot read encrypted file.")?;
    if bytes.len() > limit { return Err("Encrypted file exceeds its limit.".into()); } Ok(bytes)
}
pub fn read_vault(path: &Path) -> Result<Vec<u8>, String> { read_bounded(path, LIMIT) }
pub fn clear_documents(docs: &mut BTreeMap<String,String>) { for (mut path, mut text) in std::mem::take(docs) { path.zeroize(); text.zeroize(); } }
pub struct PrivateDocuments(pub BTreeMap<String,String>);
impl std::ops::Deref for PrivateDocuments { type Target = BTreeMap<String,String>; fn deref(&self) -> &Self::Target { &self.0 } }
impl Drop for PrivateDocuments { fn drop(&mut self) { clear_documents(&mut self.0); } }
static INIT: Once = Once::new();
fn init() { INIT.call_once(|| assert!(unsafe { sodium::sodium_init() } >= 0)); }
pub fn random<const N: usize>() -> [u8; N] {
    init(); let mut bytes = [0u8; N]; unsafe { sodium::randombytes_buf(bytes.as_mut_ptr().cast(), N); } bytes
}
fn derive(password: &[u8], salt: &[u8]) -> Result<Zeroizing<[u8; 32]>, String> {
    init(); let mut key = Zeroizing::new([0u8; 32]);
    let rc = unsafe { sodium::crypto_pwhash(key.as_mut_ptr(), 32, password.as_ptr().cast(), password.len() as u64, salt.as_ptr(), 3, 256 * 1024 * 1024, sodium::crypto_pwhash_ALG_ARGON2ID13 as i32) };
    if rc != 0 { return Err("Unable to allocate memory for the vault key.".into()); } Ok(key)
}
pub fn encrypt(key: &[u8; 32], plaintext: &[u8], ad: &[u8]) -> Result<Vec<u8>, String> {
    init(); let nonce = random::<24>(); let mut out = vec![0u8; 24 + plaintext.len() + 16]; out[..24].copy_from_slice(&nonce);
    let mut size = 0;
    let rc = unsafe { sodium::crypto_aead_xchacha20poly1305_ietf_encrypt(out[24..].as_mut_ptr(), &mut size, plaintext.as_ptr(), plaintext.len() as u64, ad.as_ptr(), ad.len() as u64, std::ptr::null(), nonce.as_ptr(), key.as_ptr()) };
    if rc != 0 { return Err("Vault encryption failed.".into()); } Ok(out)
}
fn decrypt(key: &[u8; 32], encrypted: &[u8], ad: &[u8]) -> Result<Zeroizing<Vec<u8>>, String> {
    if encrypted.len() < 40 || encrypted.len() > LIMIT { return Err("Invalid encrypted length.".into()); }
    let mut out = Zeroizing::new(vec![0u8; encrypted.len() - 40]); let mut size = 0;
    let rc = unsafe { sodium::crypto_aead_xchacha20poly1305_ietf_decrypt(out.as_mut_ptr(), &mut size, std::ptr::null_mut(), encrypted[24..].as_ptr(), (encrypted.len() - 24) as u64, ad.as_ptr(), ad.len() as u64, encrypted[..24].as_ptr(), key.as_ptr()) };
    if rc != 0 { return Err("The key is incorrect or the encrypted data is damaged.".into()); } Ok(out)
}
pub fn safe_directory(path: &Path) -> Result<(), String> {
    if path.exists() && fs::symlink_metadata(path).map_err(|_| "Cannot inspect storage.")?.file_type().is_symlink() { return Err("Storage cannot be a symbolic link.".into()); }
    fs::create_dir_all(path).map_err(|_| "Cannot create storage.")?;
    let absolute = path.canonicalize().map_err(|_| "Cannot resolve storage.")?;
    if absolute != path { return Err("Storage must use its canonical absolute path.".into()); }
    fs::set_permissions(path, fs::Permissions::from_mode(0o700)).map_err(|_| "Cannot protect storage.")?;
    Ok(())
}
pub fn atomic_write(path: &Path, bytes: &[u8]) -> Result<(), String> {
    let parent = path.parent().ok_or("Missing storage parent.")?;
    safe_directory(parent)?;
    if path.exists() && !fs::symlink_metadata(path).map_err(|_| "Cannot inspect destination.")?.file_type().is_file() { return Err("Destination must be a regular file.".into()); }
    let temp = parent.join(format!(".{}.pending", uuid::Uuid::new_v4()));
    let result = (|| {
        let mut file = OpenOptions::new().write(true).create_new(true).mode(0o600).open(&temp).map_err(|_| "Cannot create encrypted transaction.")?;
        file.write_all(bytes).and_then(|_| file.sync_all()).map_err(|_| "Cannot save encrypted transaction.")?;
        fs::rename(&temp, path).map_err(|_| "Cannot commit encrypted transaction.")?;
        std::fs::File::open(parent).and_then(|f| f.sync_all()).map_err(|_| "Cannot synchronize storage.")?;
        Ok(())
    })();
    if result.is_err() { let _ = fs::remove_file(temp); } result
}

pub struct Vault {
    key: Zeroizing<[u8; 32]>,
    pub inbox_secret: Zeroizing<[u8; 32]>,
    pub header: Vec<u8>,
    pub documents: BTreeMap<String, String>,
    pub revision: u64,
}
impl Drop for Vault {
    fn drop(&mut self) { clear_documents(&mut self.documents); }
}
impl Vault {
    pub fn create(password: &str, documents: BTreeMap<String, String>) -> Result<(Self, Zeroizing<String>), String> {
        if password.chars().count() < 14 { return Err("Choose a vault passphrase of at least 14 characters.".into()); }
        let key = Zeroizing::new(random::<32>()); let salt = random::<16>();
        let recovery = Zeroizing::new(random::<32>()); let mut public = [0u8; 32]; let mut secret = Zeroizing::new([0u8; 32]);
        if unsafe { sodium::crypto_box_keypair(public.as_mut_ptr(), secret.as_mut_ptr()) } != 0 { return Err("Cannot create the inbox key.".into()); }
        let mut ad = MAGIC.to_vec(); ad.extend_from_slice(&public);
        let mut header = MAGIC.to_vec(); header.extend_from_slice(&salt); header.extend_from_slice(&public);
        header.extend(encrypt(&*derive(password.as_bytes(), &salt)?, key.as_ref(), &ad)?);
        header.extend(encrypt(&recovery, key.as_ref(), &ad)?);
        Ok((Self { key, inbox_secret: secret, header, documents, revision: 0 }, Zeroizing::new(URL_SAFE_NO_PAD.encode(recovery.as_ref()))))
    }
    pub fn unlock(bytes: &[u8], credential: &str, recovery: bool) -> Result<Self, String> {
        init(); if bytes.len() < HEADER + 40 || bytes.len() > LIMIT || &bytes[..8] != MAGIC { return Err("Invalid Security Atlas vault.".into()); }
        let mut ad = MAGIC.to_vec(); ad.extend_from_slice(&bytes[24..56]);
        let wrapping = if recovery {
            let decoded = Zeroizing::new(URL_SAFE_NO_PAD.decode(credential.trim()).map_err(|_| "Invalid recovery key.")?);
            Zeroizing::new(<[u8; 32]>::try_from(decoded.as_slice()).map_err(|_| "Invalid recovery key length.")?)
        } else { derive(credential.as_bytes(), &bytes[8..24])? };
        let wrapped = if recovery { &bytes[128..200] } else { &bytes[56..128] };
        let raw = decrypt(&wrapping, wrapped, &ad)?;
        let key = Zeroizing::new(<[u8; 32]>::try_from(raw.as_slice()).map_err(|_| "Invalid vault key.")?);
        let plaintext = decrypt(&key, &bytes[HEADER..], &bytes[..HEADER])?;
        let (revision, inbox_secret, documents) = unpack(&plaintext)?;
        Ok(Self { key, inbox_secret, documents, revision, header: bytes[..HEADER].to_vec() })
    }
    pub fn reset_passphrase(&mut self, password: &str) -> Result<(), String> {
        self.reset_passphrase_with(password, derive)
    }
    fn reset_passphrase_with(&mut self, password: &str, derive_key: impl FnOnce(&[u8], &[u8]) -> Result<Zeroizing<[u8; 32]>, String>) -> Result<(), String> {
        if password.chars().count() < 14 { return Err("Choose at least 14 characters.".into()); }
        let mut header = self.header.clone();
        let salt = random::<16>(); header[8..24].copy_from_slice(&salt);
        let mut ad = MAGIC.to_vec(); ad.extend_from_slice(&header[24..56]);
        header[56..128].copy_from_slice(&encrypt(&*derive_key(password.as_bytes(), &salt)?, self.key.as_ref(), &ad)?);
        // {<Replace the wrapping header only after every fallible cryptographic operation succeeds. ^invariant>}
        self.header = header; Ok(())
    }
    pub fn biometric_key(&self) -> Zeroizing<[u8;32]> {Zeroizing::new(*self.key)}
    pub fn unlock_biometric(bytes:&[u8],key:Zeroizing<[u8;32]>)->Result<Self,String>{
        init();if bytes.len()<HEADER+40||bytes.len()>LIMIT||&bytes[..8]!=MAGIC{return Err("Invalid Security Atlas vault.".into());}
        let body=decrypt(&key,&bytes[HEADER..],&bytes[..HEADER])?;let(revision,inbox_secret,documents)=unpack(&body)?;
        Ok(Self{key,inbox_secret,documents,revision,header:bytes[..HEADER].to_vec()})
    }
    pub fn public_key(&self) -> [u8; 32] { self.header[24..56].try_into().unwrap() }
    pub fn bytes(&self) -> Result<Vec<u8>, String> {
        let body = pack(self.revision, self.inbox_secret.as_ref(), &self.documents)?;
        let mut out = self.header.clone(); out.extend(encrypt(&self.key, &body, &self.header)?); Ok(out)
    }
    pub fn verify_backup(&self, bytes: &[u8]) -> Result<(), String> {
        if bytes.len() < HEADER + 40 || bytes[..HEADER] != self.header { return Err("Backup belongs to another vault or key revision.".into()); }
        let body = decrypt(&self.key, &bytes[HEADER..], &bytes[..HEADER])?; unpack(&body)?; Ok(())
    }
    pub fn open_inbox(&self, sealed: &[u8]) -> Result<Zeroizing<Vec<u8>>, String> {
        if sealed.len() < 48 || sealed.len() > 100_000 { return Err("Invalid inbox entry.".into()); }
        let mut out = Zeroizing::new(vec![0u8; sealed.len() - 48]);
        let rc = unsafe { sodium::crypto_box_seal_open(out.as_mut_ptr(), sealed.as_ptr(), sealed.len() as u64, self.public_key().as_ptr(), self.inbox_secret.as_ptr()) };
        if rc != 0 { return Err("Inbox authentication failed.".into()); } Ok(out)
    }
}
pub fn seal_inbox(public: &[u8; 32], plaintext: &[u8]) -> Result<Vec<u8>, String> {
    init(); let mut out = vec![0u8; plaintext.len() + 48];
    if unsafe { sodium::crypto_box_seal(out.as_mut_ptr(), plaintext.as_ptr(), plaintext.len() as u64, public.as_ptr()) } != 0 { return Err("Cannot encrypt observation.".into()); } Ok(out)
}
pub fn signing_key() -> ([u8; 32], Zeroizing<[u8; 64]>) {
    init(); let mut public = [0u8; 32]; let mut secret = Zeroizing::new([0u8; 64]);
    assert_eq!(unsafe { sodium::crypto_sign_keypair(public.as_mut_ptr(), secret.as_mut_ptr()) }, 0); (public, secret)
}
pub fn sign_envelope(public: &[u8; 32], secret: &[u8; 64], sealed: &[u8]) -> Vec<u8> {
    let mut signature = [0u8; 64]; unsafe { sodium::crypto_sign_detached(signature.as_mut_ptr(), std::ptr::null_mut(), sealed.as_ptr(), sealed.len() as u64, secret.as_ptr()); }
    let mut out = public.to_vec(); out.extend(signature); out.extend(sealed); out
}
pub fn verify_envelope<'a>(bytes: &'a [u8], allowed: &[String]) -> Result<(String, &'a [u8]), String> {
    if bytes.len() < 144 { return Err("Truncated signed inbox entry.".into()); }
    let public = hex(&bytes[..32]);
    if !allowed.contains(&public) || unsafe { sodium::crypto_sign_verify_detached(bytes[32..96].as_ptr(),bytes[96..].as_ptr(),(bytes.len()-96) as u64,bytes[..32].as_ptr()) } != 0 { return Err("Background observation has no trusted sender.".into()); }
    Ok((public, &bytes[96..]))
}
pub fn hex(bytes: &[u8]) -> String { bytes.iter().map(|b| format!("{b:02x}")).collect() }
fn pack(revision: u64, secret: &[u8], docs: &BTreeMap<String, String>) -> Result<Zeroizing<Vec<u8>>, String> {
    if docs.len() > 5000 { return Err("Too many logical files; existing encrypted records remain unchanged.".into()); }
    // {<Reserve private request capacity before any encrypted revision can be saved. ^invariant>}
    let ipc = Zeroizing::new(serde_json::to_vec(docs).map_err(|_| "Invalid private documents.")?);
    if ipc.len() > 16_000_000 { return Err("Private document capacity exceeded; existing encrypted records remain unchanged.".into()); }
    drop(ipc);
    let mut out = Zeroizing::new(Vec::new()); out.extend_from_slice(&revision.to_le_bytes()); out.extend_from_slice(secret); out.extend_from_slice(&(docs.len() as u32).to_le_bytes());
    for (path, source) in docs {
        if !path.ends_with(".rn") || path.contains("..") || path.starts_with('/') || path.len() > 200 || source.len() > 2_000_000 { return Err("Invalid logical Renown file.".into()); }
        out.extend_from_slice(&(path.len() as u32).to_le_bytes()); out.extend_from_slice(path.as_bytes()); out.extend_from_slice(&(source.len() as u32).to_le_bytes()); out.extend_from_slice(source.as_bytes());
    }
    if out.len() > LIMIT - HEADER - 40 { return Err("Vault capacity exceeded.".into()); } Ok(out)
}
fn unpack(bytes: &[u8]) -> Result<(u64, Zeroizing<[u8; 32]>, BTreeMap<String, String>), String> {
    let mut cursor: usize = 0;
    let mut take = |n: usize| -> Result<&[u8], String> { let end = cursor.checked_add(n).ok_or("Invalid vault framing.")?; let slice = bytes.get(cursor..end).ok_or("Truncated vault.")?; cursor = end; Ok(slice) };
    let revision = u64::from_le_bytes(take(8)?.try_into().unwrap());
    let secret = Zeroizing::new(take(32)?.try_into().unwrap());
    let count = u32::from_le_bytes(take(4)?.try_into().unwrap());
    if count > 5000 { return Err("Too many logical files.".into()); }
    let mut docs = BTreeMap::new();
    for _ in 0..count {
        let n = u32::from_le_bytes(take(4)?.try_into().unwrap()) as usize; if n > 200 { return Err("Invalid logical path.".into()); }
        let path = String::from_utf8(take(n)?.to_vec()).map_err(|_| "Invalid path encoding.")?;
        let n = u32::from_le_bytes(take(4)?.try_into().unwrap()) as usize; if n > 2_000_000 { return Err("Invalid record size.".into()); }
        let source = String::from_utf8(take(n)?.to_vec()).map_err(|_| "Invalid Renown encoding.")?;
        if !path.ends_with(".rn") || path.contains("..") || path.starts_with('/') || docs.insert(path, source).is_some() { return Err("Invalid or duplicate logical file.".into()); }
    }
    if cursor != bytes.len() { return Err("Trailing encrypted content.".into()); } Ok((revision, secret, docs))
}

#[cfg(test)]
mod tests {
    use super::*;
    fn example() -> (Vault, Zeroizing<String>) { Vault::create("a long synthetic passphrase", BTreeMap::from([("profile.rn".into(), "{<synthetic private canary ^report>}".into())])).unwrap() }
    #[test] fn passphrase_recovery_corruption_backup() {
        let (mut v, recovery) = example(); v.revision = 7; let bytes = v.bytes().unwrap();
        assert!(!bytes.windows(16).any(|w| w == b"synthetic privat"));
        assert_eq!(Vault::unlock(&bytes, "a long synthetic passphrase", false).unwrap().revision, 7);
        assert_eq!(Vault::unlock(&bytes, &recovery, true).unwrap().documents, v.documents);
        assert!(Vault::unlock(&bytes, "incorrect password", false).is_err());
        let mut corrupt = bytes.clone(); corrupt[220] ^= 1; assert!(Vault::unlock(&corrupt, &recovery, true).is_err());
        v.verify_backup(&bytes).unwrap(); v.reset_passphrase("a new synthetic passphrase").unwrap();
        let changed = v.bytes().unwrap(); assert!(Vault::unlock(&changed, "a long synthetic passphrase", false).is_err());
        assert!(Vault::unlock(&changed, &recovery, true).is_ok());
    }
    #[test] fn sealed_inbox_requires_private_key() {
        let (v, _) = example(); let (other, _) = example(); let sealed = seal_inbox(&v.public_key(), b"{<changed ^observation>}").unwrap();
        assert_eq!(v.open_inbox(&sealed).unwrap().as_slice(), b"{<changed ^observation>}"); assert!(other.open_inbox(&sealed).is_err());
    }
    #[test] fn atomic_writes_and_symlink_rejection() {
        let dir = tempfile::tempdir().unwrap(); let root = dir.path().canonicalize().unwrap(); let path = root.join("vault.atlas");
        atomic_write(&path, b"old").unwrap(); atomic_write(&path, b"new").unwrap(); assert_eq!(fs::read(&path).unwrap(), b"new");
        let alias = root.join("alias"); std::os::unix::fs::symlink(&path, &alias).unwrap(); assert!(atomic_write(&alias, b"bad").is_err());
        assert_eq!(fs::metadata(&path).unwrap().permissions().mode() & 0o777, 0o600);
    }
    #[test] fn deletion_does_not_change_an_older_backup() {
        let (mut v, key) = example(); let old = v.bytes().unwrap(); v.documents.clear(); v.revision += 1;
        let fresh = v.bytes().unwrap(); assert!(Vault::unlock(&fresh, &key, true).unwrap().documents.is_empty());
        assert_eq!(Vault::unlock(&old, &key, true).unwrap().documents.len(), 1);
    }
    #[test] fn signed_inbox_rejects_forgery_and_wrong_sender() {
        let (public, secret) = signing_key(); let (other, _) = signing_key();
        let message = vec![9u8; 96]; let signed = sign_envelope(&public, &secret, &message);
        let verified=verify_envelope(&signed, &[hex(&public)]).unwrap();
        assert_eq!(verified.0, hex(&public)); assert_eq!(verified.1, &message);
        assert!(verify_envelope(&signed, &[hex(&other)]).is_err());
        let mut forged = signed.clone(); forged[100] ^= 1;
        assert!(verify_envelope(&forged, &[hex(&public)]).is_err());
        assert!(verify_envelope(&signed[..100], &[hex(&public)]).is_err());
    }
    #[test] fn interrupted_temporary_write_preserves_committed_revision() {
        let dir = tempfile::tempdir().unwrap(); let root = dir.path().canonicalize().unwrap();
        let path = root.join("vault.atlas"); atomic_write(&path, b"committed").unwrap();
        fs::write(root.join(".interrupted.pending"), b"partial").unwrap();
        assert_eq!(read_bounded(&path, 20).unwrap(), b"committed");
        assert!(read_bounded(&path, 2).is_err());
    }
    #[test] fn failed_key_derivation_preserves_current_credentials() {
        let (mut v, recovery) = example(); let before = v.header.clone();
        assert!(v.reset_passphrase_with("a proposed synthetic passphrase", |_, _| Err("Synthetic derivation failure".into())).is_err());
        assert_eq!(v.header, before); let bytes = v.bytes().unwrap();
        assert!(Vault::unlock(&bytes, "a long synthetic passphrase", false).is_ok());
        assert!(Vault::unlock(&bytes, &recovery, true).is_ok());
    }
    #[test] fn framing_limit_matches_readable_document_capacity() {
        let mut docs = (0..5000).map(|i| (format!("record-{i}.rn"), String::from("{<synthetic>}"))).collect::<BTreeMap<_,_>>();
        let packed = pack(0, &[0; 32], &docs).unwrap();
        assert_eq!(unpack(&packed).unwrap().2.len(), 5000);
        docs.insert("overflow.rn".into(), "{<synthetic>}".into());
        assert!(pack(0, &[0; 32], &docs).is_err());
    }
    #[test] fn escaped_documents_reserve_readable_private_request_capacity() {
        let source = format!("{{<^literal |{}|>}}", "\\".repeat(1_000_000));
        let mut docs = (0..7).map(|i| (format!("record-{i}.rn"), source.clone())).collect::<BTreeMap<_,_>>();
        let packed = pack(0, &[0; 32], &docs).unwrap();
        assert_eq!(unpack(&packed).unwrap().2.len(), 7);
        docs.insert("overflow.rn".into(), source);
        assert!(pack(0, &[0; 32], &docs).unwrap_err().contains("capacity"));
    }
}

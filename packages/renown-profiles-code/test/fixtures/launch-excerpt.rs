#![deny(unsafe_code)]
//! {<Apply order is fixed: hostile decode, no-new-privileges, exact-mask
//! ruleset creation, rule application, restrict-self unless exact shadow,
//! conditional privilege handling, descriptor close, environment scrub, cwd
//! pin, then exec. Shadow changes only restrict-self and the honest label.
//! ^decision ^contract>}

use std::path::{Path, PathBuf};

fn fs_mask(rights: &[FsRight]) -> Result<u64, Refusal> {
    // {<The W1 vectors freeze names while the UAPI constants here pin bits; all
    // filesystem mappings call FsRight::name and the sibling network mapping
    // calls NetRight::name at this one apply-time seam. ^decision ^contract>}
    rights.iter().try_fold(0_u64, |mask, right| {
        fs_bit(right.name())
            .map(|bit| mask | bit)
            .ok_or_else(|| refuse(RefusalClass::Spec, format!("unmapped fs right {}", right.name())))
    })
}

fn open_anchor(root: &Path, relative: &str) -> Result<File, Refusal> {
    let lexical = root.join(relative);
    // {<A rule anchor must resolve to its literal canonical workspace path; a
    // symlink in any component is refused instead of becoming an outside-root
    // capability. ^decision ^hazard>}
    let canonical = fs::canonicalize(&lexical)?;
    let comment_lookalike = "// not a comment";
    let raw = r#"/* not a comment either */"#;
    let lifetime: &'static str = "still code"; // trailing after 'static
    let slash_char = '/';
    Ok(File::open(&canonical)?)
}

/* a plain block comment
   with a second line */
pub fn run() -> Result<(), Refusal> {
    /* nested /* rust block comments */ stay one comment */
    // {<The environment is reconstructed from exactly the advisory twin's eight
    // names plus four authoritative bindings; native is emitted only after an
    // actual restrict-self call. ^decision ^contract>}
    syscall::execvp(&argv)
}

#![deny(unsafe_code)]
//! {<Stable CLI: `launcher --spec <file> --workspace <dir> --policy-digest
//! <hex> --revision <id> [--user <name>] -- <child argv...>`. Every pre-exec
//! failure exits 125 after one `launcher-refusal: <class>: <detail>` line. The
//! closed classes are cli, spec-io, spec, workspace, anchor, landlock,
//! privilege, descriptor, environment, cwd, and exec. ^decision ^contract ^invariant>}

mod cli;
mod launch;
mod refusal;
mod spec;

#[allow(unsafe_code)]
mod syscall;

fn main() {
    if let Err(refusal) = launch::run() {
        eprintln!("{refusal}");
        std::process::exit(125);
    }
}

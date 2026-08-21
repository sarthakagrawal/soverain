#![forbid(unsafe_code)]
//! {<W4 is one-shot only: this binary emits a launcher spec and never executes
//! or serves a child. A long-running loop belongs to no accepted wave yet.
//! ^decision ^invariant>}

fn main() {
    if let Err(refusal) = harkd::run_cli() {
        eprintln!("{refusal}");
        std::process::exit(125);
    }
}

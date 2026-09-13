fn main() {
    let out=std::path::PathBuf::from(std::env::var("OUT_DIR").unwrap());
    for name in ["session","biometric"] {
        println!("cargo:rerun-if-changed=native/{name}.swift");
        let target=out.join(name);
        let status=std::process::Command::new("/usr/bin/swiftc").arg("-module-cache-path").arg(out.join("swift-cache")).arg(format!("native/{name}.swift")).arg("-o").arg(&target).status().expect("Swift compiler is required");
        assert!(status.success(),"Native helper build failed");
        println!("cargo:rustc-env=ATLAS_{}_HELPER={}",name.to_uppercase(),target.display());
    }
    tauri_build::build()
}

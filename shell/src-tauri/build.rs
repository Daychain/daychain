use std::env;
use std::path::PathBuf;
use std::process::Command;

fn main() {
    if env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("macos") {
        person();
    }
    // The app has the number of the service that comes with it: tauri.conf.json names this file.
    println!("cargo:rerun-if-changed=../../server/package.json");
    tauri_build::build()
}

/// Compiles the one Swift file (src/mac/person.swift says why it is Swift) with the compiler of the command line tools, which
/// linking a Mac app needs anyway. The runtime of Swift is a part of macOS, so nothing of it is packed.
fn person() {
    const SOURCE: &str = "src/mac/person.swift";
    println!("cargo:rerun-if-changed={SOURCE}");
    println!("cargo:rerun-if-env-changed=DEVELOPER_DIR");
    println!("cargo:rerun-if-env-changed=MACOSX_DEPLOYMENT_TARGET");
    let out = PathBuf::from(env::var("OUT_DIR").expect("cargo names the folder for what is built"));
    let processor = if env::var("CARGO_CFG_TARGET_ARCH").as_deref() == Ok("x86_64") { "x86_64" } else { "arm64" };
    let oldest = env::var("MACOSX_DEPLOYMENT_TARGET").unwrap_or_else(|_| "12.0".into());

    let mut swift = Command::new("/usr/bin/xcrun");
    swift.args(["--sdk", "macosx", "swiftc", "-parse-as-library", "-emit-library", "-static", "-O", "-swift-version", "5", "-module-name", "DaychainPerson"]);
    swift.args(["-target", &format!("{processor}-apple-macos{oldest}"), "-module-cache-path"]).arg(out.join("swift-modules"));
    if env::var_os("CARGO_FEATURE_PLAYED_PERSON").is_some() {
        swift.args(["-D", "PLAYED"]);
    }
    let made = swift.arg("-o").arg(out.join("libdaychain_person.a")).arg(SOURCE).status();
    assert!(made.is_ok_and(|status| status.success()), "The Swift part of the app was not built. It needs the command line tools of Apple: xcode-select --install");

    let ask = |what: &[&str]| {
        let said = Command::new("/usr/bin/xcrun").args(what).output().expect("xcrun runs");
        PathBuf::from(String::from_utf8_lossy(&said.stdout).trim())
    };
    println!("cargo:rustc-link-search=native={}", out.display());
    println!("cargo:rustc-link-lib=static=daychain_person");
    // What the runtime is linked by: its list in the SDK, and beside the compiler small pieces for a macOS that is older than the compiler.
    println!("cargo:rustc-link-search=native={}", ask(&["--sdk", "macosx", "--show-sdk-path"]).join("usr/lib/swift").display());
    let tools = ask(&["--sdk", "macosx", "--find", "swiftc"]);
    println!("cargo:rustc-link-search=native={}", tools.parent().and_then(|bin| bin.parent()).expect("a folder").join("lib/swift/macosx").display());
}

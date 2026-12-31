//! What this library calls by a name that it has itself is its own, even if the program has a function with the same name.
fn main() { if std::env::var("CARGO_CFG_TARGET_OS").is_ok_and(|x| x != "macos" && x != "windows") { println!("cargo:rustc-cdylib-link-arg=-Wl,-Bsymbolic"); } }

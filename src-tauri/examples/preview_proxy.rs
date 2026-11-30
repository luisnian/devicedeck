//! Standalone preview proxy used by the Playwright end-to-end tests.
//!
//! usage: cargo run --example preview_proxy -- http://127.0.0.1:4173 [config-json]
//! Prints `PROXY_READY http://127.0.0.1:<port>` when listening.

use pdi_device_lab_lib::proxy::{start, validate_target, PreviewConfig};

#[tokio::main]
async fn main() {
    let mut args = std::env::args().skip(1);
    let url = args.next().expect("target url");
    let config: PreviewConfig = match args.next() {
        Some(j) => serde_json::from_str(&j).expect("config json"),
        None => PreviewConfig::default(),
    };
    let (target, _) = validate_target(&url, false).expect("valid target");
    let handle = start(target, config).await.expect("start proxy");
    println!("PROXY_READY {}", handle.origin());
    std::future::pending::<()>().await;
}

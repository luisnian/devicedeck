//! Port / reachability probes.

use std::net::{SocketAddr, TcpStream, ToSocketAddrs};
use std::time::Duration;

/// Parse `http://host:port/...` into `(host, port)`.
pub fn host_port(url: &str) -> Option<(String, u16)> {
    let u = url::Url::parse(url).ok()?;
    let host = u
        .host_str()?
        .trim_matches(|c| c == '[' || c == ']')
        .to_string();
    let port = u.port_or_known_default()?;
    Some((host, port))
}

/// `true` when something accepts TCP connections at `host:port`.
pub fn probe_tcp(host: &str, port: u16, timeout: Duration) -> bool {
    let Ok(addrs) = (host, port).to_socket_addrs() else {
        return false;
    };
    addrs
        .into_iter()
        .any(|a: SocketAddr| TcpStream::connect_timeout(&a, timeout).is_ok())
}

pub fn probe_url(url: &str, timeout: Duration) -> bool {
    match host_port(url) {
        Some((h, p)) => probe_tcp(&h, p, timeout),
        None => false,
    }
}

/// `true` when anything is listening on `port` on the loopback interfaces.
pub fn port_in_use(port: u16) -> bool {
    probe_tcp("127.0.0.1", port, Duration::from_millis(400))
        || probe_tcp("::1", port, Duration::from_millis(400))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::net::TcpListener;

    #[test]
    fn parses_host_and_port() {
        assert_eq!(
            host_port("http://localhost:5173/x"),
            Some(("localhost".into(), 5173))
        );
        assert_eq!(host_port("http://[::1]:3000/"), Some(("::1".into(), 3000)));
        assert_eq!(
            host_port("http://example.test/"),
            Some(("example.test".into(), 80))
        );
        assert_eq!(host_port("nonsense"), None);
    }

    #[test]
    fn detects_a_listening_port() {
        let l = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = l.local_addr().unwrap().port();
        assert!(port_in_use(port));
        assert!(probe_url(
            &format!("http://127.0.0.1:{port}/"),
            Duration::from_millis(500)
        ));
        drop(l);
        // Tests run in parallel and other tests bind ephemeral ports; macOS hands
        // a just-freed port out again quickly. Try a few fresh ports so a
        // neighbour's socket cannot fail this test.
        let freed = (0..20).any(|_| {
            let l = TcpListener::bind("127.0.0.1:0").unwrap();
            let p = l.local_addr().unwrap().port();
            drop(l);
            !port_in_use(p)
                && !probe_url(
                    &format!("http://127.0.0.1:{p}/"),
                    Duration::from_millis(300),
                )
        });
        assert!(freed, "a closed port must read as free");
    }
}

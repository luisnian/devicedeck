//! Detection of local development-server URLs in terminal output.
//!
//! The detector is fed raw PTY bytes, strips ANSI escape sequences, splits the
//! stream into lines (so URLs split across read chunks are still found) and
//! extracts loopback / private-network URLs. It deliberately does not rely on
//! any hardcoded port.

use regex::Regex;
use serde::Serialize;
use std::sync::LazyLock;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum UrlKind {
    /// Loopback address: the one the preview should use.
    Local,
    /// LAN address (`Network:` lines). Never preferred over a local URL.
    Network,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct DetectedUrl {
    pub url: String,
    pub kind: UrlKind,
}

static ANSI: LazyLock<Regex> = LazyLock::new(|| {
    // CSI sequences, OSC sequences (BEL or ST terminated) and lone ESC + char.
    Regex::new(r"\x1b\[[0-?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[@-Z\\-_]").unwrap()
});

const HOST: &str = r"(?:localhost|127(?:\.\d{1,3}){3}|0\.0\.0\.0|\[::1?\]|(?:10(?:\.\d{1,3}){3}|192\.168(?:\.\d{1,3}){2}|172\.(?:1[6-9]|2\d|3[01])(?:\.\d{1,3}){2})|[a-z0-9-]+\.localhost)";

static FULL_URL: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(&format!(
        r"(?i)\bhttps?://{HOST}(?::\d{{2,5}})?(?:/[^\s\x22'<>)\]]*)?"
    ))
    .unwrap()
});

static BARE_URL: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)(?:^|[\s(\x22'])((?:localhost|127\.0\.0\.1|0\.0\.0\.0):(\d{2,5}))(?:[/\s)\x22',.;]|$)").unwrap()
});

/// Lines that mention a loopback URL but are not announcing a server.
static NOISE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)\b(error|errors|failed|fail|econn\w*|proxy|proxying|refused|warn|warning|deprecated|waiting)\b").unwrap()
});

#[derive(Default)]
pub struct UrlDetector {
    pending: String,
    seen: Vec<String>,
}

impl UrlDetector {
    pub fn new() -> Self {
        Self::default()
    }

    /// Feed raw bytes, returning newly discovered URLs (de-duplicated).
    pub fn feed(&mut self, chunk: &[u8]) -> Vec<DetectedUrl> {
        self.pending.push_str(&String::from_utf8_lossy(chunk));
        // Bound memory when a program prints an endless line.
        if self.pending.len() > 16 * 1024 {
            let cut = self.pending.len() - 4 * 1024;
            let cut = (cut..self.pending.len())
                .find(|i| self.pending.is_char_boundary(*i))
                .unwrap_or(self.pending.len());
            self.pending.drain(..cut);
        }
        let mut out = Vec::new();
        while let Some(pos) = self.pending.find(['\n', '\r']) {
            let line: String = self.pending.drain(..=pos).collect();
            for found in detect_in_line(&line) {
                if !self.seen.contains(&found.url) {
                    self.seen.push(found.url.clone());
                    if self.seen.len() > 64 {
                        self.seen.remove(0);
                    }
                    out.push(found);
                }
            }
        }
        out
    }

    /// Forget previously reported URLs (used when a server restarts).
    pub fn reset(&mut self) {
        self.pending.clear();
        self.seen.clear();
    }
}

pub fn strip_ansi(input: &str) -> String {
    ANSI.replace_all(input, "").into_owned()
}

/// Extract URLs from a single (already newline-delimited) line.
pub fn detect_in_line(line: &str) -> Vec<DetectedUrl> {
    let clean = strip_ansi(line);
    let clean = clean.trim();
    if clean.is_empty() || NOISE.is_match(clean) {
        return Vec::new();
    }
    let network_line = clean.to_ascii_lowercase().contains("network");
    let mut out: Vec<DetectedUrl> = Vec::new();
    let push = |raw: String, out: &mut Vec<DetectedUrl>| {
        if let Some((url, loopback)) = normalize(&raw) {
            let kind = if loopback && !network_line {
                UrlKind::Local
            } else {
                UrlKind::Network
            };
            if !out.iter().any(|d| d.url == url) {
                out.push(DetectedUrl { url, kind });
            }
        }
    };
    for m in FULL_URL.find_iter(clean) {
        push(m.as_str().to_string(), &mut out);
    }
    if out.is_empty() {
        for c in BARE_URL.captures_iter(clean) {
            push(format!("http://{}", &c[1]), &mut out);
        }
    }
    out
}

/// Normalise a raw match. Returns `(url, is_loopback)`.
fn normalize(raw: &str) -> Option<(String, bool)> {
    let trimmed = raw.trim_end_matches(['.', ',', ';', ':', '!']);
    let parsed = url::Url::parse(trimmed).ok()?;
    let host = parsed.host_str()?.to_ascii_lowercase();
    let loopback = host == "localhost"
        || host.ends_with(".localhost")
        || host.starts_with("127.")
        || host == "0.0.0.0"
        || host == "[::1]"
        || host == "[::]"
        || host == "::1"
        || host == "::";
    let out_host = match host.as_str() {
        "0.0.0.0" | "[::]" | "::" => "localhost".to_string(),
        other => other.to_string(),
    };
    let mut s = format!("{}://{}", parsed.scheme(), out_host);
    if let Some(port) = parsed.port() {
        s.push_str(&format!(":{port}"));
    }
    let path = parsed.path();
    s.push_str(if path.is_empty() { "/" } else { path });
    if let Some(q) = parsed.query() {
        s.push('?');
        s.push_str(q);
    }
    Some((s, loopback))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn urls(input: &str) -> Vec<(String, UrlKind)> {
        let mut d = UrlDetector::new();
        d.feed(input.as_bytes())
            .into_iter()
            .map(|u| (u.url, u.kind))
            .collect()
    }

    #[test]
    fn vite_with_ansi_colors() {
        let out = "\x1b[32m\x1b[1mVITE\x1b[22m v6.0.0\x1b[39m  ready in \x1b[1m320\x1b[22m ms\n\n  \x1b[32m➜\x1b[39m  \x1b[1mLocal\x1b[22m:   \x1b[36mhttp://localhost:\x1b[1m5173\x1b[22m/\x1b[39m\n  \x1b[32m➜\x1b[39m  \x1b[1mNetwork\x1b[22m: \x1b[36mhttp://192.168.1.20:\x1b[1m5173\x1b[22m/\x1b[39m\n";
        let found = urls(out);
        assert_eq!(found[0], ("http://localhost:5173/".into(), UrlKind::Local));
        assert_eq!(
            found[1],
            ("http://192.168.1.20:5173/".into(), UrlKind::Network)
        );
    }

    #[test]
    fn nextjs_and_cra_and_others() {
        assert_eq!(
            urls("   - Local:        http://localhost:3000\n")[0].0,
            "http://localhost:3000/"
        );
        assert_eq!(
            urls("Project is running at: http://localhost:8080/\n")[0].0,
            "http://localhost:8080/"
        );
        assert_eq!(
            urls("Starting development server at http://127.0.0.1:8000/\n")[0].0,
            "http://127.0.0.1:8000/"
        );
        assert_eq!(
            urls("Serving HTTP on 0.0.0.0 port 8000 (http://0.0.0.0:8000/) ...\n")[0].0,
            "http://localhost:8000/"
        );
        assert_eq!(
            urls("  Local    http://localhost:4321/\n")[0].0,
            "http://localhost:4321/"
        );
        assert_eq!(
            urls("* Listening on http://127.0.0.1:3000\n")[0].0,
            "http://127.0.0.1:3000/"
        );
    }

    #[test]
    fn bare_host_port() {
        assert_eq!(
            urls("server listening on localhost:4000\n")[0].0,
            "http://localhost:4000/"
        );
        assert_eq!(
            urls("started at 127.0.0.1:9229 (debugger)\n")[0].0,
            "http://127.0.0.1:9229/"
        );
    }

    #[test]
    fn ipv6_loopback() {
        let f = urls("Local: http://[::1]:5173/\n");
        assert_eq!(f[0], ("http://[::1]:5173/".into(), UrlKind::Local));
    }

    #[test]
    fn url_split_across_chunks() {
        let mut d = UrlDetector::new();
        assert!(d.feed(b"  Local:   http://local").is_empty());
        assert!(d.feed(b"host:51").is_empty());
        let f = d.feed(b"73/\n");
        assert_eq!(f.len(), 1);
        assert_eq!(f[0].url, "http://localhost:5173/");
    }

    #[test]
    fn deduplicates_and_resets() {
        let mut d = UrlDetector::new();
        assert_eq!(d.feed(b"Local: http://localhost:3000/\n").len(), 1);
        assert_eq!(d.feed(b"Local: http://localhost:3000/\n").len(), 0);
        d.reset();
        assert_eq!(d.feed(b"Local: http://localhost:3000/\n").len(), 1);
    }

    #[test]
    fn ignores_noise_and_remote_hosts() {
        assert!(
            urls("[vite] http proxy error: connect ECONNREFUSED http://localhost:9000\n")
                .is_empty()
        );
        assert!(urls("Docs: https://vitejs.dev/guide\n").is_empty());
        assert!(urls("npm warn deprecated something http://localhost:1234\n").is_empty());
        assert!(urls("no url here\n").is_empty());
    }

    #[test]
    fn trailing_punctuation_is_trimmed() {
        assert_eq!(
            urls("Open http://localhost:3000.\n")[0].0,
            "http://localhost:3000/"
        );
    }

    #[test]
    fn windows_line_endings() {
        assert_eq!(
            urls("Local: http://localhost:5173/\r\n")[0].0,
            "http://localhost:5173/"
        );
    }
}

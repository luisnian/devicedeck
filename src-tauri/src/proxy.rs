//! Local preview proxy.
//!
//! Every device frame gets its own loopback-only HTTP listener that forwards to
//! the user's dev server. Sitting in the middle lets DeviceDeck:
//!
//! * make the page embeddable (drops `X-Frame-Options` / `frame-ancestors`),
//! * inject a small *agent* script (safe-area variables, touch emulation,
//!   navigation reporting, screenshots, UA overrides),
//! * rewrite `env(safe-area-inset-*)` to CSS variables that the agent drives,
//!   so `viewport-fit=cover` layouts can be tested on desktop,
//! * send a per-device `User-Agent`,
//! * tunnel WebSocket upgrades so HMR keeps working.
//!
//! The listener binds to 127.0.0.1 on an ephemeral port and only ever connects
//! to its one validated target. HTTP and HTTPS upstreams are supported. Local
//! (loopback / private-network) HTTPS dev servers usually use self-signed
//! certificates, so those are accepted; public hosts are verified against the
//! Mozilla root store.

use bytes::Bytes;
use http_body_util::{combinators::BoxBody, BodyExt, Empty, Full, Limited};
use hyper::body::Incoming;
use hyper::header::{self, HeaderName, HeaderValue};
use hyper::service::service_fn;
use hyper::{Request, Response, StatusCode, Version};
use hyper_util::rt::{TokioIo, TokioTimer};
use regex::Regex;
use serde::{Deserialize, Serialize};
use std::convert::Infallible;
use std::net::{IpAddr, Ipv4Addr, SocketAddr};
use std::sync::atomic::{AtomicU16, Ordering};
use std::sync::{Arc, LazyLock, RwLock};
use std::time::Duration;
use tokio::io::copy_bidirectional;
use tokio::io::{AsyncRead, AsyncWrite};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::{watch, Semaphore};

pub const AGENT_JS: &str = include_str!("../assets/agent.js");
const MAX_TRANSFORM_BYTES: usize = 32 * 1024 * 1024;
/// Simultaneous browser connections served; further ones wait in the accept queue.
const MAX_CONNECTIONS: usize = 128;
/// A client must finish sending request headers within this time.
const HEADER_READ_TIMEOUT: Duration = Duration::from_secs(30);

type Body = BoxBody<Bytes, hyper::Error>;

fn full(b: impl Into<Bytes>) -> Body {
    Full::new(b.into()).map_err(|never| match never {}).boxed()
}

fn empty() -> Body {
    Empty::<Bytes>::new()
        .map_err(|never| match never {})
        .boxed()
}

// ───────────────────────── target validation ─────────────────────────

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Target {
    pub host: String,
    pub port: u16,
    /// Talk TLS to the upstream.
    pub tls: bool,
    /// Loopback / private-network host (self-signed certificates are accepted).
    pub local: bool,
}

impl Target {
    pub fn authority(&self) -> String {
        let default_port = (self.tls && self.port == 443) || (!self.tls && self.port == 80);
        let host = if self.host.contains(':') {
            format!("[{}]", self.host)
        } else {
            self.host.clone()
        };
        if default_port && !self.local {
            host
        } else {
            format!("{}:{}", host, self.port)
        }
    }
    pub fn origin(&self) -> String {
        format!(
            "{}://{}",
            if self.tls { "https" } else { "http" },
            self.authority()
        )
    }
}

/// Where a hostname points, as far as can be told without resolving it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum HostClass {
    /// This machine (`localhost`, `127.0.0.0/8`, `::1`, unspecified).
    Loopback,
    /// Private network: RFC 1918, CGNAT, IPv6 unique-local.
    Lan,
    /// Link-local (`169.254.0.0/16`, `fe80::/10`): includes cloud metadata
    /// services. Never reachable through the proxy.
    LinkLocal,
    /// Anything else, including every name other than `localhost`.
    Public,
}

fn classify_v4(ip: Ipv4Addr) -> HostClass {
    let o = ip.octets();
    if ip.is_loopback() || ip.is_unspecified() {
        HostClass::Loopback
    } else if ip.is_link_local() {
        HostClass::LinkLocal
    } else if ip.is_private() || (o[0] == 100 && (64..128).contains(&o[1])) {
        HostClass::Lan
    } else {
        HostClass::Public
    }
}

pub fn classify_host(host: &str) -> HostClass {
    let host = host.trim_matches(|c| c == '[' || c == ']');
    match host.parse::<IpAddr>() {
        Ok(IpAddr::V4(v4)) => classify_v4(v4),
        Ok(IpAddr::V6(v6)) => match v6.to_ipv4_mapped() {
            Some(v4) => classify_v4(v4),
            None => {
                let seg = v6.segments()[0];
                if v6.is_loopback() || v6.is_unspecified() {
                    HostClass::Loopback
                } else if seg & 0xffc0 == 0xfe80 {
                    HostClass::LinkLocal
                } else if seg & 0xfe00 == 0xfc00 {
                    HostClass::Lan
                } else {
                    HostClass::Public
                }
            }
        },
        Err(_) => {
            let h = host.to_ascii_lowercase();
            if h == "localhost" || h.ends_with(".localhost") {
                HostClass::Loopback
            } else {
                HostClass::Public
            }
        }
    }
}

/// Validate a preview target URL. Only loopback hosts are accepted by default;
/// private-network and public hosts need `allow_external`; link-local
/// addresses (cloud metadata) are always refused.
pub fn validate_target(url: &str, allow_external: bool) -> Result<(Target, String), String> {
    let u = url::Url::parse(url.trim()).map_err(|_| format!("`{url}` is not a valid URL"))?;
    let tls = match u.scheme() {
        "http" => false,
        "https" => true,
        other => return Err(format!("unsupported URL scheme `{other}`")),
    };
    let host = u
        .host_str()
        .ok_or("the URL has no host")?
        .trim_matches(|c| c == '[' || c == ']')
        .to_string();
    let class = classify_host(&host);
    if class == HostClass::LinkLocal {
        return Err(format!(
            "`{host}` is a link-local address and can never be previewed."
        ));
    }
    let local = matches!(class, HostClass::Loopback | HostClass::Lan);
    if class != HostClass::Loopback && !allow_external {
        return Err(format!("`{host}` is not on this machine. Enable external hosts in Settings to preview it (this reaches your network or the internet)."));
    }
    let host = match host.parse::<IpAddr>() {
        Ok(ip) if ip.is_unspecified() => "127.0.0.1".to_string(),
        _ => host,
    };
    let port = u.port().unwrap_or(if tls { 443 } else { 80 });
    let mut path = u.path().to_string();
    if let Some(q) = u.query() {
        path.push('?');
        path.push_str(q);
    }
    Ok((
        Target {
            host,
            port,
            tls,
            local,
        },
        path,
    ))
}

// ───────────────────────── configuration ─────────────────────────

#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq)]
pub struct Insets {
    pub top: f32,
    pub right: f32,
    pub bottom: f32,
    pub left: f32,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PreviewConfig {
    #[serde(default)]
    pub insets: Insets,
    #[serde(default)]
    pub touch: bool,
    #[serde(default)]
    pub user_agent: Option<String>,
    #[serde(default)]
    pub platform: Option<String>,
    #[serde(default)]
    pub max_touch_points: u32,
    #[serde(default = "default_dpr")]
    pub device_pixel_ratio: f32,
    /// Simulated geolocation (None = the page sees the real one).
    #[serde(default)]
    pub geo: Option<Geo>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq)]
pub struct Geo {
    pub lat: f64,
    pub lon: f64,
    #[serde(default = "default_accuracy")]
    pub accuracy: f64,
}

fn default_accuracy() -> f64 {
    10.0
}

fn default_dpr() -> f32 {
    1.0
}

impl Default for PreviewConfig {
    fn default() -> Self {
        Self {
            insets: Insets::default(),
            touch: false,
            user_agent: None,
            platform: None,
            max_touch_points: 0,
            device_pixel_ratio: 1.0,
            geo: None,
        }
    }
}

pub struct ProxyState {
    pub target: Target,
    config: RwLock<PreviewConfig>,
    port: AtomicU16,
}

impl ProxyState {
    pub fn new(target: Target, config: PreviewConfig) -> Arc<Self> {
        Arc::new(Self {
            target,
            config: RwLock::new(config),
            port: AtomicU16::new(0),
        })
    }
    pub fn set_config(&self, c: PreviewConfig) {
        *self.config.write().unwrap() = c;
    }
    fn config(&self) -> PreviewConfig {
        self.config.read().unwrap().clone()
    }
    fn proxy_origin(&self) -> String {
        format!("http://127.0.0.1:{}", self.port.load(Ordering::Relaxed))
    }
}

// ───────────────────────── rewriting ─────────────────────────

static ENV_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?i)env\(\s*safe-area-inset-(top|right|bottom|left)").unwrap());

/// `env(safe-area-inset-top, 20px)` → `var(--dd-sai-top, 20px)`.
pub fn rewrite_safe_area(text: &str) -> String {
    if !text.contains("safe-area-inset") && !text.contains("SAFE-AREA-INSET") {
        return text.to_string();
    }
    ENV_RE.replace_all(text, "var(--dd-sai-$1").into_owned()
}

pub fn inject_agent(html: &str, config_json: &str) -> String {
    let tag = format!("<script>window.__DEVICEDECK_CONFIG__={config_json};</script><script src=\"/__devicedeck__/agent.js\"></script>");
    let lower = html.to_ascii_lowercase();
    let insert_after_tag = |name: &str| -> Option<usize> {
        let start = lower.find(&format!("<{name}"))?;
        let rest = &lower[start..];
        // Make sure we matched `<head>` and not `<header>`.
        let after = rest.as_bytes().get(name.len() + 1).copied()?;
        if !(after == b'>'
            || after == b' '
            || after == b'\n'
            || after == b'\t'
            || after == b'\r'
            || after == b'/')
        {
            return None;
        }
        Some(start + rest.find('>')? + 1)
    };
    let at = insert_after_tag("head")
        .or_else(|| insert_after_tag("html"))
        .or_else(|| {
            // Keep a leading doctype first so the page stays out of quirks mode.
            if lower.trim_start().starts_with("<!doctype") {
                lower.find('>').map(|i| i + 1)
            } else {
                Some(0)
            }
        });
    let at = at.unwrap_or(0);
    let mut out = String::with_capacity(html.len() + tag.len());
    out.push_str(&html[..at]);
    out.push_str(&tag);
    out.push_str(&html[at..]);
    out
}

fn strip_frame_ancestors(csp: &str) -> Option<String> {
    let kept: Vec<&str> = csp
        .split(';')
        .map(str::trim)
        .filter(|d| !d.is_empty() && !d.to_ascii_lowercase().starts_with("frame-ancestors"))
        .collect();
    if kept.is_empty() {
        None
    } else {
        Some(kept.join("; "))
    }
}

fn config_json(c: &PreviewConfig) -> String {
    serde_json::to_string(c)
        .unwrap_or_else(|_| "{}".into())
        .replace('<', "\\u003c")
}

// ───────────────────────── request handling ─────────────────────────

fn error_page(target: &Target, status: StatusCode, message: &str) -> Response<Body> {
    let msg = message.replace('&', "&amp;").replace('<', "&lt;");
    let authority = target.authority();
    let html = format!(
        r##"<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Cannot reach dev server</title>
<style>
html,body{{height:100%;margin:0}}
body{{display:flex;align-items:center;justify-content:center;background:#16171b;color:#e8e9ed;font:15px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;text-align:center;padding:24px;box-sizing:border-box}}
.card{{max-width:320px}}
.dot{{width:10px;height:10px;border-radius:50%;background:#ff9f0a;display:inline-block;margin-right:8px;animation:p 1.2s infinite}}
@keyframes p{{50%{{opacity:.3}}}}
h1{{font-size:17px;margin:0 0 8px;font-weight:600}}
p{{margin:6px 0;color:#9a9ca6}}
code{{background:#24262c;padding:2px 6px;border-radius:5px;color:#e8e9ed;font-size:13px}}
</style>
<div class="card"><h1><span class="dot"></span>Waiting for dev server</h1>
<p>Nothing is answering at <code>{authority}</code>.</p>
<p>Start your server in the terminal; this page retries automatically.</p>
<p style="font-size:12px;opacity:.7">{msg}</p></div>
<script>
try{{parent.postMessage({{__devicedeck:1,type:"error",message:"unreachable"}},"*")}}catch(e){{}}
setTimeout(function(){{location.reload()}},1500)
</script>"##
    );
    let mut resp = Response::new(full(html));
    *resp.status_mut() = status;
    resp.headers_mut().insert(
        header::CONTENT_TYPE,
        HeaderValue::from_static("text/html; charset=utf-8"),
    );
    resp.headers_mut()
        .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    resp
}

const HOP_BY_HOP: &[&str] = &[
    "connection",
    "keep-alive",
    "proxy-connection",
    "te",
    "trailer",
    "transfer-encoding",
    "upgrade",
];
const STRIPPED_RESPONSE: &[&str] = &[
    "x-frame-options",
    "strict-transport-security",
    "cross-origin-embedder-policy",
    "cross-origin-opener-policy",
];

async fn handle(
    state: Arc<ProxyState>,
    req: Request<Incoming>,
) -> Result<Response<Body>, Infallible> {
    let path = req.uri().path().to_string();
    if path == "/__devicedeck__/agent.js" {
        let mut r = Response::new(full(AGENT_JS));
        r.headers_mut().insert(
            header::CONTENT_TYPE,
            HeaderValue::from_static("application/javascript; charset=utf-8"),
        );
        r.headers_mut()
            .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
        return Ok(r);
    }
    if path == "/__devicedeck__/health" {
        return Ok(Response::new(full("ok")));
    }
    if !host_allowed(&state, &req) {
        let mut r = Response::new(full("misdirected request"));
        *r.status_mut() = StatusCode::MISDIRECTED_REQUEST;
        return Ok(r);
    }
    match forward(&state, req).await {
        Ok(r) => Ok(r),
        Err(msg) => Ok(error_page(&state.target, StatusCode::BAD_GATEWAY, &msg)),
    }
}

/// Only requests addressed to the proxy's own loopback origin are served. This
/// stops a web page that rebinds a hostname to 127.0.0.1 from reading the
/// previewed server through the proxy (the browser would send its own Host).
fn host_allowed(state: &ProxyState, req: &Request<Incoming>) -> bool {
    let port = state.port.load(Ordering::Relaxed);
    let Some(h) = req
        .headers()
        .get(header::HOST)
        .and_then(|v| v.to_str().ok())
    else {
        return false;
    };
    let h = h.to_ascii_lowercase();
    h == format!("127.0.0.1:{port}")
        || h == format!("localhost:{port}")
        || h == format!("[::1]:{port}")
}

// ───────────────────────── upstream connection ─────────────────────────

trait Io: AsyncRead + AsyncWrite + Unpin + Send {}
impl<T: AsyncRead + AsyncWrite + Unpin + Send> Io for T {}

fn provider() -> Arc<rustls::crypto::CryptoProvider> {
    Arc::new(rustls::crypto::ring::default_provider())
}

/// Accepts any certificate. Only ever used for loopback / private-network
/// targets, where the dev server's certificate is typically self-signed.
#[derive(Debug)]
struct AcceptAnyCert(Arc<rustls::crypto::CryptoProvider>);

impl rustls::client::danger::ServerCertVerifier for AcceptAnyCert {
    fn verify_server_cert(
        &self,
        _end_entity: &rustls::pki_types::CertificateDer<'_>,
        _intermediates: &[rustls::pki_types::CertificateDer<'_>],
        _server_name: &rustls::pki_types::ServerName<'_>,
        _ocsp: &[u8],
        _now: rustls::pki_types::UnixTime,
    ) -> Result<rustls::client::danger::ServerCertVerified, rustls::Error> {
        Ok(rustls::client::danger::ServerCertVerified::assertion())
    }
    fn verify_tls12_signature(
        &self,
        message: &[u8],
        cert: &rustls::pki_types::CertificateDer<'_>,
        dss: &rustls::DigitallySignedStruct,
    ) -> Result<rustls::client::danger::HandshakeSignatureValid, rustls::Error> {
        rustls::crypto::verify_tls12_signature(
            message,
            cert,
            dss,
            &self.0.signature_verification_algorithms,
        )
    }
    fn verify_tls13_signature(
        &self,
        message: &[u8],
        cert: &rustls::pki_types::CertificateDer<'_>,
        dss: &rustls::DigitallySignedStruct,
    ) -> Result<rustls::client::danger::HandshakeSignatureValid, rustls::Error> {
        rustls::crypto::verify_tls13_signature(
            message,
            cert,
            dss,
            &self.0.signature_verification_algorithms,
        )
    }
    fn supported_verify_schemes(&self) -> Vec<rustls::SignatureScheme> {
        self.0.signature_verification_algorithms.supported_schemes()
    }
}

static TLS_VERIFIED: LazyLock<Arc<rustls::ClientConfig>> = LazyLock::new(|| {
    let roots = rustls::RootCertStore {
        roots: webpki_roots::TLS_SERVER_ROOTS.to_vec(),
    };
    let mut c = rustls::ClientConfig::builder_with_provider(provider())
        .with_safe_default_protocol_versions()
        .expect("tls versions")
        .with_root_certificates(roots)
        .with_no_client_auth();
    c.alpn_protocols = vec![b"http/1.1".to_vec()];
    Arc::new(c)
});

static TLS_LOCAL: LazyLock<Arc<rustls::ClientConfig>> = LazyLock::new(|| {
    let p = provider();
    let mut c = rustls::ClientConfig::builder_with_provider(p.clone())
        .with_safe_default_protocol_versions()
        .expect("tls versions")
        .dangerous()
        .with_custom_certificate_verifier(Arc::new(AcceptAnyCert(p)))
        .with_no_client_auth();
    c.alpn_protocols = vec![b"http/1.1".to_vec()];
    Arc::new(c)
});

/// Whether a resolved address may be connected to for this target.
/// Link-local (cloud metadata) is never allowed, and a `localhost` name must
/// resolve to loopback only, so a name cannot be re-pointed at other services
/// between validation and connection (DNS rebinding).
fn resolved_allowed(host: &str, ip: IpAddr) -> bool {
    let class = classify_host(&ip.to_string());
    if class == HostClass::LinkLocal {
        return false;
    }
    if classify_host(host) == HostClass::Loopback {
        return class == HostClass::Loopback;
    }
    true
}

/// Resolve once, filter, and return the addresses to connect to. Connecting to
/// these addresses (not the name) avoids a second, different resolution.
async fn resolve_checked(target: &Target) -> Result<Vec<SocketAddr>, String> {
    let addrs: Vec<SocketAddr> = tokio::time::timeout(
        Duration::from_secs(5),
        tokio::net::lookup_host((target.host.as_str(), target.port)),
    )
    .await
    .map_err(|_| "name lookup timed out".to_string())?
    .map_err(|e| format!("name lookup failed: {e}"))?
    .collect();
    let ok: Vec<SocketAddr> = addrs
        .iter()
        .copied()
        .filter(|a| resolved_allowed(&target.host, a.ip()))
        .collect();
    if ok.is_empty() {
        return Err(if addrs.is_empty() {
            format!("`{}` did not resolve to any address", target.host)
        } else {
            format!(
                "`{}` resolves to an address that can not be previewed (link-local, or not loopback for a localhost name)",
                target.host
            )
        });
    }
    Ok(ok)
}

async fn connect_upstream(target: &Target) -> Result<Box<dyn Io>, String> {
    let addrs = resolve_checked(target).await?;
    let tcp = tokio::time::timeout(Duration::from_secs(5), TcpStream::connect(&addrs[..]))
        .await
        .map_err(|_| "connection timed out".to_string())?
        .map_err(|e| format!("connection failed: {e}"))?;
    if !target.tls {
        return Ok(Box::new(tcp));
    }
    let cfg = if target.local {
        TLS_LOCAL.clone()
    } else {
        TLS_VERIFIED.clone()
    };
    let name = rustls::pki_types::ServerName::try_from(target.host.clone())
        .map_err(|e| format!("invalid TLS server name: {e}"))?;
    let tls = tokio::time::timeout(
        Duration::from_secs(8),
        tokio_rustls::TlsConnector::from(cfg).connect(name, tcp),
    )
    .await
    .map_err(|_| "TLS handshake timed out".to_string())?
    .map_err(|e| format!("TLS handshake failed: {e}"))?;
    Ok(Box::new(tls))
}

/// Make cookies from the upstream usable on the plain-HTTP loopback origin.
fn rewrite_set_cookie(v: &str) -> String {
    v.split(';')
        .map(str::trim)
        .filter(|p| {
            let l = p.to_ascii_lowercase();
            !(l == "secure" || l.starts_with("domain="))
        })
        .collect::<Vec<_>>()
        .join("; ")
}

async fn forward(
    state: &Arc<ProxyState>,
    mut req: Request<Incoming>,
) -> Result<Response<Body>, String> {
    let target = &state.target;
    let is_upgrade = req.headers().contains_key(header::UPGRADE);
    let is_head = req.method() == hyper::Method::HEAD;
    let on_down = if is_upgrade {
        Some(hyper::upgrade::on(&mut req))
    } else {
        None
    };
    let (parts, body) = req.into_parts();
    let cfg = state.config();

    // ── upstream request ──
    let pq = parts
        .uri
        .path_and_query()
        .map(|p| p.as_str().to_string())
        .unwrap_or_else(|| "/".into());
    let mut headers = parts.headers.clone();
    if !is_upgrade {
        for h in HOP_BY_HOP {
            headers.remove(*h);
        }
    }
    headers.insert(
        header::HOST,
        HeaderValue::from_str(&target.authority()).map_err(|e| e.to_string())?,
    );
    if headers.contains_key(header::ORIGIN) {
        headers.insert(
            header::ORIGIN,
            HeaderValue::from_str(&target.origin()).map_err(|e| e.to_string())?,
        );
    }
    if let Some(r) = headers
        .get(header::REFERER)
        .and_then(|v| v.to_str().ok())
        .map(String::from)
    {
        let fixed = r.replace(&state.proxy_origin(), &target.origin());
        if let Ok(v) = HeaderValue::from_str(&fixed) {
            headers.insert(header::REFERER, v);
        }
    }
    if !is_upgrade {
        // We rewrite text bodies, so ask for them uncompressed.
        headers.insert(
            header::ACCEPT_ENCODING,
            HeaderValue::from_static("identity"),
        );
    }
    if let Some(ua) = cfg
        .user_agent
        .as_deref()
        .and_then(|u| HeaderValue::from_str(u).ok())
    {
        headers.insert(header::USER_AGENT, ua);
    }

    let mut up_req = Request::builder()
        .method(parts.method.clone())
        .uri(pq)
        .version(Version::HTTP_11)
        .body(body)
        .map_err(|e| e.to_string())?;
    *up_req.headers_mut() = headers;

    let stream = connect_upstream(target).await?;
    let (mut sender, conn) = hyper::client::conn::http1::handshake(TokioIo::new(stream))
        .await
        .map_err(|e| e.to_string())?;
    tokio::spawn(async move {
        let _ = conn.with_upgrades().await;
    });
    let mut resp = sender
        .send_request(up_req)
        .await
        .map_err(|e| format!("upstream error: {e}"))?;

    // ── WebSocket / upgrade tunnel ──
    if resp.status() == StatusCode::SWITCHING_PROTOCOLS {
        let on_up = hyper::upgrade::on(&mut resp);
        let mut down = Response::builder().status(StatusCode::SWITCHING_PROTOCOLS);
        for (k, v) in resp.headers() {
            down = down.header(k, v);
        }
        if let Some(on_down) = on_down {
            tokio::spawn(async move {
                if let (Ok(d), Ok(u)) = (on_down.await, on_up.await) {
                    let (mut d, mut u) = (TokioIo::new(d), TokioIo::new(u));
                    let _ = copy_bidirectional(&mut d, &mut u).await;
                }
            });
        }
        return down.body(empty()).map_err(|e| e.to_string());
    }

    // ── response ──
    let (mut rparts, rbody) = resp.into_parts();
    for h in HOP_BY_HOP {
        rparts.headers.remove(*h);
    }
    for h in STRIPPED_RESPONSE {
        rparts.headers.remove(HeaderName::from_static(h));
    }
    let cookies: Vec<String> = rparts
        .headers
        .get_all(header::SET_COOKIE)
        .iter()
        .filter_map(|v| v.to_str().ok())
        .map(rewrite_set_cookie)
        .collect();
    if !cookies.is_empty() {
        rparts.headers.remove(header::SET_COOKIE);
        for c in cookies {
            if let Ok(v) = HeaderValue::from_str(&c) {
                rparts.headers.append(header::SET_COOKIE, v);
            }
        }
    }
    if let Some(csp) = rparts
        .headers
        .get(header::CONTENT_SECURITY_POLICY)
        .and_then(|v| v.to_str().ok())
        .map(String::from)
    {
        match strip_frame_ancestors(&csp).and_then(|s| HeaderValue::from_str(&s).ok()) {
            Some(v) => {
                rparts.headers.insert(header::CONTENT_SECURITY_POLICY, v);
            }
            None => {
                rparts.headers.remove(header::CONTENT_SECURITY_POLICY);
            }
        }
    }
    if let Some(loc) = rparts
        .headers
        .get(header::LOCATION)
        .and_then(|v| v.to_str().ok())
        .map(String::from)
    {
        let fixed = loc.replace(&target.origin(), "");
        let fixed = if fixed.is_empty() {
            "/".to_string()
        } else {
            fixed
        };
        if let Ok(v) = HeaderValue::from_str(&fixed) {
            rparts.headers.insert(header::LOCATION, v);
        }
    }

    let ctype = rparts
        .headers
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_ascii_lowercase();
    let encoded = rparts
        .headers
        .get(header::CONTENT_ENCODING)
        .and_then(|v| v.to_str().ok())
        .map(|v| !v.eq_ignore_ascii_case("identity"))
        .unwrap_or(false);
    #[derive(PartialEq)]
    enum Kind {
        Html,
        Text,
        None,
    }
    let kind = if is_head || encoded {
        Kind::None
    } else if ctype.contains("text/html") {
        Kind::Html
    } else if ctype.contains("text/css")
        || ctype.contains("javascript")
        || ctype.contains("ecmascript")
    {
        Kind::Text
    } else {
        Kind::None
    };

    if kind == Kind::None {
        return Ok(Response::from_parts(rparts, rbody.boxed()));
    }

    let collected = Limited::new(rbody, MAX_TRANSFORM_BYTES)
        .collect()
        .await
        .map_err(|e| format!("could not read upstream body: {e}"))?;
    let bytes = collected.to_bytes();
    let new_body: Bytes = match std::str::from_utf8(&bytes) {
        Ok(text) => {
            let mut s = rewrite_safe_area(text);
            if target.tls {
                // Absolute links to the real origin would bypass the proxy (and be blocked by CORS).
                s = s.replace(&target.origin(), &state.proxy_origin());
            }
            if kind == Kind::Html {
                s = inject_agent(&s, &config_json(&cfg));
            }
            Bytes::from(s)
        }
        Err(_) => bytes, // non-UTF-8: leave untouched
    };
    rparts.headers.remove(header::CONTENT_LENGTH);
    rparts
        .headers
        .insert(header::CONTENT_LENGTH, HeaderValue::from(new_body.len()));
    if kind == Kind::Html {
        rparts
            .headers
            .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    }
    Ok(Response::from_parts(rparts, full(new_body)))
}

// ───────────────────────── server ─────────────────────────

pub struct ProxyHandle {
    pub port: u16,
    pub state: Arc<ProxyState>,
    shutdown: watch::Sender<bool>,
}

impl ProxyHandle {
    pub fn origin(&self) -> String {
        format!("http://127.0.0.1:{}", self.port)
    }
    pub fn stop(&self) {
        let _ = self.shutdown.send(true);
    }
}

impl Drop for ProxyHandle {
    fn drop(&mut self) {
        self.stop();
    }
}

/// Start a proxy for `target` on a random loopback port.
pub async fn start(target: Target, config: PreviewConfig) -> std::io::Result<ProxyHandle> {
    let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).await?;
    let port = listener.local_addr()?.port();
    let state = ProxyState::new(target, config);
    state.port.store(port, Ordering::Relaxed);
    let (tx, rx) = watch::channel(false);
    let permits = Arc::new(Semaphore::new(MAX_CONNECTIONS));

    let st = state.clone();
    let mut accept_rx = rx.clone();
    tokio::spawn(async move {
        loop {
            tokio::select! {
                _ = accept_rx.changed() => break,
                acc = listener.accept() => {
                    let Ok((stream, _)) = acc else { continue };
                    let Ok(permit) = permits.clone().acquire_owned().await else { break };
                    let st = st.clone();
                    let mut conn_rx = rx.clone();
                    tokio::spawn(async move {
                        let svc = service_fn(move |req| handle(st.clone(), req));
                        let _permit = permit;
                        let conn = hyper::server::conn::http1::Builder::new()
                            .timer(TokioTimer::new())
                            .header_read_timeout(HEADER_READ_TIMEOUT)
                            .serve_connection(TokioIo::new(stream), svc)
                            .with_upgrades();
                        tokio::select! {
                            _ = conn => {}
                            _ = conn_rx.changed() => {}
                        }
                    });
                }
            }
        }
    });
    Ok(ProxyHandle {
        port,
        state,
        shutdown: tx,
    })
}

// ───────────────────────── tests ─────────────────────────

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};

    #[test]
    fn host_classes() {
        use HostClass::*;
        for (h, c) in [
            ("localhost", Loopback),
            ("a.localhost", Loopback),
            ("LOCALHOST", Loopback),
            ("127.0.0.1", Loopback),
            ("127.9.9.9", Loopback),
            ("0.0.0.0", Loopback),
            ("[::1]", Loopback),
            ("::", Loopback),
            ("10.0.0.5", Lan),
            ("172.16.0.1", Lan),
            ("172.32.0.1", Public),
            ("192.168.1.1", Lan),
            ("100.64.0.1", Lan),
            ("fd12::1", Lan),
            ("169.254.169.254", LinkLocal),
            ("fe80::1", LinkLocal),
            ("::ffff:169.254.169.254", LinkLocal),
            ("::ffff:127.0.0.1", Loopback),
            ("::ffff:10.1.1.1", Lan),
            ("8.8.8.8", Public),
            ("example.com", Public),
            ("localhost.example.com", Public),
        ] {
            assert_eq!(classify_host(h), c, "{h}");
        }
    }

    #[test]
    fn link_local_is_refused_even_when_external_hosts_are_enabled() {
        for u in [
            "http://169.254.169.254/latest/meta-data/",
            "http://[fe80::1]:80/",
            "http://[::ffff:169.254.169.254]/",
        ] {
            assert!(validate_target(u, true).is_err(), "{u}");
            assert!(validate_target(u, false).is_err(), "{u}");
        }
        assert!(validate_target("https://example.com/", false).is_err());
        assert!(validate_target("https://example.com/", true).is_ok());
    }

    #[test]
    fn target_validation() {
        let (t, p) = validate_target("http://localhost:5173/app?x=1", false).unwrap();
        assert_eq!(
            (t.host.as_str(), t.port, p.as_str()),
            ("localhost", 5173, "/app?x=1")
        );
        assert!(validate_target("http://127.0.0.1:3000", false).is_ok());
        assert!(validate_target("http://[::1]:3000/", false).is_ok());
        // private networks need the external-hosts opt-in
        assert!(validate_target("http://192.168.1.4:3000/", false).is_err());
        assert!(validate_target("http://192.168.1.4:3000/", true).is_ok());
        assert!(validate_target("http://app.localhost:3000/", false).is_ok());
        assert_eq!(
            validate_target("http://0.0.0.0:8000/", false)
                .unwrap()
                .0
                .host,
            "127.0.0.1"
        );
        assert!(validate_target("http://example.com/", false).is_err());
        assert!(validate_target("http://example.com/", true).is_ok());
        let (t, _) = validate_target("https://localhost:3000/x", false).unwrap();
        assert!(t.tls && t.local && t.origin() == "https://localhost:3000");
        let (t, _) = validate_target("https://app.example.com/", true).unwrap();
        assert!(t.tls && !t.local && t.port == 443 && t.origin() == "https://app.example.com");
        assert!(validate_target("https://app.example.com/", false).is_err());
        assert!(validate_target("file:///etc/passwd", false).is_err());
        assert!(validate_target("javascript:alert(1)", false).is_err());
        assert!(validate_target("nonsense", false).is_err());
    }

    #[test]
    fn rewrites_safe_area_env() {
        assert_eq!(
            rewrite_safe_area("padding-top: env(safe-area-inset-top);"),
            "padding-top: var(--dd-sai-top);"
        );
        assert_eq!(
            rewrite_safe_area("margin:env(safe-area-inset-bottom, 20px)"),
            "margin:var(--dd-sai-bottom, 20px)"
        );
        assert_eq!(
            rewrite_safe_area("max(12px, env( safe-area-inset-left))"),
            "max(12px, var(--dd-sai-left))"
        );
        assert_eq!(rewrite_safe_area("a{color:red}"), "a{color:red}");
    }

    #[test]
    fn injects_agent_in_the_right_place() {
        let cfg = "{}";
        let a = inject_agent(
            "<!doctype html><html><head><title>x</title></head><body></body></html>",
            cfg,
        );
        assert!(a.contains("<head><script>window.__DEVICEDECK_CONFIG__"));
        assert!(a.starts_with("<!doctype html>"));
        let b = inject_agent("<!DOCTYPE html><HTML><HEAD lang=a><meta></HEAD>", cfg);
        assert!(b.contains("<HEAD lang=a><script>"));
        let c = inject_agent("<!doctype html><body>hi</body>", cfg);
        assert!(c.starts_with("<!doctype html><script>"));
        let d = inject_agent("<header>not a head</header>", cfg);
        assert!(d.starts_with("<script>"));
        let e = inject_agent("plain text", cfg);
        assert!(e.starts_with("<script>"));
    }

    #[test]
    fn strips_only_frame_ancestors_from_csp() {
        assert_eq!(
            strip_frame_ancestors("default-src 'self'; frame-ancestors 'none'").as_deref(),
            Some("default-src 'self'")
        );
        assert_eq!(strip_frame_ancestors("frame-ancestors 'none'"), None);
    }

    // ── integration tests with a raw mock upstream ──

    async fn spawn_upstream(
        handler: impl Fn(&str) -> Vec<u8> + Send + Sync + 'static,
    ) -> (u16, Arc<std::sync::Mutex<Vec<String>>>) {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();
        let seen = Arc::new(std::sync::Mutex::new(Vec::new()));
        let handler = Arc::new(handler);
        let seen2 = seen.clone();
        tokio::spawn(async move {
            loop {
                let Ok((mut s, _)) = listener.accept().await else {
                    break;
                };
                let handler = handler.clone();
                let seen = seen2.clone();
                tokio::spawn(async move {
                    let mut buf = Vec::new();
                    let mut tmp = [0u8; 2048];
                    loop {
                        let n = s.read(&mut tmp).await.unwrap_or(0);
                        if n == 0 {
                            return;
                        }
                        buf.extend_from_slice(&tmp[..n]);
                        if buf.windows(4).any(|w| w == b"\r\n\r\n") {
                            break;
                        }
                    }
                    let head = String::from_utf8_lossy(&buf).into_owned();
                    seen.lock().unwrap().push(head.clone());
                    let resp = handler(&head);
                    let _ = s.write_all(&resp).await;
                    if head.to_ascii_lowercase().contains("upgrade: websocket") {
                        // echo tunnel
                        let mut b = [0u8; 1024];
                        loop {
                            match s.read(&mut b).await {
                                Ok(0) | Err(_) => break,
                                Ok(n) => {
                                    let _ = s.write_all(&b[..n]).await;
                                }
                            }
                        }
                    } else {
                        let _ = s.shutdown().await;
                    }
                });
            }
        });
        (port, seen)
    }

    fn http_response(status: &str, headers: &[(&str, &str)], body: &[u8]) -> Vec<u8> {
        let mut r = format!(
            "HTTP/1.1 {status}\r\nContent-Length: {}\r\nConnection: close\r\n",
            body.len()
        );
        for (k, v) in headers {
            r.push_str(&format!("{k}: {v}\r\n"));
        }
        r.push_str("\r\n");
        let mut v = r.into_bytes();
        v.extend_from_slice(body);
        v
    }

    async fn get(port: u16, path: &str) -> (String, Vec<u8>) {
        let mut s = TcpStream::connect(("127.0.0.1", port)).await.unwrap();
        s.write_all(
            format!("GET {path} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nConnection: close\r\n\r\n")
                .as_bytes(),
        )
        .await
        .unwrap();
        let mut out = Vec::new();
        s.read_to_end(&mut out).await.unwrap();
        let split = out.windows(4).position(|w| w == b"\r\n\r\n").unwrap();
        (
            String::from_utf8_lossy(&out[..split]).into_owned(),
            out[split + 4..].to_vec(),
        )
    }

    fn cfg() -> PreviewConfig {
        PreviewConfig {
            insets: Insets {
                top: 47.0,
                right: 0.0,
                bottom: 34.0,
                left: 0.0,
            },
            touch: true,
            user_agent: Some("TestUA/1.0 iPhone".into()),
            platform: Some("iPhone".into()),
            max_touch_points: 5,
            device_pixel_ratio: 3.0,
            geo: None,
        }
    }

    #[tokio::test]
    async fn html_gets_agent_and_frame_headers_removed() {
        let html = br#"<!doctype html><html><head><meta name="viewport" content="viewport-fit=cover"><style>.b{padding-bottom:env(safe-area-inset-bottom,8px)}</style></head><body>hi</body></html>"#;
        let (up, seen) = spawn_upstream(move |_| {
            http_response(
                "200 OK",
                &[
                    ("Content-Type", "text/html; charset=utf-8"),
                    ("X-Frame-Options", "DENY"),
                    (
                        "Content-Security-Policy",
                        "default-src 'self'; frame-ancestors 'none'",
                    ),
                ],
                html,
            )
        })
        .await;
        let proxy = start(
            Target {
                host: "127.0.0.1".into(),
                port: up,
                tls: false,
                local: true,
            },
            cfg(),
        )
        .await
        .unwrap();
        let (head, body) = get(proxy.port, "/").await;
        let body = String::from_utf8(body).unwrap();
        assert!(body.contains("/__devicedeck__/agent.js"));
        assert!(body.contains("\"userAgent\":\"TestUA/1.0 iPhone\""));
        assert!(body.contains("var(--dd-sai-bottom,8px)"));
        let lh = head.to_ascii_lowercase();
        assert!(!lh.contains("x-frame-options"));
        assert!(
            lh.contains("content-security-policy: default-src 'self'")
                && !lh.contains("frame-ancestors")
        );
        // Upstream saw rewritten headers.
        let req = seen.lock().unwrap()[0].to_ascii_lowercase();
        assert!(req.contains(&format!("host: 127.0.0.1:{up}")));
        assert!(req.contains("user-agent: testua/1.0 iphone"));
        assert!(req.contains("accept-encoding: identity"));
    }

    #[tokio::test]
    async fn css_and_js_are_rewritten_and_binary_is_untouched() {
        let png: Vec<u8> = vec![0x89, b'P', b'N', b'G', 0xff, 0xfe, 0x00, 0x01];
        let png2 = png.clone();
        let (up, _) = spawn_upstream(move |head| {
            if head.starts_with("GET /a.css") {
                http_response(
                    "200 OK",
                    &[("Content-Type", "text/css")],
                    b"a{top:env(safe-area-inset-top)}",
                )
            } else if head.starts_with("GET /a.js") {
                http_response(
                    "200 OK",
                    &[("Content-Type", "text/javascript")],
                    b"const css=\"x{left:env(safe-area-inset-left)}\"",
                )
            } else {
                http_response("200 OK", &[("Content-Type", "image/png")], &png2)
            }
        })
        .await;
        let proxy = start(
            Target {
                host: "127.0.0.1".into(),
                port: up,
                tls: false,
                local: true,
            },
            PreviewConfig::default(),
        )
        .await
        .unwrap();
        assert_eq!(
            String::from_utf8(get(proxy.port, "/a.css").await.1).unwrap(),
            "a{top:var(--dd-sai-top)}"
        );
        assert!(String::from_utf8(get(proxy.port, "/a.js").await.1)
            .unwrap()
            .contains("var(--dd-sai-left)"));
        assert_eq!(get(proxy.port, "/img.png").await.1, png);
    }

    #[tokio::test]
    async fn unreachable_upstream_gives_a_retrying_error_page() {
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let dead = l.local_addr().unwrap().port();
        drop(l);
        let proxy = start(
            Target {
                host: "127.0.0.1".into(),
                port: dead,
                tls: false,
                local: true,
            },
            PreviewConfig::default(),
        )
        .await
        .unwrap();
        let (head, body) = get(proxy.port, "/").await;
        assert!(head.starts_with("HTTP/1.1 502"));
        let body = String::from_utf8(body).unwrap();
        assert!(body.contains("Waiting for dev server") && body.contains("location.reload"));
    }

    #[tokio::test]
    async fn agent_script_is_served_by_the_proxy() {
        let proxy = start(
            Target {
                host: "127.0.0.1".into(),
                port: 9,
                tls: false,
                local: true,
            },
            PreviewConfig::default(),
        )
        .await
        .unwrap();
        let (head, body) = get(proxy.port, "/__devicedeck__/agent.js").await;
        assert!(head.contains("200"));
        assert_eq!(body, AGENT_JS.as_bytes());
    }

    #[tokio::test]
    async fn redirects_to_the_target_origin_become_relative() {
        let (up, _) = spawn_upstream(|head| {
            let host = head
                .lines()
                .find_map(|l| {
                    l.strip_prefix("host: ")
                        .or_else(|| l.strip_prefix("Host: "))
                })
                .unwrap_or("x")
                .trim()
                .to_string();
            http_response(
                "302 Found",
                &[("Location", &format!("http://{host}/login?next=1"))],
                b"",
            )
        })
        .await;
        let proxy = start(
            Target {
                host: "127.0.0.1".into(),
                port: up,
                tls: false,
                local: true,
            },
            PreviewConfig::default(),
        )
        .await
        .unwrap();
        let (head, _) = get(proxy.port, "/").await;
        assert!(head.contains("ocation: /login?next=1"), "head was {head}");
    }

    #[tokio::test]
    async fn websocket_upgrades_are_tunnelled() {
        let (up, _) = spawn_upstream(|_| {
            b"HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: abc\r\n\r\n".to_vec()
        })
        .await;
        let proxy = start(
            Target {
                host: "127.0.0.1".into(),
                port: up,
                tls: false,
                local: true,
            },
            PreviewConfig::default(),
        )
        .await
        .unwrap();
        let mut s = TcpStream::connect(("127.0.0.1", proxy.port)).await.unwrap();
        s.write_all(
            format!("GET /?token=1 HTTP/1.1\r\nHost: 127.0.0.1:{}\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Protocol: vite-hmr\r\n\r\n", proxy.port).as_bytes(),
        )
        .await
        .unwrap();
        let mut buf = vec![0u8; 512];
        let mut got = Vec::new();
        while !got.windows(4).any(|w| w == b"\r\n\r\n") {
            let n = s.read(&mut buf).await.unwrap();
            assert!(n > 0, "connection closed before 101");
            got.extend_from_slice(&buf[..n]);
        }
        assert!(String::from_utf8_lossy(&got).starts_with("HTTP/1.1 101"));
        s.write_all(b"hmr-ping").await.unwrap();
        let n = tokio::time::timeout(Duration::from_secs(3), s.read(&mut buf))
            .await
            .unwrap()
            .unwrap();
        assert_eq!(&buf[..n], b"hmr-ping");
    }

    #[tokio::test]
    async fn requests_for_another_host_are_refused() {
        let (up, seen) = spawn_upstream(|_| http_response("200 OK", &[], b"secret")).await;
        let proxy = start(
            Target {
                host: "127.0.0.1".into(),
                port: up,
                tls: false,
                local: true,
            },
            PreviewConfig::default(),
        )
        .await
        .unwrap();
        for host in ["evil.example.com", "evil.example.com:80", "127.0.0.1", ""] {
            let mut s = TcpStream::connect(("127.0.0.1", proxy.port)).await.unwrap();
            s.write_all(
                format!("GET /x HTTP/1.1\r\nHost: {host}\r\nConnection: close\r\n\r\n").as_bytes(),
            )
            .await
            .unwrap();
            let mut out = Vec::new();
            s.read_to_end(&mut out).await.unwrap();
            let text = String::from_utf8_lossy(&out).to_string();
            assert!(text.starts_with("HTTP/1.1 421"), "{host}: {text}");
            assert!(!text.contains("secret"));
        }
        assert!(
            seen.lock().unwrap().is_empty(),
            "upstream must not be contacted"
        );
        // and the correct host still works
        let (head, body) = get(proxy.port, "/x").await;
        assert!(head.starts_with("HTTP/1.1 200"), "{head}");
        assert_eq!(body, b"secret");
        let _ = proxy;
    }

    #[tokio::test]
    async fn stop_closes_the_listener() {
        let proxy = start(
            Target {
                host: "127.0.0.1".into(),
                port: 9,
                tls: false,
                local: true,
            },
            PreviewConfig::default(),
        )
        .await
        .unwrap();
        let port = proxy.port;
        proxy.stop();
        tokio::time::sleep(Duration::from_millis(200)).await;
        assert!(TcpStream::connect(("127.0.0.1", port)).await.is_err());
    }

    // ── HTTPS upstream ──
    async fn spawn_tls_upstream(body: &'static str, extra_headers: &'static str) -> u16 {
        // `{ORIGIN}` in the body is replaced by the server's own https origin.
        use tokio::io::AsyncWriteExt as _;
        let key = rcgen::generate_simple_self_signed(vec![
            "127.0.0.1".to_string(),
            "localhost".to_string(),
        ])
        .unwrap();
        let cert = key.cert.der().clone();
        let pk = rustls::pki_types::PrivateKeyDer::try_from(key.key_pair.serialize_der()).unwrap();
        let cfg = rustls::ServerConfig::builder_with_provider(provider())
            .with_safe_default_protocol_versions()
            .unwrap()
            .with_no_client_auth()
            .with_single_cert(vec![cert], pk)
            .unwrap();
        let acceptor = tokio_rustls::TlsAcceptor::from(Arc::new(cfg));
        let l = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = l.local_addr().unwrap().port();
        let body: String = body.replace("{ORIGIN}", &format!("https://127.0.0.1:{port}"));
        tokio::spawn(async move {
            loop {
                let Ok((tcp, _)) = l.accept().await else {
                    return;
                };
                let acceptor = acceptor.clone();
                let body = body.clone();
                tokio::spawn(async move {
                    let Ok(mut tls) = acceptor.accept(tcp).await else {
                        return;
                    };
                    let mut buf = [0u8; 4096];
                    let _ = tokio::io::AsyncReadExt::read(&mut tls, &mut buf).await;
                    let resp = format!(
                        "HTTP/1.1 200 OK\r\nContent-Type: text/html\r\n{extra_headers}Content-Length: {}\r\nConnection: close\r\n\r\n{body}",
                        body.len()
                    );
                    let _ = tls.write_all(resp.as_bytes()).await;
                    let _ = tls.shutdown().await;
                });
            }
        });
        port
    }

    #[tokio::test]
    async fn https_upstream_with_self_signed_cert_is_proxied_and_rewritten() {
        let up = spawn_tls_upstream(
            "<html><head></head><body>secure</body></html>",
            "Set-Cookie: sid=1; Path=/; Secure; HttpOnly; Domain=example.com\r\nStrict-Transport-security: max-age=1\r\n",
        )
        .await;
        let proxy = start(
            Target {
                host: "127.0.0.1".into(),
                port: up,
                tls: true,
                local: true,
            },
            cfg(),
        )
        .await
        .unwrap();
        let (head, body) = get(proxy.port, "/").await;
        let body = String::from_utf8(body).unwrap();
        assert!(body.contains("secure") && body.contains("/__devicedeck__/agent.js"));
        let lh = head.to_ascii_lowercase();
        assert!(lh.contains("set-cookie: sid=1; path=/; httponly"), "{lh}");
        assert!(!lh.contains("secure;") && !lh.contains("domain="));
        assert!(!lh.contains("strict-transport-security"));
    }

    #[tokio::test]
    async fn https_absolute_links_to_the_target_origin_go_through_the_proxy() {
        let up = spawn_tls_upstream(
            "<html><head></head><body><a href=\"{ORIGIN}/x\">l</a></body></html>",
            "",
        )
        .await;
        let t = Target {
            host: "127.0.0.1".into(),
            port: up,
            tls: true,
            local: true,
        };
        assert_eq!(t.origin(), format!("https://127.0.0.1:{up}"));
        let proxy = start(t, cfg()).await.unwrap();
        let (_, body) = get(proxy.port, "/").await;
        let body = String::from_utf8(body).unwrap();
        assert!(
            body.contains(&format!("href=\"http://127.0.0.1:{}/x\"", proxy.port)),
            "{body}"
        );
        assert!(!body.contains(&format!("https://127.0.0.1:{up}")));
    }

    #[tokio::test]
    async fn public_https_hosts_are_verified() {
        let up = spawn_tls_upstream("<html></html>", "").await;
        let t = Target {
            host: "127.0.0.1".into(),
            port: up,
            tls: true,
            local: false,
        };
        let err = connect_upstream(&t)
            .await
            .err()
            .expect("self-signed cert must be rejected for non-local targets");
        assert!(err.contains("TLS handshake failed"), "{err}");
    }

    #[test]
    fn set_cookie_is_made_usable_on_http_loopback() {
        assert_eq!(
            rewrite_set_cookie("a=b; Path=/; Secure; SameSite=Lax; Domain=x.com"),
            "a=b; Path=/; SameSite=Lax"
        );
    }

    #[test]
    fn resolved_addresses_are_checked() {
        let v4 = |a: &str| a.parse::<IpAddr>().unwrap();
        // metadata / link-local never
        assert!(!resolved_allowed("example.com", v4("169.254.169.254")));
        assert!(!resolved_allowed("localhost", v4("169.254.169.254")));
        assert!(!resolved_allowed(
            "example.com",
            v4("::ffff:169.254.169.254")
        ));
        assert!(!resolved_allowed("example.com", v4("fe80::1")));
        // a localhost name must stay on loopback
        assert!(resolved_allowed("localhost", v4("127.0.0.1")));
        assert!(resolved_allowed("localhost", v4("::1")));
        assert!(!resolved_allowed("localhost", v4("10.0.0.5")));
        assert!(!resolved_allowed("app.localhost", v4("93.184.216.34")));
        // ordinary names / literals pass
        assert!(resolved_allowed("example.com", v4("93.184.216.34")));
        assert!(resolved_allowed("192.168.1.5", v4("192.168.1.5")));
    }

    #[tokio::test]
    async fn localhost_resolves_to_loopback_only() {
        let t = Target {
            host: "localhost".into(),
            port: 8080,
            tls: false,
            local: true,
        };
        let a = resolve_checked(&t).await.unwrap();
        assert!(a.iter().all(|x| x.ip().is_loopback()));
    }
}

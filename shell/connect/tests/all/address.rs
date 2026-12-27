//! Factories behind an address: a proxy with a certificate in front of the stand-in, as on a real server.

use rcgen::{
    BasicConstraints, CertificateParams, ExtendedKeyUsagePurpose, IsCa, Issuer, KeyPair,
    KeyUsagePurpose,
};
use serde_json::{json, Value};
use std::{
    path::PathBuf,
    sync::{Arc, Mutex},
};
use tokio::{
    io::{copy_bidirectional, AsyncReadExt, AsyncWriteExt},
    net::{TcpListener, TcpStream, UnixStream},
    task::JoinHandle,
};
use tokio_rustls::{rustls, TlsAcceptor};

use crate::{
    factory::{public_key, Bad, Factory},
    world::{json_of, App, World},
};
use daychain_connect::Connections;

const LINK: &str = "AB3D";
const SECRET: &str = "A1b2C3d4E5f6G7h8I9j0Kl";

/// Whoever says which certificates count. Its own one is given to the app under test.
struct Office {
    certificate: Vec<u8>,
    issuer: Issuer<'static, KeyPair>,
}

impl Office {
    fn new() -> Self {
        let mut is = CertificateParams::new(vec![]).unwrap();
        is.is_ca = IsCa::Ca(BasicConstraints::Unconstrained);
        is.key_usages = vec![KeyUsagePurpose::KeyCertSign];
        let key = KeyPair::generate().unwrap();
        let certificate = is.self_signed(&key).unwrap().der().to_vec();
        let issuer = Issuer::new(is, key);
        Self {
            certificate,
            issuer,
        }
    }
}

struct Proxy {
    port: u16,
    /// What each request called the factory.
    hosts: Arc<Mutex<Vec<String>>>,
    key: String,
    task: JoinHandle<()>,
}

impl Drop for Proxy {
    fn drop(&mut self) {
        self.task.abort();
    }
}

/// What stands behind the proxy: the stand-in at its private door, or a real service at a port.
#[derive(Clone)]
enum Behind {
    Door(PathBuf),
    Port(u16),
}

/// `name` stands in the certificate. The days are what they are for: `ends` in days from now.
async fn proxy(office: &Office, name: &str, ends: i64, behind: Behind) -> Proxy {
    let mut is = CertificateParams::new(vec![name.to_string()]).unwrap();
    let now = std::time::SystemTime::now();
    let days = std::time::Duration::from_secs(86_400 * ends.unsigned_abs());
    is.not_after = if ends < 0 { now - days } else { now + days }.into();
    is.not_before = is.not_after - std::time::Duration::from_secs(86_400 * 60);
    is.extended_key_usages = vec![ExtendedKeyUsagePurpose::ServerAuth];
    let key = KeyPair::generate().unwrap();
    let certificate = is.signed_by(&key, &office.issuer).unwrap();
    let spki = {
        use base64::Engine;
        use rcgen::PublicKeyData;
        let hash = ring::digest::digest(&ring::digest::SHA256, &key.subject_public_key_info());
        base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(hash)
    };
    let secret = rustls::pki_types::PrivateKeyDer::try_from(key.serialize_der()).unwrap();
    #[allow(deprecated)]
    let crypto = Arc::new(rustls::crypto::ring::default_provider());
    let config = rustls::ServerConfig::builder_with_provider(crypto)
        .with_safe_default_protocol_versions()
        .unwrap()
        .with_no_client_auth()
        .with_single_cert(vec![certificate.der().clone()], secret)
        .unwrap();
    let acceptor = TlsAcceptor::from(Arc::new(config));
    let listener = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
    let port = listener.local_addr().unwrap().port();
    let hosts = Arc::new(Mutex::new(vec![]));
    let noted = hosts.clone();
    let task = tokio::spawn(async move {
        let mut calls = tokio::task::JoinSet::new();
        loop {
            let (stream, _) = listener.accept().await.unwrap();
            let (acceptor, behind, noted) = (acceptor.clone(), behind.clone(), noted.clone());
            calls.spawn(async move {
                let Ok(mut stream) = acceptor.accept(stream).await else {
                    return;
                };
                let mut held = vec![];
                while !held.windows(4).any(|w| w == b"\r\n\r\n") {
                    if stream.read_buf(&mut held).await.unwrap_or(0) == 0 {
                        return;
                    }
                }
                let text = String::from_utf8_lossy(&held).into_owned();
                let line = text.lines().find(|l| l.to_lowercase().starts_with("host:"));
                let host = line.unwrap_or("").to_string();
                noted.lock().unwrap().push(host[5..].trim().to_string());
                match behind {
                    Behind::Door(door) => {
                        let text = text.replacen(&host, "host: localhost", 1);
                        let mut to = UnixStream::connect(&door).await.unwrap();
                        to.write_all(text.as_bytes()).await.unwrap();
                        let _ = copy_bidirectional(&mut stream, &mut to).await;
                    }
                    Behind::Port(port) => {
                        let mut to = TcpStream::connect(("127.0.0.1", port)).await.unwrap();
                        to.write_all(&held).await.unwrap();
                        let _ = copy_bidirectional(&mut stream, &mut to).await;
                    }
                }
            });
        }
    });
    Proxy {
        port,
        hosts,
        key: spki,
        task,
    }
}

struct Studio {
    world: World,
    office: Office,
    factory: Factory,
    proxy: Proxy,
    app: Arc<Connections>,
}

impl Studio {
    async fn new() -> Studio {
        let (world, office) = (World::new(), Office::new());
        let factory = world.factory("studio", 1);
        let proxy = proxy(
            &office,
            "localhost",
            30,
            Behind::Door(factory.home.join("door.sock")),
        )
        .await;
        let mut settings = world.settings(None);
        settings.certificates = vec![office.certificate.clone()];
        let app = Connections::open(settings).unwrap();
        Studio {
            world,
            office,
            factory,
            proxy,
            app,
        }
    }

    fn address(&self) -> String {
        format!("https://localhost:{}", self.proxy.port)
    }

    fn link(&self) -> String {
        let key = self.factory.key();
        format!("{}/join#v=1&f={key}&i={LINK}&s={SECRET}", self.address())
    }

    fn invites(&self) {
        self.factory.lets_in(&format!("{LINK}{SECRET}"));
        self.factory.is(|is| {
            is.invited = Some(json!({ "factoryName": "Studio", "person": "Ben", "role": "member", "by": "Anna\n(owner)", "ends": 1 }))
        });
    }

    async fn why(&self, typed: &str) -> Value {
        json_of(&self.app.start(json!({ "typed": typed })).await)["why"].clone()
    }
}

#[tokio::test]
async fn a_link_says_what_it_is_for_and_then_lets_in() {
    let studio = Studio::new().await;
    studio.invites();
    let step = studio.app.start(json!({ "typed": studio.link() })).await;
    let name = format!("localhost:{}", studio.proxy.port);
    assert_eq!(
        json_of(&step),
        json!({ "step": "invited", "address": name, "factoryName": "Studio", "as": "Ben", "role": "member", "by": "Anna (owner)" })
    );
    assert!(
        studio.factory.asked("/api/join").is_empty(),
        "only looked at"
    );

    let done = json_of(&studio.app.reply(&step, json!({ "go": true })).await);
    assert_eq!(done["step"], "done", "{done}");
    let id = serde_json::from_value(done["connection"].clone()).unwrap();
    studio.app.ready(&id).await;
    let view = serde_json::to_value(studio.app.view(&id)).unwrap();
    assert_eq!(
        (&view["name"], &view["kind"], &view["where"]),
        (&json!("studio"), &json!("https"), &json!(name))
    );
    let join = studio.factory.asked("/api/join").pop().unwrap();
    let said: Value = serde_json::from_slice(&join.body).unwrap();
    assert_eq!(said["device"]["way"], "https");
    assert_eq!(said["device"]["login"], Value::Null);
    // Every request calls the factory by the name in the address, or a proxy with several behind it finds none.
    assert!(studio
        .proxy
        .hosts
        .lock()
        .unwrap()
        .iter()
        .all(|h| *h == name));
    let answer = studio.app.ask(&id, "GET", "/api/workstreams", None).await;
    assert_eq!(answer["status"], 200, "{answer}");

    // The list keeps where it is, and never what was in the link.
    let list = std::fs::read_to_string(studio.world.app().join("connections.json")).unwrap();
    assert!(
        list.contains("\"https\"") && !list.contains(SECRET),
        "{list}"
    );
}

#[tokio::test]
async fn a_link_is_for_one_factory_only() {
    let studio = Studio::new().await;
    studio.invites();
    let other = studio
        .link()
        .replace(&studio.factory.key(), &public_key(&[9; 32]));
    assert_eq!(studio.why(&other).await, "other-factory");
    assert!(!studio.factory.everything().contains(SECRET));

    // One that was used, or whose time is over.
    studio.factory.is(|is| is.code = None);
    let step = studio.app.start(json!({ "typed": studio.link() })).await;
    assert_eq!(json_of(&step)["why"], "code-ended");
    // A new one of the same factory goes on from there, and a code of twelve letters does as well.
    studio.factory.lets_in(crate::world::CODE);
    let done = studio
        .app
        .reply(&step, json!({ "code": crate::world::CODE }))
        .await;
    assert_eq!(json_of(&done)["step"], "done");
}

#[tokio::test]
async fn a_new_owner_waits_for_the_yes_of_one() {
    let studio = Studio::new().await;
    studio.invites();
    studio.factory.is(|is| is.waits = true);
    let app = &studio.app;
    let step = app.start(json!({ "typed": studio.link() })).await;
    let mut step = app.reply(&step, json!({ "go": true })).await;
    for _ in 0..2 {
        assert_eq!(
            json_of(&step),
            json!({ "step": "approval", "factoryName": "Studio" })
        );
        step = app.reply(&step, json!({ "go": true })).await;
    }
    studio.factory.is(|is| is.waits = false);
    let done = app.reply(&step, json!({ "go": true })).await;
    assert_eq!(json_of(&done)["step"], "done");
}

#[tokio::test]
async fn an_address_alone_asks_for_a_code() {
    let studio = Studio::new().await;
    studio.factory.lets_in(crate::world::CODE);
    let typed = format!("{}/#/home", studio.address());
    let step = studio.app.start(json!({ "typed": typed })).await;
    assert_eq!(
        json_of(&step),
        json!({ "step": "code", "factoryName": "localhost" })
    );
    assert!(studio.factory.asked("/api/join").is_empty());
    let step = studio
        .app
        .reply(&step, json!({ "code": crate::world::CODE }))
        .await;
    let done = json_of(&step);
    assert_eq!(done["step"], "done", "{done}");

    // The same factory by a link is the same line in the list.
    studio.invites();
    let again = json_of(&studio.app.start(json!({ "typed": studio.link() })).await);
    assert_eq!(again["step"], "known", "{again}");
    assert_eq!(again["connection"], done["connection"]);

    // Signed out there: a link of the same factory lets in again, and one of another does not.
    let id = serde_json::from_value(done["connection"].clone()).unwrap();
    studio.app.ready(&id).await;
    studio.factory.is(|is| is.tokens.clear());
    studio.app.ask(&id, "GET", "/api/workstreams", None).await;
    studio.app.is(&id, "stopped", "signed-out").await;
    let step = studio
        .app
        .start(json!({ "again": done["connection"] }))
        .await;
    assert_eq!(json_of(&step)["step"], "code");
    let other = studio
        .link()
        .replace(&studio.factory.key(), &public_key(&[9; 32]));
    let step = studio.app.reply(&step, json!({ "code": other })).await;
    assert_eq!(json_of(&step)["why"], "wrong-code");
    let step = studio
        .app
        .reply(&step, json!({ "code": studio.link() }))
        .await;
    assert_eq!(json_of(&step)["step"], "done");
    studio.app.ready(&id).await;
}

#[tokio::test]
async fn only_a_certificate_that_counts_is_a_road() {
    let studio = Studio::new().await;
    studio.factory.lets_in(crate::world::CODE);
    let door = || Behind::Door(studio.factory.home.join("door.sock"));
    let at = |proxy: &Proxy| format!("https://localhost:{}", proxy.port);

    let old = proxy(&studio.office, "localhost", -1, door()).await;
    assert_eq!(
        studio.why(&at(&old)).await,
        "certificate",
        "it is out of date"
    );
    let name = proxy(&studio.office, "studio.example.com", 30, door()).await;
    assert_eq!(
        studio.why(&at(&name)).await,
        "certificate",
        "for another name"
    );
    let stranger = proxy(&Office::new(), "localhost", 30, door()).await;
    assert_eq!(
        studio.why(&at(&stranger)).await,
        "certificate",
        "nobody knows it"
    );
    // The same one, for an app as it is outside of tests.
    let real = Connections::open({
        let mut settings = studio.world.settings(None);
        settings.folder = studio.world.path().join("another app");
        settings
    });
    let step = real
        .unwrap()
        .start(json!({ "typed": studio.address() }))
        .await;
    assert_eq!(json_of(&step)["why"], "certificate");
    assert!(
        studio.factory.asked("/api/identity").is_empty(),
        "nothing was asked"
    );
}

#[tokio::test]
async fn what_answers_at_an_address_may_be_something_else() {
    let studio = Studio::new().await;
    let address = studio.address();
    // A web server that has no such page, and one that sends elsewhere.
    studio
        .factory
        .bad("/api/identity", Bad::Status(404, json!({})));
    assert_eq!(studio.why(&address).await, "no-daychain");
    studio.factory.bad("/api/identity", Bad::Redirect);
    assert_eq!(studio.why(&address).await, "not-proven");
    studio
        .factory
        .bad("/api/identity", Bad::Status(502, json!({})));
    assert_eq!(studio.why(&address).await, "factory-down");
    studio.factory.is(|is| is.bad.clear());

    // A proof that names the certificate on this road counts, and one that was made for another road does not.
    studio.factory.is(|is| is.tls = Some("A".repeat(43)));
    assert_eq!(studio.why(&address).await, "not-proven");
    studio
        .factory
        .is(|is| is.tls = Some(studio.proxy.key.clone()));
    let step = studio.app.start(json!({ "typed": address })).await;
    assert_eq!(json_of(&step)["step"], "code");

    // No certificate at all, and nobody there.
    let plain = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
    let port = plain.local_addr().unwrap().port();
    let task = tokio::spawn(async move {
        loop {
            let (mut stream, _) = plain.accept().await.unwrap();
            let _ = stream.write_all(b"HTTP/1.1 400 Bad Request\r\n\r\n").await;
        }
    });
    let typed = format!("https://localhost:{port}");
    assert_eq!(studio.why(&typed).await, "no-daychain");
    task.abort();
    let _ = task.await;
    assert_eq!(studio.why(&typed).await, "server-silent");
    for no in [
        "http://localhost",
        "https://",
        "https://a b.nl",
        "https://anna@a.nl",
        "https://a.nl/join#v=2",
        "https://a.nl:0",
    ] {
        assert_eq!(studio.why(no).await, "not-an-address", "{no}");
    }
}

/// Ends what a test started, also when it fails.
struct Service(std::process::Child);
impl Drop for Service {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

/// The service of this project behind a proxy, with a link that it made itself.
#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
#[ignore = "needs Bun and DAYCHAIN_SERVER"]
async fn a_real_service_behind_an_address() {
    let server =
        PathBuf::from(std::env::var("DAYCHAIN_SERVER").expect("DAYCHAIN_SERVER names server/"));
    let (world, office) = (World::new(), Office::new());
    let port = {
        let free = std::net::TcpListener::bind(("127.0.0.1", 0)).unwrap();
        free.local_addr().unwrap().port()
    };
    let proxy = proxy(&office, "localhost", 30, Behind::Port(port)).await;
    let address = format!("https://localhost:{}", proxy.port);
    let home = world.path().join("state");
    crate::factory::private_dir(&home);
    let config = json!({ "name": "Studio", "address": address, "workstreams": [] });
    std::fs::write(home.join("config.json"), config.to_string()).unwrap();
    let bun = |words: &[&str]| {
        let mut command = std::process::Command::new("bun");
        command
            .args(words)
            .env("DAYCHAIN_HOME", &home)
            .current_dir(&server);
        command
    };
    let number = port.to_string();
    let log = std::fs::File::create(world.path().join("log")).unwrap();
    let _service = Service(
        bun(&["src/main.ts", "serve", "--port", &number])
            .stdout(log.try_clone().unwrap())
            .stderr(log)
            .spawn()
            .unwrap(),
    );
    let mut settings = world.settings(None);
    settings.certificates = vec![office.certificate.clone()];
    settings.limits = daychain_connect::Limits::default();
    let app = Connections::open(settings).unwrap();
    let up = || std::net::TcpStream::connect(("127.0.0.1", port)).is_ok();
    crate::world::until("it listens", up).await;

    let link = |whom: Value| {
        let make = format!(
            "const {{ openStore }} = await import('./src/store'), {{ openBook }} = await import('./src/people/book'), {{ factoryKey }} = await import('./src/doors/identity');
            const store = openStore(process.env.DAYCHAIN_HOME + '/control.db'), book = openBook(store, Date.now), by = book.owners()[0];
            console.log(book.makeInvite({whom}, 'server', {{ address: '{address}', key: factoryKey(process.env.DAYCHAIN_HOME).key, hours: 1 }}).link)"
        );
        let out = bun(&["-e", &make]).output().unwrap();
        let said = String::from_utf8_lossy(&out.stdout).trim().to_string();
        assert!(
            said.starts_with("https://"),
            "{said} {}",
            String::from_utf8_lossy(&out.stderr)
        );
        said
    };
    let ben = link(json!({ "person": "Ben", "role": "member" }));
    let step = app.start(json!({ "typed": ben })).await;
    let invited = json_of(&step);
    assert_eq!(
        (&invited["step"], &invited["as"]),
        (&json!("invited"), &json!("Ben")),
        "{invited}"
    );
    let done = json_of(&app.reply(&step, json!({ "go": true })).await);
    assert_eq!(done["step"], "done", "{done}");
    let id = serde_json::from_value(done["connection"].clone()).unwrap();
    app.ready(&id).await;
    let view = serde_json::to_value(app.view(&id)).unwrap();
    assert_eq!(
        (&view["name"], &view["me"]["role"]),
        (&json!("Studio"), &json!("member"))
    );
    let me = app.ask(&id, "GET", "/api/me", None).await;
    assert_eq!(me["status"], 200, "{me}");
    // The live line stays open through the proxy for longer than the service is silent.
    let (_, page) = app.page(&id, daychain_connect::Scope::Full);
    crate::world::until("it listens", || page.reloads() == 1).await;

    let used = app.start(json!({ "typed": ben })).await;
    assert_eq!(json_of(&used)["step"], "known", "the same factory again");
    // An owner by a link is let in by nobody but an owner.
    let carol = link(json!({ "person": "Carol", "role": "owner" }));
    let mut settings = world.settings(None);
    settings.folder = world.path().join("another app");
    settings.certificates = vec![office.certificate.clone()];
    let other = Connections::open(settings).unwrap();
    let step = other.start(json!({ "typed": carol })).await;
    let step = other.reply(&step, json!({ "go": true })).await;
    assert_eq!(json_of(&step)["step"], "approval");
    println!(
        "{}",
        std::fs::read_to_string(world.path().join("log")).unwrap()
    );
}

//! A made-up ssh for the tests, with a made-up server behind it that runs `daychain bridge`. It contacts nobody.
//!
//! made-up-ssh FOLDER <the words that ssh gets>. FOLDER/hosts/<name>.json says how that server behaves. FOLDER/calls gets one line for
//! each start: its process id and its words. The frames are written here a second time on purpose: they are what the library is tested with.

use serde_json::{json, Value};
use std::{
    collections::HashMap,
    fs::{self, OpenOptions},
    io::Write,
    os::unix::process::CommandExt,
    path::Path,
    process::{exit, Command},
    sync::Arc,
    time::Duration,
};
use tokio::{
    io::{stdin, stdout, AsyncReadExt, AsyncWriteExt},
    net::UnixStream,
    sync::{mpsc, Mutex},
};

const COMMAND: &str = "/opt/daychain/bin/daychain bridge ";

struct Asked {
    options: HashMap<String, String>,
    settings_only: bool,
    login: Option<String>,
    port: Option<String>,
    host: String,
    command: String,
}

fn read(words: &[String]) -> Asked {
    let mut asked = Asked {
        options: HashMap::new(),
        settings_only: false,
        login: None,
        port: None,
        host: String::new(),
        command: String::new(),
    };
    let mut words = words.iter().cloned();
    while let Some(word) = words.next() {
        match word.as_str() {
            "-G" => asked.settings_only = true,
            "-T" => {}
            "-l" => asked.login = words.next(),
            "-p" => asked.port = words.next(),
            "-o" => {
                let option = words.next().unwrap();
                let (name, value) = option.split_once('=').unwrap();
                // Like ssh: the first value counts.
                asked.options.entry(name.into()).or_insert(value.into());
            }
            "--" => {
                asked.host = words.next().unwrap();
                asked.command = words.collect::<Vec<_>>().join(" ");
                break;
            }
            other => die(&format!("unknown option {other}"), 255),
        }
    }
    asked
}

fn die(why: &str, code: i32) -> ! {
    eprint!("{why}\r\n");
    exit(code)
}

fn text<'a>(of: &'a Value, name: &str) -> Option<&'a str> {
    of[name].as_str()
}

#[tokio::main(flavor = "current_thread")]
async fn main() {
    let words: Vec<String> = std::env::args().skip(1).collect();
    let Some((folder, words)) = words.split_first() else {
        return;
    };
    let folder = Path::new(folder);
    let line = json!({ "pid": std::process::id(), "words": words, "env": std::env::vars().map(|v| v.0).collect::<Vec<_>>() });
    let calls = OpenOptions::new()
        .append(true)
        .create(true)
        .open(folder.join("calls"));
    calls
        .unwrap()
        .write_all(format!("{line}\n").as_bytes())
        .unwrap();

    let asked = read(words);
    let host = fs::read_to_string(folder.join("hosts").join(format!("{}.json", asked.host)));
    let host: Value = match host {
        Ok(text) => serde_json::from_str(&text).unwrap(),
        Err(_) if asked.settings_only => json!({}),
        Err(_) => die(
            &format!(
                "ssh: Could not resolve hostname {}: nodename nor servname provided, or not known",
                asked.host
            ),
            255,
        ),
    };
    let address = text(&host, "address").unwrap_or(&asked.host).to_string();
    if asked.settings_only {
        println!("host {}", asked.host);
        println!("user {}", asked.login.as_deref().unwrap_or("person"));
        println!("hostname {address}");
        println!("port {}", asked.port.as_deref().unwrap_or("22"));
        if let Some(jump) = text(&host, "jump") {
            println!("proxyjump {jump}");
        }
        return;
    }
    if host["helper"] == true {
        // As a ProxyCommand: a program of its own, that does not end by itself.
        #[allow(clippy::zombie_processes)] // A test looks whether it was ended.
        let helper = Command::new("/bin/sleep").arg("600").spawn().unwrap();
        let line = json!({ "pid": helper.id(), "words": ["helper"], "env": [] });
        fs::write(folder.join("helper"), line.to_string()).unwrap();
    }
    if host["hangs"] == "before" {
        tokio::time::sleep(Duration::from_secs(600)).await;
    }
    if let Some(before) = text(&host, "refused_before") {
        let marked = asked.options["LogLevel"] == "INFO" && host["jump"].is_string();
        let more = if marked {
            "\r\nConnection closed by UNKNOWN port 65535"
        } else {
            ""
        };
        die(&format!("{before}{more}"), 255);
    }
    check_key(&asked, &host, &address);
    if asked
        .options
        .get("PubkeyAuthentication")
        .map(String::as_str)
        == Some("no")
        || host["login"] == "refused"
    {
        die(&format!("{address}: Permission denied (publickey)."), 255);
    }
    serve(&asked, &host).await;
}

fn check_key(asked: &Asked, host: &Value, address: &str) {
    let key = text(host, "key").expect("a server has a key");
    let file = asked.options["UserKnownHostsFile"]
        .trim_matches('"')
        .replace("%%", "%");
    let known = fs::read_to_string(&file).unwrap_or_default();
    let of_it = known
        .lines()
        .filter_map(|l| l.strip_prefix(&format!("{address} ")));
    let keys: Vec<_> = of_it.collect();
    // Something may stand behind the key, as in ssh's own files.
    if keys.iter().any(|k| k.starts_with(key)) {
        return;
    }
    if !keys.is_empty() {
        die(
            &format!("@    WARNING: REMOTE HOST IDENTIFICATION HAS CHANGED!     @\r\nHost key for {address} has changed and you have requested strict checking.\r\nHost key verification failed."),
            255,
        );
    }
    if asked.options["StrictHostKeyChecking"] != "accept-new" {
        die(
            &format!("No ED25519 host key is known for {address} and you have requested strict checking.\r\nHost key verification failed."),
            255,
        );
    }
    let mut to = OpenOptions::new()
        .append(true)
        .create(true)
        .open(file)
        .unwrap();
    writeln!(to, "{address} {key}").unwrap();
}

async fn serve(asked: &Asked, host: &Value) {
    let Some(ask) = asked.command.strip_prefix(COMMAND) else {
        die("made-up server: no such command", 127);
    };
    if host["daychain"] == false {
        die("sh: /opt/daychain/bin/daychain: not found", 127);
    }
    if let Some(program) = host["runs"].as_array() {
        let words = program
            .iter()
            .map(|w| w.as_str().unwrap())
            .chain(asked.command.split(' ').skip(2));
        let words: Vec<_> = words.collect();
        // The bridge itself instead of a made-up one, in the place of this process.
        let failed = Command::new(words[0]).args(&words[1..]).exec();
        die(&format!("made-up server: {failed}"), 126);
    }
    print!("{}", text(host, "prints").unwrap_or(""));
    std::io::stdout().flush().unwrap();
    if host["hangs"] == "greeting" {
        tokio::time::sleep(Duration::from_secs(600)).await;
    }
    if let Some(ms) = host["late"].as_u64() {
        tokio::time::sleep(Duration::from_millis(ms)).await;
    }
    if let Some(code) = host["exits"].as_i64() {
        die(text(host, "says").unwrap_or(""), code as i32);
    }
    let factories = host["factories"].as_array().cloned().unwrap_or_default();
    let greet = |hello: Value| {
        let hello = text(host, "greets").map_or(hello.to_string(), String::from);
        print!("\nDAYCHAIN-BRIDGE {hello}\n");
        std::io::stdout().flush().unwrap();
    };
    if ask == "--list" {
        let public = |f: &Value| json!({ "short": f["short"], "name": f["name"], "can": f["can"] });
        let list: Vec<_> = factories.iter().map(public).collect();
        greet(json!({ "v": 1, "factories": list }));
        return;
    }
    let short = ask
        .strip_prefix("--factory ")
        .expect("one of two questions");
    let factory = factories.iter().find(|f| f["short"] == short);
    let Some(factory) = factory else {
        greet(json!({ "v": 1, "short": short, "can": "not-allowed" }));
        return;
    };
    greet(json!({ "v": 1, "short": short, "can": factory["can"] }));
    if factory["can"] != "open" {
        return;
    }
    if let Some(noise) = text(host, "noise") {
        while stdout().write_all(noise.as_bytes()).await.is_ok() {}
    }
    carry(factory["door"].as_str().unwrap().to_string()).await;
}

type Out = Arc<Mutex<tokio::io::Stdout>>;

async fn put(out: &Out, kind: u8, channel: u32, bytes: &[u8]) {
    let mut frame = vec![kind];
    frame.extend(channel.to_be_bytes());
    frame.extend((bytes.len() as u32).to_be_bytes());
    frame.extend(bytes);
    let mut out = out.lock().await;
    if out.write_all(&frame).await.is_err() || out.flush().await.is_err() {
        exit(0);
    }
}

async fn carry(door: String) {
    let out: Out = Arc::new(Mutex::new(stdout()));
    let mut from = stdin();
    let mut channels: HashMap<u32, mpsc::UnboundedSender<Option<Vec<u8>>>> = HashMap::new();
    loop {
        let mut head = [0; 9];
        if from.read_exact(&mut head).await.is_err() {
            exit(0);
        }
        let number = |at: usize| u32::from_be_bytes(head[at..at + 4].try_into().unwrap());
        let mut bytes = vec![0; number(5) as usize];
        from.read_exact(&mut bytes).await.unwrap();
        let channel = number(1);
        match head[0] {
            1 => {
                let (to, hears) = mpsc::unbounded_channel();
                channels.insert(channel, to);
                tokio::spawn(one(door.clone(), channel, hears, out.clone()));
            }
            2 => drop(channels.get(&channel).map(|c| c.send(Some(bytes)))),
            3 => drop(channels.get(&channel).map(|c| c.send(None))),
            4 => drop(channels.remove(&channel)),
            kind => die(&format!("made-up bridge: no frame has the kind {kind}"), 2),
        }
    }
}

async fn one(
    door: String,
    channel: u32,
    mut hears: mpsc::UnboundedReceiver<Option<Vec<u8>>>,
    out: Out,
) {
    let Ok(stream) = UnixStream::connect(door).await else {
        return put(&out, 4, channel, &[]).await;
    };
    let (mut read, mut write) = stream.into_split();
    let into = async {
        let mut piece = vec![0; 64 * 1024];
        loop {
            match read.read(&mut piece).await {
                Ok(0) => return put(&out, 3, channel, &[]).await,
                Ok(n) => put(&out, 2, channel, &piece[..n]).await,
                Err(_) => return put(&out, 4, channel, &[]).await,
            }
        }
    };
    tokio::pin!(into);
    let mut ended = false;
    loop {
        tokio::select! {
            () = &mut into => return,
            heard = hears.recv(), if !ended => match heard {
                Some(Some(bytes)) => drop(write.write_all(&bytes).await),
                Some(None) => {
                    let _ = write.shutdown().await;
                    ended = true;
                }
                // Broken off.
                None => return,
            }
        }
    }
}

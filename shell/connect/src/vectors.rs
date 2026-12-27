//! Every example of the contract's vectors.json, which the TypeScript side is tested against as well.

use bytes::BytesMut;
use serde_json::{json, Value};
use std::{path::Path, time::Duration};

use crate::{
    calls::screen_call,
    frames::{self, Kind},
    identity::{agree, is_factory_key, Identity, Range, PROTOCOLS},
    limits::Limits,
    reason::Reason,
    server_keys::ServerKey,
    ssh::ssh_call,
    typed::{is_factory_name, Code, InviteLink, Target},
};

fn vectors() -> Value {
    let file = Path::new(env!("CARGO_MANIFEST_DIR")).join("contract/vectors.json");
    serde_json::from_str(&std::fs::read_to_string(file).unwrap()).unwrap()
}
fn list(of: &Value) -> &Vec<Value> {
    let list = of.as_array().unwrap();
    assert!(!list.is_empty());
    list
}
fn text(of: &Value) -> &str {
    of.as_str().unwrap()
}

#[test]
fn what_is_typed_or_pasted() {
    let v = vectors();
    let target = |t: &str| {
        let read = Target::read(t);
        read.map(|t| json!({ "user": t.user(), "host": t.host(), "port": t.port() }))
    };
    let code = |t: &str| Code::read(t).map(|c| json!({ "invite": c.invite, "secret": c.secret }));
    let invite = |t: &str| {
        let read = InviteLink::read(t);
        read.map(|i| json!({ "host": i.host, "port": i.port, "factory": i.factory, "invite": i.invite, "secret": i.secret }))
    };
    type Read<'a> = &'a dyn Fn(&str) -> Option<Value>;
    let all: [(&str, &str, Read); 3] = [
        ("targets", "typed", &target),
        ("codes", "typed", &code),
        ("invites", "pasted", &invite),
    ];
    for (name, field, read) in all {
        for e in list(&v[name]["good"]) {
            assert_eq!(read(text(&e[field])).as_ref(), Some(&e["gives"]), "{e}");
        }
        for e in list(&v[name]["bad"]) {
            assert_eq!(read(text(e)), None, "{name} {e}");
        }
    }
    // What is shown can be typed again, and what is read from disk goes through the same grammar.
    for e in list(&v["targets"]["good"]) {
        let to = Target::read(text(&e["typed"])).unwrap();
        assert_eq!(Target::read(&to.spelled()).as_ref(), Some(&to));
        assert_eq!(
            serde_json::from_value::<Target>(e["gives"].clone()).unwrap(),
            to
        );
    }
    for bad in ["-oProxyCommand=x", "a b", "", "a@b"] {
        let written = json!({ "user": null, "host": bad, "port": null });
        assert!(serde_json::from_value::<Target>(written).is_err(), "{bad}");
    }
    for e in list(&v["factoryNames"]["good"]) {
        assert!(is_factory_name(text(e)), "{e}");
    }
    for e in list(&v["factoryNames"]["bad"]) {
        assert!(!is_factory_name(text(e)), "{e}");
    }
}

#[test]
fn versions_and_identity() {
    let v = vectors();
    let range = |v: &Value| serde_json::from_value::<Range>(v.clone()).unwrap();
    for e in list(&v["versions"]) {
        let got = match agree(range(&e["app"]), range(&e["factory"])) {
            Ok(both) => json!(both),
            Err(why) => json!(why),
        };
        assert_eq!(got, e["gives"], "{e}");
    }
    let read = |e: &Value| Identity::read(text(&e["nonce"]), &e["answer"].to_string());
    for e in list(&v["identity"]["good"]) {
        let said = read(e).expect("a good proof");
        assert_eq!(json!(said.key), e["answer"]["key"]);
        assert_eq!(json!(said.tls), e["answer"]["tls"]);
        assert_eq!(json!(said.moved), e["answer"]["moved"]);
    }
    for e in list(&v["identity"]["bad"]) {
        assert!(read(e).is_none(), "{e}");
    }
    // The right form is part of the proof.
    let good = &v["identity"]["good"][0];
    for field in ["key", "protocol", "tls", "moved", "signature"] {
        let mut less = good.clone();
        less["answer"].as_object_mut().unwrap().remove(field);
        assert!(read(&less).is_none(), "without {field}");
    }
}

#[test]
fn what_the_screens_may_ask() {
    let v = vectors();
    let get = |e: &Value| screen_call(text(&e["method"]), text(&e["path"]));
    for e in list(&v["screenCalls"]["good"]) {
        assert_eq!(get(e), e["gives"].as_str(), "{e}");
        // What passes goes on the line unchanged.
        let sent: hyper::Uri = text(&e["path"]).parse().unwrap();
        assert_eq!(sent.to_string(), text(&e["path"]));
    }
    for e in list(&v["screenCalls"]["bad"]) {
        assert_eq!(get(e), None, "{e}");
    }
}

#[test]
fn the_road_to_a_server() {
    let v = &vectors()["bridge"];
    for e in list(&v["ssh"]) {
        let to: Target = serde_json::from_value(e["to"].clone()).unwrap();
        let words = ssh_call(Path::new(text(&e["known"])), &to, e["short"].as_str());
        let words: Vec<_> = words.iter().map(|w| w.to_str().unwrap()).collect();
        assert_eq!(json!(words), e["words"]);
    }
    let key = ServerKey::read(text(&v["serverKey"]["line"])).unwrap();
    let gives = json!({ "type": key.kind, "fingerprint": key.fingerprint });
    assert_eq!(gives, v["serverKey"]["gives"]);
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}
fn unhex(text: &str) -> Vec<u8> {
    let byte = |i| u8::from_str_radix(&text[i..i + 2], 16).unwrap();
    (0..text.len()).step_by(2).map(byte).collect()
}

#[test]
fn frames_cut_at_every_byte() {
    let v = &vectors()["bridge"]["frames"];
    let whole = unhex(text(&v["good"]["bytes"]));
    let mut written = BytesMut::new();
    for cut in 0..=whole.len() {
        let (mut held, mut got) = (BytesMut::new(), vec![]);
        for piece in [&whole[..cut], &whole[cut..]] {
            held.extend_from_slice(piece);
            while let Some(frame) = frames::read(&mut held).unwrap() {
                let kind = match frame.kind {
                    Kind::Open => "open",
                    Kind::Data => "data",
                    Kind::End => "end",
                    Kind::Gone => "gone",
                };
                got.push(
                    json!({ "kind": kind, "channel": frame.channel, "bytes": hex(&frame.bytes) }),
                );
                if cut == 0 {
                    frames::write(&mut written, frame.kind, frame.channel, &frame.bytes);
                }
            }
        }
        assert_eq!(json!(got), v["good"]["gives"], "cut at {cut}");
        assert!(held.is_empty());
    }
    assert_eq!(written, whole);
    for e in list(&v["bad"]) {
        let mut held = BytesMut::from(&unhex(text(e))[..]);
        assert!(frames::read(&mut held).is_err(), "{e}");
    }
}

#[test]
fn the_fixed_values() {
    let v = &vectors()["fixed"];
    assert_eq!(json!(PROTOCOLS), v["protocols"]);
    let l = Limits::default();
    let ms = |d: Duration| d.as_millis() as u64;
    let ours = json!({
        "answerBytes": l.answer_bytes, "eventBytes": l.event_bytes, "eventsPerSecond": l.events_per_second, "openCalls": l.open_calls,
        "connectMs": ms(l.connect), "longestConnectMs": ms(l.longest_connect), "readMs": ms(l.read), "writeMs": ms(l.write), "answerMs": ms(l.answer),
        "transferSilentMs": ms(l.transfer_silent), "transferBytes": l.transfer_bytes, "silentMs": ms(l.silent),
    });
    assert_eq!(ours, v["limits"]);
    let reasons: Vec<Value> = Reason::ALL.iter().map(|r| json!(r)).collect();
    assert_eq!(json!(reasons), v["reasons"]);
    let headers = ["protocol", "action", "surface"].map(|h| text(&v["headers"][h]).to_lowercase());
    assert_eq!(crate::line::HEADERS.map(String::from), headers);
    assert_eq!(
        json!(crate::transfer::RESULT_HEADER),
        json!(text(&v["resultHeader"]).to_lowercase())
    );
    assert_eq!(json!(crate::http::DOOR_HOST), v["doorHost"]);
    assert_eq!(crate::bridge::MARK, text(&v["bridgeMark"]).as_bytes());
    assert_eq!(
        json!({ "open": Kind::Open as u8, "data": Kind::Data as u8, "end": Kind::End as u8, "gone": Kind::Gone as u8, "mostBytes": frames::MOST }),
        v["bridgeFrame"]
    );
    assert!(is_factory_key(&format!("{}E", "A".repeat(42))));
}

#[tokio::test]
async fn the_first_line_of_a_bridge() {
    for e in list(&vectors()["bridge"]["greeting"]) {
        let mut printed = text(&e["printed"]).as_bytes();
        let (hello, after) = crate::bridge::greeting(&mut printed)
            .await
            .unwrap()
            .unwrap();
        assert_eq!(serde_json::from_str::<Value>(&hello).unwrap(), e["gives"]);
        assert!(after.is_empty());
    }
}

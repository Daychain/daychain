//! Which addresses each window may load.
//! The main window shows the service on loopback and nothing else. The first window shows bundled pages only.

use std::path::Path;

use tauri::Url;

use crate::trouble::{Press, Word};

#[derive(Debug, PartialEq)]
pub enum Nav {
    /// The service itself: load it in the window.
    Allow,
    /// A web link to somewhere else: hand it to the system browser.
    External,
    /// Anything else is dropped.
    Block,
}

#[derive(Debug, PartialEq)]
pub enum Local {
    Allow,
    /// A button of the first window.
    Press(Press),
    Block,
}

/// The address a window opens: the page's own place (from "#/" on, or empty), and what signs it in. Both stand in the fragment,
/// which is never sent over the network, and the page takes the second part out at once.
pub fn service_url(port: u16, token: &str, place: &str) -> Result<Url, String> {
    let place = place.strip_prefix('#').map(|rest| format!("{rest}&")).unwrap_or_default();
    Url::parse(&format!("http://127.0.0.1:{port}/#{place}token={token}&shell=1"))
        .map_err(|e| format!("The address of the service could not be built: {e}."))
}

pub fn decide(url: &Url, port: u16) -> Nav {
    let web = matches!(url.scheme(), "http" | "https");
    if url.scheme() == "http"
        && url.host_str() == Some("127.0.0.1")
        && url.port_or_known_default() == Some(port)
    {
        Nav::Allow
    } else if url.as_str() == "about:srcdoc" {
        // A frame whose content the page itself wrote. It cannot be the page of a window, and no frame gets a call of the app.
        Nav::Allow
    } else if web && url.has_host() {
        Nav::External
    } else {
        Nav::Block
    }
}

pub fn decide_local(url: &Url) -> Local {
    if url.scheme() != "tauri" || url.host_str() != Some("localhost") {
        Local::Block
    } else {
        match url.path().strip_prefix("/do/") {
            Some(name) => Press::named(name).map_or(Local::Block, Local::Press),
            None => Local::Allow,
        }
    }
}

/// What the first window shows, packed for the fragment of its address: words, which its page shows as plain text. `count` makes each
/// address new, so the page notices the same words a second time.
pub fn word_fragment(count: u32, word: &Word, log_file: Option<&Path>) -> String {
    let log_file = log_file.map(|file| file.display().to_string()).unwrap_or_default();
    url::form_urlencoded::Serializer::new(String::new())
        .append_pair("n", &count.to_string())
        .append_pair("word", &serde_json::to_string(word).expect("plain words"))
        .append_pair("log", &log_file)
        .finish()
}

/// Scheme and host only, for the log. Paths, queries and fragments can hold secrets and are left out.
pub fn place(url: &Url) -> String {
    match url.host_str() {
        Some(host) => format!("{}://{host}", url.scheme()),
        None => format!("{}:", url.scheme()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn main(address: &str) -> Nav {
        decide(&Url::parse(address).expect("address"), 4180)
    }

    fn local(address: &str) -> Local {
        decide_local(&Url::parse(address).expect("address"))
    }

    #[test]
    fn the_service_origin_is_allowed() {
        assert_eq!(main("http://127.0.0.1:4180/"), Nav::Allow);
        assert_eq!(main("http://127.0.0.1:4180/#token=abc&shell=1"), Nav::Allow);
        assert_eq!(main("http://127.0.0.1:4180/assets/app.js?v=2"), Nav::Allow);
        assert_eq!(main("http://127.0.0.1:4180/#/w/demo/c/team"), Nav::Allow);
        assert_eq!(main("about:srcdoc"), Nav::Allow);
    }

    #[test]
    fn other_web_origins_go_to_the_browser() {
        for address in [
            "https://example.com/",
            "http://example.com:4180/",
            "http://127.0.0.1:4181/",
            "http://127.0.0.1/",
            "https://127.0.0.1:4180/",
            "http://localhost:4180/",
            "http://[::1]:4180/",
            "http://127.0.0.1.example.com:4180/",
            "http://127.0.0.1:4180@example.com/",
            "http://example.com/?next=http://127.0.0.1:4180/",
        ] {
            assert_eq!(main(address), Nav::External, "{address}");
        }
    }

    #[test]
    fn everything_else_is_blocked() {
        for address in [
            "file:///etc/hosts",
            "data:text/html,hello",
            "javascript:alert(1)",
            "about:blank",
            "blob:http://127.0.0.1:4180/7c1f",
            "tauri://localhost/start.html",
            "mailto:someone@example.com",
            "ftp://127.0.0.1:4180/",
        ] {
            assert_eq!(main(address), Nav::Block, "{address}");
        }
    }

    #[test]
    fn the_service_address_carries_token_and_shell_mark() {
        let url = service_url(4194, "abc-DEF_123", "").expect("address");
        assert_eq!(
            url.as_str(),
            "http://127.0.0.1:4194/#token=abc-DEF_123&shell=1"
        );
        assert_eq!(decide(&url, 4194), Nav::Allow);
        assert_eq!(decide(&url, 4180), Nav::External);
        // Back at the place where the window was.
        let url = service_url(4194, "abc", "#/w/demo/c/tasks").expect("address");
        assert_eq!(url.as_str(), "http://127.0.0.1:4194/#/w/demo/c/tasks&token=abc&shell=1");
    }

    #[test]
    fn the_first_window_stays_on_bundled_pages() {
        assert_eq!(
            local("tauri://localhost/start.html#n=1&what=x"),
            Local::Allow
        );
        assert_eq!(local("tauri://localhost/start.css"), Local::Allow);
        assert_eq!(local("tauri://localhost/do/again"), Local::Press(Press::Again));
        assert_eq!(local("tauri://localhost/do/other-port"), Local::Press(Press::OtherPort));
        assert_eq!(local("tauri://localhost/do/anything"), Local::Block);
        assert_eq!(local("tauri://example.com/do/again"), Local::Block);
        assert_eq!(local("http://127.0.0.1:4180/"), Local::Block);
        assert_eq!(local("https://example.com/do/again"), Local::Block);
        assert_eq!(local("file:///do/again"), Local::Block);
    }

    #[test]
    fn the_words_survive_the_trip_through_an_address() {
        let word = Word {
            title: "No".into(),
            what: "The file /state dir/config.json cannot be used: \"port\" must be 1 to 65535 & whole. <b>#x</b> 100%".into(),
            todo: vec!["Press “Try again”.".into()],
            presses: vec![Press::Again, Press::OtherPort],
            said: "one\ntwo".into(),
            waits: false,
        };
        let fragment = word_fragment(2, &word, Some(Path::new("/state dir/desktop.log")));
        let mut url = Url::parse("tauri://localhost/start.html").expect("address");
        url.set_fragment(Some(&fragment));
        assert_eq!(decide_local(&url), Local::Allow);
        // The page reads it the same way: as form fields in the fragment.
        let read: Vec<(String, String)> = url::form_urlencoded::parse(url.fragment().expect("fragment").as_bytes()).into_owned().collect();
        assert_eq!(read[0], ("n".into(), "2".into()));
        assert_eq!(serde_json::from_str::<serde_json::Value>(&read[1].1).expect("JSON"), serde_json::to_value(&word).expect("words"));
        assert_eq!(read[1].1.matches("other-port").count(), 1);
        assert_eq!(read[2], ("log".into(), "/state dir/desktop.log".into()));
        assert!(word_fragment(1, &word, None).ends_with("&log="));
    }

    #[test]
    fn the_log_gets_no_path_query_or_fragment() {
        let url =
            Url::parse("https://example.com/private/path?key=secret#token=abc").expect("address");
        assert_eq!(place(&url), "https://example.com");
        let url = Url::parse("data:text/html,secret").expect("address");
        assert_eq!(place(&url), "data:");
        let url = service_url(4180, "abcdefghijklmnopqrstuvwxyz", "").expect("address");
        assert_eq!(place(&url), "http://127.0.0.1");
    }
}

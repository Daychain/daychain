//! The command `daychain` in the Terminal, for who likes to type. The app has it inside; a terminal finds it only after a link was made.
//! The command itself knows how (`daychain path:add`, cli/src/path.ts): it is asked what it would do, the person reads that, and only after
//! their yes it does it.

use std::path::{Path, PathBuf};
use std::process::Command;

use objc2::MainThreadMarker;
use serde::Deserialize;
use tauri::{AppHandle, Manager};

use crate::shell::Shell;
use crate::words::one_line;
use crate::{mac, windows};

/// Its answer to `--json`.
#[derive(Deserialize)]
struct Said {
    ok: bool,
    code: i32,
    data: Option<Plan>,
    error: Option<Fault>,
}

#[derive(Deserialize)]
struct Plan {
    link: PathBuf,
    settings: Option<Settings>,
    #[serde(default)]
    changed: bool,
}

#[derive(Deserialize)]
struct Settings {
    file: PathBuf,
}

#[derive(Deserialize)]
struct Fault {
    message: String,
    #[serde(default)]
    next: String,
}

/// It wants a yes first.
const NEEDS_YES: i32 = 3;

#[derive(Debug, PartialEq)]
enum Word {
    /// What would be done.
    Ask { more: String },
    Tell { title: String, more: String },
}

/// A path as a person knows it.
fn short(path: &Path, person: Option<&str>) -> String {
    let inside = person.and_then(|person| path.strip_prefix(person).ok());
    one_line(&inside.map_or_else(|| path.display().to_string(), |inside| format!("~/{}", inside.display())), 200)
}

fn word(output: &[u8], person: Option<&str>) -> Word {
    let tell = |title: &str, more: String| Word::Tell { title: title.into(), more };
    let not = "daychain was not added to the Terminal";
    let Ok(Said { ok, code, data, error }) = serde_json::from_slice(output) else {
        return tell(not, "The command in the app did not answer. Nothing was changed.".into());
    };
    match (data, error) {
        (Some(plan), _) if !ok && code == NEEDS_YES => {
            let link = format!("A link to this app is made at {}.", short(&plan.link, person));
            let line = plan.settings.map(|settings| format!(" One line at the end of {} tells the Terminal to look there.", short(&settings.file, person)));
            Word::Ask { more: format!("{link}{} Nothing else changes, and it can be taken back with daychain path:remove.", line.unwrap_or_default()) }
        }
        (Some(plan), _) if ok && plan.changed => tell("daychain is ready", "Open a new window of the Terminal, and type daychain.".into()),
        (Some(_), _) if ok => tell("daychain is there already", "Open a new window of the Terminal, and type daychain.".into()),
        (_, Some(fault)) => tell(not, one_line(&format!("{} {}", fault.message, fault.next), 600)),
        _ => tell(not, "The command in the app did not say why.".into()),
    }
}

/// Where it is in the app. None in a build without it.
pub fn command(app: &AppHandle) -> Option<PathBuf> {
    app.path().resource_dir().ok().map(|folder| folder.join("bin/daychain")).filter(|program| program.is_file())
}

/// What `path:remove` would take away.
#[derive(Deserialize)]
struct Gone {
    data: Option<Links>,
}

#[derive(Deserialize)]
struct Links {
    links: Vec<PathBuf>,
}

/// Where `path:add` can have put the link for everybody. The folders of the person's own are always looked at.
const WHERE: &str = "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin";

/// Takes the command out of the Terminal again, when the app is taken off this Mac. The command removes each link to a Daychain, and there can
/// be another one on this Mac whose link it is. So it is asked first what would go.
///
/// Told where to look, it does not start the shell of the person to find out. Their settings can hang, or read what macOS asks about first, and
/// the app would stand there half gone.
pub fn take_back(program: &Path) -> Result<(), String> {
    let ask = |yes: Option<&str>| {
        let mut command = Command::new(program);
        command.env("TERM", "dumb").env("PATH", WHERE).args(["path:remove", "--json"]).args(yes).output().map(|output| output.stdout)
    };
    let plan = ask(None).ok().and_then(|text| serde_json::from_slice::<Gone>(&text).ok()).and_then(|gone| gone.data);
    let Some(Links { links }) = plan else { return Err("the command in the Terminal stays: it did not say what would go".into()) };
    let here = program.canonicalize().ok();
    if links.iter().any(|link| link.canonicalize().ok() != here) {
        return Err("the command in the Terminal stays: it leads to another Daychain on this Mac".into());
    }
    ask(Some("--yes")).map(|_| ()).map_err(|why| format!("the command in the Terminal stays: {why}"))
}

/// Chosen in the menu.
pub fn offer(app: &AppHandle) {
    run(app, false);
}

fn run(app: &AppHandle, yes: bool) {
    let Some(program) = command(app) else { return };
    let app = app.clone();
    std::thread::spawn(move || {
        let mut command = Command::new(program);
        command.args(["path:add", "--json"]).args(yes.then_some("--yes"));
        let output = command.output().map(|output| output.stdout).unwrap_or_default();
        let word = word(&output, std::env::var("HOME").ok().as_deref());
        if let Word::Tell { title, .. } = &word {
            app.state::<Shell>().say(&format!("asked for the command in the Terminal: {title}"));
        }
        let handle = app.clone();
        let _ = app.run_on_main_thread(move || show(&handle, word));
    });
}

fn show(app: &AppHandle, word: Word) {
    let window = windows::front(app);
    windows::show(app, window.clone());
    let over = MainThreadMarker::new().and_then(|mtm| windows::native(mtm, &window?).map(|over| (mtm, over)));
    let Some((mtm, over)) = over else { return };
    match word {
        Word::Tell { title, more } => mac::dialogs::tell(mtm, &over, &title, &more, || {}),
        Word::Ask { more } => {
            let app = app.clone();
            mac::dialogs::ask(mtm, &over, "Use daychain in the Terminal?", &more, "Not Now", "Add It", move |go| {
                if go {
                    run(&app, true);
                }
            });
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn read(text: &str) -> Word {
        word(text.as_bytes(), Some("/Users/olive"))
    }

    #[test]
    fn the_person_reads_what_would_be_done() {
        let plan = r#"{"link":"/Users/olive/.local/bin/daychain","program":"/Applications/Daychain.app/x","settings":{"file":"/Users/olive/.zshrc","line":"export"},"first":null,"changed":false}"#;
        let asked = read(&format!(r#"{{"ok":false,"command":"path:add","code":3,"data":{plan},"error":{{"message":"Nothing was changed yet.","next":"x"}}}}"#));
        let Word::Ask { more } = asked else { panic!("{asked:?}") };
        assert!(more.contains("at ~/.local/bin/daychain.") && more.contains("end of ~/.zshrc"), "{more}");
        let none = plan.replace(r#"{"file":"/Users/olive/.zshrc","line":"export"}"#, "null").replace("/Users/olive/.local", "/opt/homebrew");
        let Word::Ask { more } = read(&format!(r#"{{"ok":false,"code":3,"data":{none},"error":null}}"#)) else { panic!("no question") };
        assert!(more.contains("at /opt/homebrew/bin/daychain. Nothing else"), "{more}");
        for (changed, title) in [("true", "daychain is ready"), ("false", "daychain is there already")] {
            let done = read(&format!(r#"{{"ok":true,"code":0,"data":{},"error":null}}"#, plan.replace("false", changed)));
            assert!(matches!(&done, Word::Tell { title: said, .. } if said == title), "{done:?}");
        }
    }

    #[test]
    fn a_refusal_is_said_in_its_own_words() {
        let no = read(r#"{"ok":false,"code":1,"data":null,"error":{"message":"There is another daychain at /usr/local/bin/daychain.","next":"Look at that file."}}"#);
        assert!(matches!(&no, Word::Tell { more, .. } if more.ends_with("daychain. Look at that file.")), "{no:?}");
        for broken in ["", "{", "[]", r#"{"ok":true,"code":0,"data":null,"error":null}"#] {
            assert!(matches!(read(broken), Word::Tell { title, .. } if title.contains("was not added")), "{broken}");
        }
    }

    #[test]
    fn only_the_link_to_this_app_is_taken_back() {
        use std::fs;
        use std::os::unix::fs::{symlink, PermissionsExt};
        let place = tempfile::tempdir().expect("temp dir");
        let at = |name: &str| place.path().join(name);
        let (mine, other, link, done) = (at("Mine.app/daychain"), at("Other.app/daychain"), at("bin/daychain"), at("done"));
        // It answers as the command does: without the yes it says what would go.
        let text = format!(
            "#!/bin/sh\ncase \"$*\" in *--yes*) echo \"$TERM $PATH\" >> '{}';; *) printf '%s' '{{\"ok\":false,\"code\":3,\"data\":{{\"links\":[\"{}\"],\"settings\":null}}}}'; exit 3;; esac\n",
            done.display(),
            link.display()
        );
        for program in [&mine, &other] {
            fs::create_dir_all(program.parent().expect("a folder")).expect("folder");
            fs::write(program, &text).expect("file");
            fs::set_permissions(program, fs::Permissions::from_mode(0o755)).expect("may run");
        }
        fs::create_dir_all(at("bin")).expect("folder");
        symlink(&other, &link).expect("link");
        // Another Daychain on this Mac keeps its command.
        let why = take_back(&mine).expect_err("not ours");
        assert!(why.contains("another"), "{why}");
        assert!(!done.exists());
        fs::remove_file(&link).expect("remove");
        symlink(&mine, &link).expect("link");
        take_back(&mine).expect("ours");
        // Without a kind of terminal the command would start the shell of the person, whose settings can hang or make macOS ask something.
        assert_eq!(fs::read_to_string(&done).expect("was run"), format!("dumb {WHERE}\n"));
    }
}

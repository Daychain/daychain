//! "Take Daychain off this Mac". The app takes away what it put outside of its own folder, and when the person wants it the factory of this Mac
//! too. Whatever is a file goes to the Trash and is not erased, so that until the Trash is emptied all of it can be put back. The app itself
//! cannot do the last step: the Finder shows it, and the person puts it into the Trash.

use std::fs;
use std::path::{Path, PathBuf};

use tauri::{AppHandle, Manager, WebviewWindow};

use crate::agree::Sure;
use crate::calls::Answer;
use crate::shell::{held, Shell};
use crate::words::one_line;
use crate::{mac, service, terminal, windows};

/// What the person said, for when the app has ended everything else.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Leaves {
    pub factory: bool,
}

struct Question {
    title: &'static str,
    more: String,
    stay: &'static str,
    go: &'static str,
}

fn first(working: u32) -> Question {
    let work = match working {
        0 => String::new(),
        1 => " One agent is at work, and stops.".into(),
        many => format!(" {many} agents are at work, and stop."),
    };
    Question {
        title: "Take Daychain off this Mac?",
        more: format!(
            "Daychain closes and does not start by itself any more.{work} The command in the Terminal goes, and what the app kept for its pages: \
             your layouts, and what you wrote and did not send. Factories on other computers go on without this Mac. At the end the Finder shows \
             you the app, and you put it into the Trash."
        ),
        stay: "Not Now",
        go: "Take It Off",
    }
}

/// `made`: the products that lie in the folder, because they began here.
fn second(home: &str, made: &[String]) -> Question {
    let products = match made {
        [] => String::new(),
        [one] => format!(" The product {one} was made here, so it is in there too."),
        many => format!(" {} products were made here, so they are in there too: {}.", many.len(), one_line(&many.join(", "), 200)),
    };
    Question {
        title: "Put the factory on this Mac into the Trash as well?",
        more: format!(
            "It is the folder {home}: what was done, the messages, the keys, and how this Mac signs in to other factories.{products} Products in \
             folders of your own stay where they are, and so do the copies for safety. Until you empty the Trash you can put it back."
        ),
        stay: "Keep It",
        go: "To the Trash",
    }
}

/// The names of the products in the folder of the factory. "shop.new" is one that was never finished.
fn made_here(home: &Path) -> Vec<String> {
    let entries = fs::read_dir(home.join("projects")).into_iter().flatten().flatten();
    let mut names: Vec<_> = entries.filter(|entry| entry.path().is_dir()).map(|entry| entry.file_name().to_string_lossy().into_owned()).collect();
    names.retain(|name| !name.ends_with(".new") && !name.starts_with('.'));
    names.sort();
    names
}

/// Whether the folder is that of a factory and of nothing else. DAYCHAIN_HOME can name any folder, also the one with everything of a person.
fn is_only_the_factory(home: &Path, person: &Path) -> bool {
    !person.starts_with(home) && home.join("desktop").is_dir() && home.join("control.db").is_file()
}

/// What the pages keep: macOS makes these folders for each app, under its name.
fn of_the_pages(person: &Path, app: Option<&str>) -> Vec<PathBuf> {
    let Some(app) = app else { return vec![] };
    // A name that is none must never lead to the folder that every app shares.
    if app.is_empty() || app.contains('/') || app.starts_with('.') {
        return vec![];
    }
    ["WebKit", "Caches", "HTTPStorages"].iter().map(|kind| person.join("Library").join(kind).join(app)).filter(|folder| folder.is_dir()).collect()
}

/// Two questions, because the second is about more than the app. A no to the first changes nothing.
pub fn ask(app: &AppHandle, window: &WebviewWindow, answer: Answer) {
    let Question { title, more, stay, go } = first(held(&app.state::<Shell>().status).working_here());
    let (handle, over) = (app.clone(), window.clone());
    Sure { title: title.into(), more, stay, go }.ask(app, window, answer, move |yes, answer| {
        answer(Ok(serde_json::json!({ "goes": yes })));
        if yes {
            and_the_factory(handle, &over);
        }
    });
}

fn and_the_factory(app: AppHandle, window: &WebviewWindow) {
    let shell = app.state::<Shell>();
    // One that this app did not start goes on when the app is gone, and its folder has to stay under it.
    let ends = held(&shell.service).is_none() || service::is_ours(&shell.ours);
    let person = std::env::var_os("HOME").map(PathBuf::from).unwrap_or_default();
    let home = shell.home.clone().ok().filter(|home| ends && is_only_the_factory(home, &person));
    let over = objc2::MainThreadMarker::new().and_then(|mtm| windows::native(mtm, window).map(|over| (mtm, over)));
    let (Some(home), Some((mtm, over))) = (home, over) else { return go(app.clone(), Leaves { factory: false }) };
    let place = home.strip_prefix(&person).map_or_else(|_| home.display().to_string(), |inside| format!("~/{}", inside.display()));
    let Question { title, more, stay, go: yes } = second(&one_line(&place, 200), &made_here(&home));
    let handle = app.clone();
    mac::dialogs::ask(mtm, &over, title, &more, stay, yes, move |factory| go(handle.clone(), Leaves { factory }));
}

/// What can be taken back while the app runs. The files follow at its very end, when nothing writes to them any more.
fn go(app: AppHandle, leaves: Leaves) {
    let shell = app.state::<Shell>();
    shell.say(if leaves.factory { "is taken off this Mac, with the factory" } else { "is taken off this Mac, and the factory stays" });
    if mac::login::is() != mac::login::Login::None {
        if let Err(why) = mac::login::set(false) {
            shell.say(&why);
        }
    }
    *held(&shell.leaves) = Some(leaves);
    let command = terminal::command(&app);
    std::thread::spawn(move || {
        if let Some(program) = command {
            if let Err(why) = terminal::take_back(&program) {
                app.state::<Shell>().say(&why);
            }
        }
        app.exit(0);
    });
}

/// After the service has ended. What could not be moved is shown in the Finder beside the app, so that nothing stays behind unsaid.
pub fn finish(app: &AppHandle) {
    let shell = app.state::<Shell>();
    let Some(leaves) = held(&shell.leaves).take() else { return };
    let person = std::env::var_os("HOME").map(PathBuf::from).unwrap_or_default();
    // Not the name in the configuration: another Daychain on this Mac can have that one, and would lose its layouts.
    let name = mac::own_name();
    let home = shell.home.as_ref().ok().filter(|home| leaves.factory && is_only_the_factory(home, &person));
    let folders = of_the_pages(&person, name.as_deref()).into_iter().chain(home.cloned());
    let mut shown = away(folders, mac::trash::put);
    if let Some(name) = &name {
        mac::trash::forget_choices(name);
    }
    shown.extend(mac::trash::this_app());
    mac::trash::show(&shown);
}

/// Gives back those that did not go.
fn away(folders: impl Iterator<Item = PathBuf>, put: impl Fn(&Path) -> Result<(), String>) -> Vec<PathBuf> {
    folders.filter(|folder| put(folder).is_err()).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn factory(place: &Path) -> PathBuf {
        let home = place.join("state/control");
        fs::create_dir_all(home.join("desktop")).expect("folder");
        fs::write(home.join("control.db"), "").expect("file");
        home
    }

    #[test]
    fn says_which_products_are_in_the_folder() {
        let place = tempfile::tempdir().expect("temp dir");
        let home = factory(place.path());
        assert_eq!(made_here(&home), Vec::<String>::new());
        assert!(!second("~/x", &[]).more.contains("made here"));
        for name in ["shop", "garden", "half.new", ".hidden"] {
            fs::create_dir_all(home.join("projects").join(name)).expect("folder");
        }
        fs::write(home.join("projects/note.txt"), "").expect("file");
        let made = made_here(&home);
        assert_eq!(made, ["garden", "shop"]);
        let more = second("~/x", &made).more;
        assert!(more.contains("2 products were made here") && more.contains("garden, shop") && more.contains("~/x"), "{more}");
        assert!(second("~/x", &made[..1]).more.contains("The product garden was made here"));
    }

    #[test]
    fn return_never_takes_anything_away() {
        assert_eq!((first(0).stay, second("~/x", &[]).stay), ("Not Now", "Keep It"));
        assert!(!first(0).more.contains("at work"));
        assert!(first(1).more.contains("One agent is at work") && first(3).more.contains("3 agents are at work"));
    }

    #[test]
    fn only_the_folder_of_a_factory_can_go() {
        let place = tempfile::tempdir().expect("temp dir");
        let home = factory(place.path());
        assert!(is_only_the_factory(&home, &place.path().join("person")));
        // The folder of the person, or one that it lies in, whatever DAYCHAIN_HOME says.
        assert!(!is_only_the_factory(&home, &home));
        assert!(!is_only_the_factory(&home, &home.join("person")));
        fs::remove_file(home.join("control.db")).expect("remove");
        assert!(!is_only_the_factory(&home, &place.path().join("person")));
    }

    #[test]
    fn only_the_folders_with_the_name_of_the_app_go() {
        let place = tempfile::tempdir().expect("temp dir");
        for folder in ["WebKit/dev.daychain.app", "Caches/dev.daychain.app", "Caches/dev.daychain.other"] {
            fs::create_dir_all(place.path().join("Library").join(folder)).expect("folder");
        }
        let folders = of_the_pages(place.path(), Some("dev.daychain.app"));
        assert_eq!(folders, ["WebKit", "Caches"].map(|kind| place.path().join("Library").join(kind).join("dev.daychain.app")));
        for name in ["", "..", ".", "a/b"] {
            assert_eq!(of_the_pages(place.path(), Some(name)), Vec::<PathBuf>::new());
        }
        // This test is no app, and macOS keeps nothing for it: then nobody else's goes in its place.
        assert_eq!(of_the_pages(place.path(), mac::own_name().as_deref()), Vec::<PathBuf>::new());
        // One that does not go is named.
        let stays = folders[1].clone();
        assert_eq!(away(folders.into_iter(), |folder| if folder.starts_with(place.path().join("Library/WebKit")) { Ok(()) } else { Err("no".into()) }), [stays]);
    }
}

//! The application menu: the usual parts of a Mac app, with the page's own items in their places.
//!
//! The page gives a list and hears which of its items was chosen. It cannot rename, hide or take the key of a usual part.

use std::collections::HashSet;

use serde::Deserialize;
use tauri::menu::{CheckMenuItemBuilder, IsMenuItem, Menu, MenuItemBuilder, PredefinedMenuItem, Submenu};
use tauri::{AppHandle, Runtime};

use crate::items::is_id;
use crate::keys::Key;
use crate::words::is_line;

const ITEMS: usize = 300;
const USUAL: [&str; 6] = ["app", "file", "edit", "view", "window", "help"];

/// The page's items for one menu.
#[derive(Clone, Debug, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct PageMenu {
    /// "app", "file", "edit", "view", "window" or "help" for a usual menu. Any other name is a menu of its own, between View and Window.
    pub name: String,
    pub items: Vec<PageItem>,
}

#[derive(Clone, Debug, Deserialize, PartialEq)]
#[serde(untagged)]
pub enum PageItem {
    Does(Does),
    Under(Under),
    Line(Line),
}

#[derive(Clone, Debug, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Does {
    pub id: String,
    pub title: String,
    #[serde(default)]
    pub key: Option<String>,
    /// Shown, and cannot be chosen now.
    #[serde(default)]
    pub off: bool,
    /// Shown with or without a tick. Left out: it has none.
    #[serde(default)]
    pub ticked: Option<bool>,
}

#[derive(Clone, Debug, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Under {
    pub title: String,
    pub items: Vec<Does>,
}

#[derive(Clone, Debug, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Line {
    pub line: bool,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Usual {
    About,
    Updates,
    /// The command `daychain` for who likes to type.
    Terminal,
    Services,
    Hide,
    HideOthers,
    ShowAll,
    Quit,
    Close { key: &'static str },
    Undo,
    Redo,
    Cut,
    Copy,
    Paste,
    PastePlain,
    SelectAll,
    ActualSize,
    Larger,
    Smaller,
    FullScreen,
    Minimize,
    Zoom,
    AllToFront,
    /// The first window was closed while others stayed.
    First,
}

#[derive(Clone, Debug, PartialEq)]
pub enum Entry {
    Usual(Usual),
    Page(PageItem),
    Gap,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Top {
    pub name: String,
    pub entries: Vec<Entry>,
}

/// What a click on an item of ours means. Items of the system do their work themselves.
#[derive(Clone, Debug, PartialEq)]
pub enum Chosen {
    Page(String),
    Updates,
    Terminal,
    Quit,
    Close,
    First,
    Zoom(Option<bool>),
}

const PAGE: &str = "page:";
const OWN: &str = "own:";

pub fn chosen(id: &str) -> Option<Chosen> {
    if let Some(id) = id.strip_prefix(PAGE) {
        return Some(Chosen::Page(id.into()));
    }
    Some(match id.strip_prefix(OWN)? {
        "updates" => Chosen::Updates,
        "terminal" => Chosen::Terminal,
        "quit" => Chosen::Quit,
        "close" => Chosen::Close,
        "first" => Chosen::First,
        "larger" => Chosen::Zoom(Some(true)),
        "smaller" => Chosen::Zoom(Some(false)),
        "actual" => Chosen::Zoom(None),
        _ => return None,
    })
}

pub fn check(menus: &[PageMenu]) -> Result<(), String> {
    let (mut names, mut ids, mut keys) = (HashSet::new(), HashSet::new(), Vec::new());
    let mut count = 0;
    let mut item = |does: &Does| -> Result<(), String> {
        if !is_id(&does.id) || !is_line(&does.title, 80) {
            return Err(format!("The item \"{}\" needs an id and a title of one line.", crate::words::one_line(&does.id, 40)));
        }
        if !ids.insert(does.id.clone()) {
            return Err(format!("The item \"{}\" is there twice.", does.id));
        }
        if let Some(text) = &does.key {
            let key = Key::for_menu(text)?;
            if keys.contains(&key) {
                return Err(format!("{text} is there twice."));
            }
            keys.push(key);
        }
        count += 1;
        if count > ITEMS { Err(format!("There are more than {ITEMS} items.")) } else { Ok(()) }
    };
    for menu in menus {
        let usual = USUAL.contains(&menu.name.as_str());
        let own = is_line(&menu.name, 24) && !USUAL.contains(&menu.name.to_lowercase().as_str());
        if !(usual || own) || !names.insert(&menu.name) || names.len() > 14 {
            return Err("Each menu has its own name, and a usual one is written small, like \"file\".".into());
        }
        for entry in &menu.items {
            match entry {
                PageItem::Does(does) => item(does)?,
                PageItem::Under(under) => {
                    if !is_line(&under.title, 80) {
                        return Err("An item with others under it needs a title of one line.".into());
                    }
                    under.items.iter().try_for_each(&mut item)?;
                }
                PageItem::Line(_) => {}
            }
        }
    }
    Ok(())
}

/// Joins groups with one line between them. Empty groups leave none.
fn join(groups: Vec<Vec<Entry>>) -> Vec<Entry> {
    groups.into_iter().filter(|group| !group.is_empty()).collect::<Vec<_>>().join(&Entry::Gap)
}

/// `can` are the items that not every build of the app has.
pub fn compose(app: &str, menus: &[PageMenu], can: &[Usual]) -> Vec<Top> {
    use Usual::*;
    let usual = |list: &[Usual]| list.iter().copied().map(Entry::Usual).collect::<Vec<_>>();
    let page = |name: &str| -> Vec<Entry> {
        let items = menus.iter().find(|menu| menu.name == name).map(|menu| menu.items.as_slice()).unwrap_or_default();
        items.iter().map(|item| if let PageItem::Line(_) = item { Entry::Gap } else { Entry::Page(item.clone()) }).collect()
    };
    // Command and W closes a tab when the page says so. Then the window has the key with Shift.
    let takes = |key: &str| menus.iter().flat_map(|menu| &menu.items).any(|item| matches!(item, PageItem::Does(does) if does.key.as_deref() == Some(key)));
    let close = Close { key: if takes("mod+w") { "mod+shift+w" } else { "mod+w" } };
    // A page that has a size of text of its own keeps it for all windows. Two ways to make it larger would add up.
    let sizes = if ["mod+=", "mod+-", "mod+0"].into_iter().any(takes) { &[][..] } else { &[ActualSize, Larger, Smaller][..] };
    let there = |list: &[Usual]| list.iter().copied().filter(|item| can.contains(item)).collect::<Vec<_>>();
    let own = there(&[Updates, Terminal]);
    let top = |name: &str, groups: Vec<Vec<Entry>>| Top { name: name.into(), entries: join(groups) };
    let mut tops = vec![
        top(app, vec![usual(&[&[About][..], &own].concat()), page("app"), usual(&[Services]), usual(&[Hide, HideOthers, ShowAll]), usual(&[Quit])]),
        top("File", vec![page("file"), usual(&[close])]),
        top("Edit", vec![usual(&[Undo, Redo]), usual(&[Cut, Copy, Paste, PastePlain, SelectAll]), page("edit")]),
        top("View", vec![page("view"), usual(sizes), usual(&[FullScreen])]),
    ];
    for menu in menus.iter().filter(|menu| !USUAL.contains(&menu.name.as_str())) {
        tops.push(top(&menu.name, vec![page(&menu.name)]));
    }
    tops.push(top("Window", vec![usual(&[Minimize, Zoom]), page("window"), usual(&[&there(&[First])[..], &[AllToFront]].concat())]));
    let help = page("help");
    if !help.is_empty() {
        tops.push(top("Help", vec![help]));
    }
    tops
}

type Boxed<R> = Box<dyn IsMenuItem<R>>;

fn page_item<R: Runtime>(app: &AppHandle<R>, does: &Does) -> tauri::Result<Boxed<R>> {
    let id = format!("{PAGE}{}", does.id);
    let key = does.key.as_deref().and_then(|text| Key::for_menu(text).ok()).map(Key::accelerator);
    Ok(match does.ticked {
        Some(ticked) => {
            let mut item = CheckMenuItemBuilder::with_id(id, &does.title).enabled(!does.off).checked(ticked);
            if let Some(key) = key {
                item = item.accelerator(key);
            }
            Box::new(item.build(app)?)
        }
        None => {
            let mut item = MenuItemBuilder::with_id(id, &does.title).enabled(!does.off);
            if let Some(key) = key {
                item = item.accelerator(key);
            }
            Box::new(item.build(app)?)
        }
    })
}

fn usual_item<R: Runtime>(app: &AppHandle<R>, usual: Usual) -> tauri::Result<Boxed<R>> {
    let own = |id: &str, title: &str, key: Option<&str>| -> tauri::Result<Boxed<R>> {
        let mut item = MenuItemBuilder::with_id(format!("{OWN}{id}"), title);
        if let Some(key) = key.and_then(|text| Key::read(text).ok()) {
            item = item.accelerator(key.accelerator());
        }
        Ok(Box::new(item.build(app)?))
    };
    let system = |item: tauri::Result<PredefinedMenuItem<R>>| item.map(|item| Box::new(item) as Boxed<R>);
    match usual {
        Usual::About => system(PredefinedMenuItem::about(app, None, None)),
        Usual::Updates => own("updates", "Check for Updates…", None),
        Usual::Terminal => own("terminal", "Use daychain in the Terminal…", None),
        Usual::Services => system(PredefinedMenuItem::services(app, None)),
        Usual::Hide => system(PredefinedMenuItem::hide(app, None)),
        Usual::HideOthers => system(PredefinedMenuItem::hide_others(app, None)),
        Usual::ShowAll => system(PredefinedMenuItem::show_all(app, None)),
        // Not the system's own item, so that work under way is asked about first.
        Usual::Quit => own("quit", &format!("Quit {}", app.package_info().name), Some("mod+q")),
        Usual::Close { key } => own("close", "Close Window", Some(key)),
        Usual::Undo => system(PredefinedMenuItem::undo(app, None)),
        Usual::Redo => system(PredefinedMenuItem::redo(app, None)),
        Usual::Cut => system(PredefinedMenuItem::cut(app, None)),
        Usual::Copy => system(PredefinedMenuItem::copy(app, None)),
        Usual::Paste => system(PredefinedMenuItem::paste(app, None)),
        Usual::PastePlain => system(PredefinedMenuItem::paste_and_match_style(app, None)),
        Usual::SelectAll => system(PredefinedMenuItem::select_all(app, None)),
        Usual::ActualSize => own("actual", "Actual Size", Some("mod+0")),
        Usual::Larger => own("larger", "Zoom In", Some("mod+=")),
        Usual::Smaller => own("smaller", "Zoom Out", Some("mod+-")),
        Usual::FullScreen => system(PredefinedMenuItem::fullscreen(app, None)),
        Usual::Minimize => system(PredefinedMenuItem::minimize(app, None)),
        Usual::Zoom => system(PredefinedMenuItem::maximize(app, None)),
        Usual::First => own("first", "Show the First Window", None),
        Usual::AllToFront => system(PredefinedMenuItem::bring_all_to_front(app, None)),
    }
}

fn entry<R: Runtime>(app: &AppHandle<R>, entry: &Entry) -> tauri::Result<Boxed<R>> {
    match entry {
        Entry::Gap | Entry::Page(PageItem::Line(_)) => Ok(Box::new(PredefinedMenuItem::separator(app)?)),
        Entry::Usual(usual) => usual_item(app, *usual),
        Entry::Page(PageItem::Does(does)) => page_item(app, does),
        Entry::Page(PageItem::Under(under)) => {
            let items = under.items.iter().map(|does| page_item(app, does)).collect::<tauri::Result<Vec<_>>>()?;
            Ok(Box::new(Submenu::with_items(app, &under.title, true, &borrowed(&items))?))
        }
    }
}

fn borrowed<R: Runtime>(items: &[Boxed<R>]) -> Vec<&dyn IsMenuItem<R>> {
    items.iter().map(|item| item.as_ref()).collect()
}

/// Makes the menu of the system. On a Mac this runs on the main thread.
pub fn build<R: Runtime>(app: &AppHandle<R>, tops: &[Top]) -> tauri::Result<Menu<R>> {
    let menu = Menu::new(app)?;
    for top in tops {
        let items = top.entries.iter().map(|one| entry(app, one)).collect::<tauri::Result<Vec<_>>>()?;
        let submenu = Submenu::with_items(app, &top.name, true, &borrowed(&items))?;
        menu.append(&submenu)?;
        // The system adds the list of open windows to the one, and its search field to the other.
        #[cfg(target_os = "macos")]
        match top.name.as_str() {
            "Window" => submenu.set_as_windows_menu_for_nsapp()?,
            "Help" => submenu.set_as_help_menu_for_nsapp()?,
            _ => {}
        }
    }
    Ok(menu)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn read(text: &str) -> Vec<PageMenu> {
        serde_json::from_str(text).expect("menus")
    }

    /// app/src/native.test.ts writes this file from the page's own list of actions. So a title that is too long, a key that belongs to
    /// a usual part or a name that is there twice is noticed here, and not by a menu that stays empty.
    #[test]
    fn the_menus_that_the_page_sends_are_taken() {
        let menus = read(include_str!("../../ui/menus.json"));
        assert_eq!(check(&menus), Ok(()));
        let ids: usize = menus.iter().map(|menu| menu.items.len()).sum();
        assert!(ids > 20, "{ids} items");
        assert!(compose("Daychain", &menus, &[]).len() >= USUAL.len());
    }

    fn list() -> Vec<PageMenu> {
        read(
            r#"[{"name":"app","items":[{"id":"settings","title":"Settings…","key":"mod+,"}]},
                {"name":"file","items":[{"id":"chat.new","title":"New Chat","key":"mod+n"},{"line":true},{"id":"tab.close","title":"Close Tab","key":"mod+w"}]},
                {"name":"edit","items":[{"title":"Find","items":[{"id":"find","title":"Find…","key":"mod+f"},{"id":"find.next","title":"Find Next","key":"mod+g","off":true}]}]},
                {"name":"view","items":[{"id":"rail","title":"Show Sidebar","key":"mod+b","ticked":true}]},
                {"name":"Go","items":[{"id":"go.home","title":"Home"}]},
                {"name":"help","items":[{"id":"keys","title":"All Keys"}]}]"#,
        )
    }

    fn titles(top: &Top) -> Vec<String> {
        let one = |entry: &Entry| match entry {
            Entry::Usual(usual) => format!("{usual:?}"),
            Entry::Page(PageItem::Does(does)) => does.title.clone(),
            Entry::Page(PageItem::Under(under)) => format!("{} ›", under.title),
            Entry::Gap | Entry::Page(PageItem::Line(_)) => "-".into(),
        };
        top.entries.iter().map(one).collect()
    }

    #[test]
    fn the_items_of_the_page_stand_in_their_places() {
        let menus = list();
        assert_eq!(check(&menus), Ok(()));
        let tops = compose("Daychain", &menus, &[]);
        let names: Vec<&str> = tops.iter().map(|top| top.name.as_str()).collect();
        assert_eq!(names, ["Daychain", "File", "Edit", "View", "Go", "Window", "Help"]);
        assert_eq!(titles(&tops[0]), ["About", "-", "Settings…", "-", "Services", "-", "Hide", "HideOthers", "ShowAll", "-", "Quit"]);
        assert_eq!(titles(&tops[1]), ["New Chat", "-", "Close Tab", "-", "Close { key: \"mod+shift+w\" }"]);
        assert_eq!(titles(&tops[2]).last().map(String::as_str), Some("Find ›"));
        assert_eq!(titles(&tops[3])[0], "Show Sidebar");
    }

    /// It still runs without being seen, so there has to be a way back to it.
    #[test]
    fn a_first_window_that_was_closed_is_in_the_window_menu() {
        let window = |can: &[Usual]| titles(compose("Daychain", &[], can).last().expect("a menu"));
        assert_eq!(window(&[Usual::First]), ["Minimize", "Zoom", "-", "First", "AllToFront"]);
        assert_eq!(window(&[]), ["Minimize", "Zoom", "-", "AllToFront"]);
        assert_eq!(chosen("own:first"), Some(Chosen::First));
    }

    /// Command and + would do two things in one: the page's own size, and that of the window.
    #[test]
    fn a_page_with_its_own_size_of_text_has_the_keys_for_it() {
        let tops = compose("Daychain", &read(r#"[{"name":"view","items":[{"id":"look.larger","title":"Larger text","key":"mod+="}]}]"#), &[]);
        assert_eq!(titles(&tops[3]), ["Larger text", "-", "FullScreen"]);
    }

    #[test]
    fn without_a_list_it_is_still_a_whole_menu() {
        let tops = compose("Daychain", &[], &[Usual::Terminal, Usual::Updates]);
        let names: Vec<&str> = tops.iter().map(|top| top.name.as_str()).collect();
        assert_eq!(names, ["Daychain", "File", "Edit", "View", "Window"]);
        assert_eq!(titles(&tops[0])[..3], ["About", "Updates", "Terminal"]);
        assert!(titles(&tops[3]).contains(&"ActualSize".to_string()));
        // No tab to close, so the usual key closes the window.
        assert_eq!(titles(&tops[1]), ["Close { key: \"mod+w\" }"]);
        // No line at an end, and never two together.
        for top in &tops {
            let titles = titles(top);
            assert!(titles.first().is_some_and(|t| t != "-") && titles.last().is_some_and(|t| t != "-"));
            assert!(titles.windows(2).all(|two| two != ["-", "-"]), "{titles:?}");
        }
    }

    #[test]
    fn a_list_that_breaks_a_rule_is_refused_as_a_whole() {
        let one = |item: &str| format!(r#"[{{"name":"file","items":[{item}]}}]"#);
        for (bad, says) in [
            (one(r#"{"id":"a","title":"A","key":"mod+q"}"#), "belongs to the system"),
            (one(r#"{"id":"a","title":"A","key":"k"}"#), "is not a key"),
            (one(r#"{"id":"a","title":"A","key":"mod+k"},{"id":"b","title":"B","key":"mod+k"}"#), "mod+k is there twice"),
            (one(r#"{"id":"a","title":"A"},{"id":"a","title":"B"}"#), "\"a\" is there twice"),
            (one(r#"{"id":"a","title":"A\nQuit"}"#), "a title of one line"),
            (one(r#"{"id":"a b","title":"A"}"#), "needs an id"),
            (r#"[{"name":"File","items":[]}]"#.into(), "written small"),
            (r#"[{"name":"Go","items":[]},{"name":"Go","items":[]}]"#.into(), "own name"),
        ] {
            let error = check(&read(&bad)).expect_err(&bad);
            assert!(error.contains(says), "{error}");
        }
        let many: Vec<String> = (0..=ITEMS).map(|n| format!(r#"{{"id":"i{n}","title":"I"}}"#)).collect();
        assert!(check(&read(&one(&many.join(",")))).is_err());
        for form in [r#"{"id":"a","title":"A","does":"quit"}"#, r#"{"title":"A"}"#, r#"{"title":"A","items":[{"title":"B","items":[]}]}"#, "7"] {
            assert!(serde_json::from_str::<Vec<PageMenu>>(&one(form)).is_err(), "{form}");
        }
    }

    #[test]
    fn an_item_of_the_page_cannot_pass_for_one_of_the_app() {
        assert_eq!(chosen("page:own:quit"), Some(Chosen::Page("own:quit".into())));
        assert_eq!(chosen("own:quit"), Some(Chosen::Quit));
        assert_eq!(chosen("own:larger"), Some(Chosen::Zoom(Some(true))));
        for other in ["quit", "own:else", "sign:quit", ""] {
            assert_eq!(chosen(other), None);
        }
    }
}

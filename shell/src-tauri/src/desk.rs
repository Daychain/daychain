//! Does what a page called for. The forms were checked in `calls.rs` before.

use std::path::PathBuf;
use std::sync::atomic::Ordering;
use std::sync::Arc;
use std::thread;
use std::time::{Duration, Instant};

use objc2::MainThreadMarker;
use serde_json::{json, Value};
use tauri::ipc::JavaScriptChannelId;
use tauri::{AppHandle, Manager, WebviewWindow};

use crate::calls::{Answer, Call, Choice, Desk, KeyOrNone, PathKind, SettingsAt, NAMES};
use crate::far_calls::{self, What};
use crate::keys::Key;
use crate::secret::{Ask, Door, Done, Place, To, KEYCHAIN};
use crate::shell::{held, own_lines, Shell};
use crate::tell::Event;
use crate::{agree, bar, clock, health, log, mac, saves, sign, take_off, update, windows};

/// A page that opens the window for a secret or a yes again and again would be a trap.
pub const REST: Duration = Duration::from_secs(1);

pub struct AppDesk(pub AppHandle);

fn processor() -> &'static str {
    if cfg!(target_arch = "aarch64") { "arm64" } else { "x64" }
}

pub fn to_json(what: impl serde::Serialize) -> Result<Value, String> {
    serde_json::to_value(what).map_err(|e| e.to_string())
}

/// What a sheet needs: the thread, and the window it hangs on.
pub type Over = (MainThreadMarker, objc2::rc::Retained<objc2_app_kit::NSWindow>);

pub fn over(window: &WebviewWindow) -> Result<Over, String> {
    let found = MainThreadMarker::new().and_then(|mtm| windows::native(mtm, window).map(|over| (mtm, over)));
    found.ok_or_else(|| "The window is gone.".into())
}

/// The system calls back once, and says so only by the form `Fn`.
fn once<T>(answer: Answer, read: impl Fn(T) -> Result<Value, String>) -> impl Fn(T) {
    let answer = std::sync::Mutex::new(Some(answer));
    move |what| {
        if let Some(answer) = held(&answer).take() {
            answer(read(what));
        }
    }
}

impl Desk for AppDesk {
    fn is_open(&self) -> bool {
        self.0.state::<Shell>().proven.load(Ordering::SeqCst)
    }

    fn does(&self, window: &str, call: Call, answer: Answer) {
        let (app, label) = (self.0.clone(), window.to_string());
        // Calls come in on the main thread on a Mac already. Then this runs at once.
        let _ = self.0.run_on_main_thread(move || match app.get_webview_window(&label) {
            Some(window) => does(&app, &window, call, answer),
            None => answer(Err("The window is gone.".into())),
        });
    }
}

fn does(app: &AppHandle, window: &WebviewWindow, call: Call, answer: Answer) {
    let shell = app.state::<Shell>();
    let label = window.label();
    let elsewhere = |what: What, answer: Answer| far_calls::does(app, window, what, answer);
    let done = match call {
        Call::Info(_) => Ok(info(app, label)),
        Call::Watch(watch) => match watch.to.parse::<JavaScriptChannelId>() {
            Ok(id) => {
                let outlet = id.channel_on::<_, Event>(window.as_ref().clone());
                shell.ears.listen(label, Box::new(move |event| outlet.send(event.clone()).is_ok()));
                Ok(Value::Null)
            }
            Err(why) => Err(why.into()),
        },
        Call::Prove(_) => {
            let app = app.clone();
            thread::spawn(move || answer(Ok(app.state::<Shell>().prove().into())));
            return;
        }
        Call::Status(status) => {
            *held(&shell.status) = status;
            sign::draw(app);
            if held(&shell.caller).named() {
                shell.wake_clock();
            }
            Ok(Value::Null)
        }
        Call::Notice(notice) => {
            let known = held(&shell.status).knows(&notice.factory);
            known.and_then(|()| {
                let given = held(&shell.caller).give(notice, clock::now(windows::in_front(app)));
                shell.write_notices();
                shell.wake_clock();
                to_json(given)
            })
        }
        Call::TakeBack(back) => {
            let gone = held(&shell.caller).take_back(&back.factory, &back.ids);
            shell.write_notices();
            mac::notify::take_back(&gone);
            Ok(Value::Null)
        }
        Call::Rules(rules) => {
            held(&shell.caller).kept.rules = rules;
            shell.write_notices();
            shell.wake_clock();
            // They are one thing for the whole app, and any window may show them.
            shell.ears.tell_others(label, &Event::Choices);
            Ok(Value::Null)
        }
        Call::Permission(permission) => {
            let handle = app.clone();
            let read = once(answer, move |now| {
                clock::may_call(&handle, now);
                to_json(now)
            });
            return if permission.ask { mac::notify::ask(read) } else { mac::notify::permission(read) };
        }
        Call::Menu(menus) => {
            let before = held(&shell.menus).insert(label.into(), menus.menus.clone());
            if before.as_ref() != Some(&menus.menus) {
                bar::draw(app);
            }
            Ok(Value::Null)
        }
        Call::OpenWindow(new) => {
            let (app, from) = (app.clone(), label.to_string());
            thread::spawn(move || answer(windows::open_more(&app, &from, &new.address).map(|()| Value::Null)));
            return;
        }
        Call::CloseWindow(_) => window.close().map(|()| Value::Null).map_err(|e| e.to_string()),
        Call::BarTwice(_) => over(window).map(|(mtm, window)| {
            mac::title_bar::twice(mtm, &window, mac::title_bar::Twice::chosen());
            Value::Null
        }),
        Call::ChoosePath(choose) => match over(window) {
            Ok((mtm, over)) => {
                let read = once(answer, |path: Option<PathBuf>| Ok(path.map_or(Value::Null, |path| json!({ "path": path.to_string_lossy() }))));
                return mac::dialogs::choose(mtm, &over, choose.what == PathKind::Folder, read);
            }
            Err(why) => Err(why),
        },
        Call::Save(save) => match over(window) {
            Ok((mtm, over)) => {
                let (app, label) = (app.clone(), label.to_string());
                let read = once(answer, move |path: Option<PathBuf>| {
                    let Some(path) = path else { return Ok(Value::Null) };
                    let file = app.state::<Shell>().saves.begin(&label, &path)?;
                    Ok(json!({ "file": file, "name": path.file_name().unwrap_or_default().to_string_lossy() }))
                });
                return mac::dialogs::save(mtm, &over, &saves::suggested(&save.name), read);
            }
            Err(why) => Err(why),
        },
        Call::Write(write) => return beside(app, answer, move |shell, label| {
            let piece = saves::unpack(&write.base64).ok_or("This piece is not base64, or is longer than 1 MB.")?;
            shell.saves.write(label, write.file, &piece)
        }, label),
        Call::Done(done) => return beside(app, answer, move |shell, label| shell.saves.finish(label, done.file, done.keep), label),
        Call::Find(find) => {
            let answer = std::sync::Mutex::new(Some(answer));
            let looked = window.with_webview(move |view| {
                let Some(mtm) = MainThreadMarker::new() else { return };
                let read = move |found: bool| {
                    if let Some(answer) = held(&answer).take() {
                        answer(Ok(json!({ "found": found })));
                    }
                };
                // SAFETY: Tauri gives the view of a window that is open, on the main thread.
                unsafe { mac::page::find(mtm, view.inner(), &find.text, find.back, read) };
            });
            if let Err(e) = looked {
                shell.say(&format!("looking in the page did not work: {e}"));
            }
            return;
        }
        Call::Zoom(zoom) => {
            windows::set_zoom(app, window, zoom.to);
            Ok(Value::Null)
        }
        Call::TextSize(size) => {
            mac::sizes::set(size.times);
            Ok(Value::Null)
        }
        Call::Secret(ask) => return secret(app, window, ask, answer),
        Call::Yes(ask) => return agree::ask(app, window, ask, answer),
        Call::YesKey(whose) => return agree::key(app, window, whose, answer),
        Call::Choice(choice) => choose(app, label, choice),
        Call::Settings(settings) => {
            open_settings(app, settings.at);
            Ok(Value::Null)
        }
        Call::Update(_) => {
            let version = app.package_info().version.to_string();
            thread::spawn(move || answer(update::check(update::SOURCE, &version, &update::Curl, mac::signature::is_signed).and_then(to_json)));
            return;
        }
        Call::Facts(_) => {
            let person = std::env::var("HOME").ok();
            let lines = shell.log_file().map(|file| own_lines(&log::own(&file), person.as_deref(), 200)).unwrap_or_default();
            Ok(json!({ "version": app.package_info().version.to_string(), "system": format!("macOS {}", mac::version()), "processor": processor(), "lines": lines }))
        }
        Call::TakeOff(_) => return take_off::ask(app, window, answer),
        Call::Connections(watch) => return elsewhere(What::Watch(watch.to), answer),
        Call::AddStart(add) => return elsewhere(What::Add(add), answer),
        Call::AddReply(reply) => return elsewhere(What::Reply(reply), answer),
        Call::AddCancel(attempt) => return elsewhere(What::Cancel(attempt), answer),
        Call::ConnectionChange(change) => return elsewhere(What::Change(change), answer),
        Call::ConnectionTry(one) => return elsewhere(What::Try(one), answer),
        Call::ConnectionRemove(one) => return elsewhere(What::Remove(one), answer),
        Call::FactoryAsk(asked) => return elsewhere(What::Ask(asked), answer),
        Call::FactoryStop(watch) => return elsewhere(What::Stop(watch.to), answer),
    };
    answer(done);
}

/// Work with files, which can take a while on a slow disk, on a thread of its own.
fn beside(app: &AppHandle, answer: Answer, work: impl FnOnce(&Shell, &str) -> Result<(), String> + Send + 'static, label: &str) {
    let (app, label) = (app.clone(), label.to_string());
    thread::spawn(move || answer(work(&app.state::<Shell>(), &label).map(|()| Value::Null)));
}

fn choices(app: &AppHandle) -> Value {
    let choices = held(&app.state::<Shell>().choices).clone();
    json!({ "login": mac::login::is(), "menu_bar": choices.menu_bar, "key": choices.key })
}

fn info(app: &AppHandle, label: &str) -> Value {
    let shell = app.state::<Shell>();
    let zoom = held(&shell.book).open.get(label).map_or(1.0, |window| window.zoom);
    let full = app.get_webview_window(label).is_some_and(|window| window.is_fullscreen().unwrap_or(false));
    let rules = held(&shell.caller).kept.rules.clone();
    json!({
        "version": app.package_info().version.to_string(),
        "system": format!("macOS {}", mac::version()),
        "processor": processor(),
        "window": { "main": label == "main", "zoom": zoom, "full": full },
        "choices": choices(app),
        "notices": rules,
        "updates": update::SOURCE.is_some(),
        "calls": NAMES,
    })
}

fn choose(app: &AppHandle, label: &str, choice: Choice) -> Result<Value, String> {
    let shell = app.state::<Shell>();
    match choice {
        Choice::Login(on) => {
            mac::login::set(on)?;
        }
        Choice::MenuBar(on) => {
            held(&shell.choices).menu_bar = on;
            sign::draw(app);
        }
        Choice::Key(KeyOrNone(key)) => {
            let mtm = MainThreadMarker::new().ok_or("This is not the main thread.")?;
            mac::everywhere::hold(mtm, key.as_deref().map(Key::for_everywhere).transpose()?)?;
            held(&shell.choices).key = key;
        }
    }
    shell.write_choices();
    shell.ears.tell_others(label, &Event::Choices);
    Ok(choices(app))
}

fn open_settings(app: &AppHandle, at: SettingsAt) {
    match at {
        SettingsAt::Login => mac::login::open_settings(),
        SettingsAt::Notices => {
            let old = mac::version().starts_with("12.");
            let page = if old { "com.apple.preference.notifications" } else { "com.apple.Notifications-Settings.extension" };
            let name = mac::own_name().unwrap_or_else(|| app.config().identifier.clone());
            let address = format!("x-apple.systempreferences:{page}?id={name}");
            thread::spawn(move || std::process::Command::new("/usr/bin/open").arg(address).status());
        }
    }
}

/// Asks the person for a secret in a window of the system. The page hears only whether it was saved.
fn secret(app: &AppHandle, window: &WebviewWindow, ask: Ask, answer: Answer) {
    let shell = app.state::<Shell>();
    let here = held(&shell.status).factories.iter().find(|factory| factory.id == ask.factory && factory.here).map(|factory| factory.name.clone());
    let Some(factory) = here else {
        return answer(Err("This window gives a secret only to a factory on this computer.".into()));
    };
    if !window.is_focused().unwrap_or(false) || !windows::in_front(app) {
        return answer(Err("The window for a secret opens only while you look at the page that asks.".into()));
    }
    let rests = held(&shell.panel_closed).is_some_and(|closed| closed.elapsed() < REST);
    if rests || mac::a_panel_is_open() {
        return answer(Err("The window for a secret is open, or was closed just now.".into()));
    }
    let Ok(home) = shell.home.clone() else { return answer(Err("The state folder is not known.".into())) };
    let (app, window) = (app.clone(), window.clone());
    thread::spawn(move || {
        // Whoever would get the value shows first who it is. This can take a moment.
        let keep: mac::secret_window::Keep = match ask.to {
            To::Service => match Door::find(&home) {
                Ok(door) => Arc::new(move |ask, value| {
                    let key = health::nonce().ok_or("The system gives no random numbers.")?;
                    door.hand(ask, value, &key).map(|()| None)
                }),
                Err(why) => return answer(Err(why)),
            },
            To::Keychain => Arc::new(|ask, value| {
                mac::keychain::put(KEYCHAIN, &ask.account(), value.bytes())?;
                Ok(Some(Place { within: "keychain", service: KEYCHAIN.into(), account: ask.account() }))
            }),
        };
        let (handle, app_over) = (app.clone(), app.clone());
        let _ = app.run_on_main_thread(move || {
            let (mtm, over) = match over(&window) {
                Ok(over) => over,
                Err(why) => return answer(Err(why)),
            };
            if mac::a_panel_is_open() {
                return answer(Err("A window of the app is open already.".into()));
            }
            let later = handle.clone();
            let later: mac::secret_window::Later = Arc::new(move |what| {
                let _ = later.run_on_main_thread(what);
            });
            let name = ask.name.clone();
            let done = Box::new(move |done: Done| {
                let shell = handle.state::<Shell>();
                *held(&shell.panel_closed) = Some(Instant::now());
                held(&shell.panel_over).take();
                let what = if done == Done::Closed { "was not given" } else { "was saved" };
                shell.say(&format!("the secret {name} {what}"));
                answer(to_json(done));
            });
            *held(&app_over.state::<Shell>().panel_over) = Some(window.label().into());
            mac::secret_window::open(mtm, Some(over), ask, &factory, keep, later, done);
            mac::secret_window::front();
        });
    });
}

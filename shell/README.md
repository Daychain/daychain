# Daychain desktop shell

A small macOS app (Tauri 2) that shows the Daychain web app in its own windows and does what only a program on the Mac can do: call you, stand in the menu bar, take a secret without any page seeing it. It holds no product logic. Everything about a factory comes from the local service, `daychaind`, and everything here can be done without the app too.

## Starting

1. Reads the port from `config.json` in the state folder (`DAYCHAIN_HOME`, default `~/.local/state/daychain/control`). Without a file the port is 4180.
2. Asks `http://127.0.0.1:<port>/api/health?nonce=<random>` and checks the `proof` in the answer. The proof is HMAC-SHA-256 of the nonce with the key in `service.key` in the state folder. The service writes that key new at every start, readable by this user only.
   - The Daychain service of this state folder answers: the app uses it and never stops it.
   - Nothing listens: the app starts the service it carries, `daychaind serve --port <port> --app <bundled pages>`, and waits for as long as that program lives.
   - Something answers without the right proof: the app says so, starts nothing and sends nothing.
3. Reads the owner token from `desktop.token` in the state folder, opens the short list of calls for the pages of this one address, and opens the windows at `http://127.0.0.1:<port>/#<place>&token=<token>&shell=1`.

**What is said meanwhile.** Whatever takes longer than 1.2 seconds is said on a small window (`ui/start.html`), with what the app waits for: the first start makes the record, or macOS holds back a file, or the disk is not connected. When it cannot start, the same window says why in plain words, what to do in steps, and has a button for it: the privacy settings, what fills the disk, another port, the log. What a program printed stands below, for whoever helps. The words are in `src/trouble.rs`, for every reason that is known. A missing disk needs no press: the app goes on as soon as it is there.

Before every later load of the service's address, after the Mac wakes, and after every break in the connection, the service has to prove itself again: another program may have taken the port. Until it has, the app takes back every call of the pages but the one that asks for the proof.

When a service that this app started ends by itself, the app sees it within a second and starts it again: at once, then after 2, 5, 15 and 30 seconds. When it ran well for ten minutes the count begins anew. When starting does not help, the small window says so. A service that somebody else started is not started again by the app.

A service can also live and say nothing. Once a minute it is asked for its proof. After four silent answers in a row (about 35 seconds after it fell silent, at most a minute and a half) the small window says so and what could hold it, and after three minutes it is ended and started again. When it answers again before that, the window goes by itself.

When less than 500 MB are left on the disk of the factory, or less than a twentieth of a small one, the small window says it once, while everything still works.

Quitting stops the service only when this app started it. When agents work in it, the app asks first, also for Quit in the Dock. Signing out, restarting and shutting down are never held up. Stopping the service also holds when the app is stopped with a signal (terminate, interrupt, hang-up). A forced kill cannot be caught, and the service then keeps running. The app writes down which process it started and when that one began (`desktop/service.json`), so the next launch knows it as its own again and stops it at quitting.

A new port in `config.json` counts from the next start of the app.

There is one app for one state folder. A second start brings the first one to the front and ends.

## What it does for a page

`ui/calls.ts` has every call with its form, its answer and its rules, and small helpers. This is what stands behind them.

- **Being called.** The page hands over news of four kinds: needs you, finished, stuck, answered you. A message of macOS goes out only while the app is not in front, once for each thing, also after a restart, and at most once in 20 minutes over all factories: what comes meanwhile is one message after them. Two things have a rhythm of their own and do not count for the 20 minutes: what is broken for customers (once a minute), and an answer to what you asked before you left (once in five minutes). In quiet hours nothing goes out; at the end comes one message about all of it. The first two lines are the app's own: your name for the factory, and the reason. What the factory wrote is one line below. A message has no buttons. A click opens the thing, and nothing else. News is written down before it is told, and counts as told only when macOS took it, so a quit, a crash or a full night loses none; what macOS did not take is tried again after 15 minutes. At most 100 news of one factory wait, so a noisy one cannot push out another. News older than 14 days is dropped.
- **Number and sign.** What waits for you, over all factories, is the number on the icon and in the menu bar. The menu there has the state of each factory and Pause or Go on, when the page says that you may. The app does not pause anything itself: the page hears the press and asks the factory. Because Go on is a question that needs a person, it shows the window first.
- **Windows.** Up to twelve. Each comes back at its place, with its size, its text size and what it showed. One whose screen is gone comes to the first screen. Each has a name, and the page keeps the arrangement of tabs under it, so two windows never show each other's (`ui/window.js`). Whoever closes the last window in view, whichever that is, hears once that the factory goes on. The words follow what macOS allows: only an app that may call you says that it will, and one that was never asked has a button for it, *Let It Call Me*. A click on the icon brings the window back. Only the first window works on out of sight, because it tells the number and the news. The others rest. When you closed the first one and others stay, *Window, Show the First Window* brings it back, and at the next start it stays closed as you left it.
- **The bar at the top** is a part of the page. A window can be moved by it wherever nothing can be pressed, also when it stands behind others. A double click does what you chose in *System Settings, Desktop & Dock*: fill, zoom, minimize or nothing. The page marks its bar with `data-tauri-drag-region`; `ui/bar.js` says what counts as pressed.
- **Several factories.** This Mac, a server over SSH, and one by its address (`https://…`, or the link of an invite), each with its own sign-in. The library in `connect/` reaches them; `src/far.rs` puts it behind the calls. The sign-in stays in the app: a page names a factory and gets answers. Nothing of it runs as long as there is only this Mac.
- **`daychain` in the Terminal.** *Daychain, Use daychain in the Terminal…* asks the command what it would change, shows that, and does it after your yes.
- **Menu.** The usual parts of a Mac app are always there. The page adds its own items to them, or menus of its own. It cannot take the place or the key of a usual part. What the web app sends is kept in `ui/menus.json` by a test there, and a test here builds it.
- **Links.** `daychain://open/home`, `daychain://open/<factory>`, `daychain://open/<factory>/<kind>/<id>?in=<project>`. Any program and any web page can open one, so a link can only show something. There is no other word than "open", and nothing in it is passed on as text.
- **A secret** is typed into a window of macOS. It shows the name, what it is for, the factory, and the only addresses it can go to, before anything is typed. The value goes to the service over its private socket (`door.sock` in the state folder), after the service has proven itself, or into the Keychain. The page hears "saved" or "closed". The window goes with the page that asked: when that page loads again, closes or signs out, it closes too, after a value that was being saved is saved.
- **Your yes** is given in a window of the app, and macOS finds out that it is you. How that works, and what it rests on, is in [The yes from the app](#the-yes-from-the-app).
- **Files.** Choosing a file or a folder, and saving, in the windows of macOS. A file is at its place only when all of it is there. Two saves to the same place at the same time: the second is refused.
- **Text.** Finding in the page, and its size, for each window. The page says how large its text is (`text_size`), and the windows for a yes and for a secret follow it.
- **Taking it off** has a part of its own: [Take Daychain off this Mac](#take-daychain-off-this-mac).
- **Choices**, all off at first except the sign in the menu bar: start at sign-in (macOS 13 or later, without a window), one key that shows and hides the app from every program.
- **New versions.** The app and the service have one number, the one in `server/package.json`. The check and the check of the signature are there and switched off: there is no public address and no release key yet (`SOURCE` in `src-tauri/src/update.rs`). Until then the menu has no item for it.

## Safety rules

- A window loads the service's own address (`http://127.0.0.1:<port>`) and nothing else. Other `http` and `https` links open in the system browser, and only while the app is in front, because nobody clicks in an app behind another. Every other address is dropped. New windows are refused.
- A page may make the calls in `src-tauri/src/calls.rs`, in exactly those forms, and move and zoom its window as a title bar does. Before the service has proven itself, and again after each break until it has, a page has only the call that asks for the proof. Every other call, every other address, port and window, and every frame inside a page is refused.
- What opens a line out of this Mac or changes the list of factories works only for a window that is in front and has the focus. Taking a factory off the list is asked in a window of the app.
- A page is never taken for somebody at the computer of the factory. The app marks everything that a page asks of a factory elsewhere (`Daychain-Page: 1`), and no page can leave the mark out. So the private socket at the other end gives a page no more than a browser gets.
- No call decides anything in a factory, gives a page a secret, or opens a file that the person did not choose.
- The window for a secret opens only over the page that is in front, one at a time, and not again within a second. Its value is overwritten in the memory of this program after it was handed over, and never logged. What macOS itself keeps while it draws a password field is out of reach.
- No program can keep a page from drawing something that looks like that window. A real one can be dragged out of the Daychain window, and says so.
- The token is passed only in the address fragment, which is not sent over the network, and is never written to the log.
- `desktop.token` is refused unless it is a plain file, owned by the current user, with no access for group or others. Links are not followed.
- Developer tools are off, in debug builds too.
- A file the app writes beside another has a name nobody can guess, and is never written through a link.
- The log holds only scheme and host of blocked or opened addresses, and the name of a secret, never more of it.

## The yes from the app

Some things only a person decides, and the service wants a proof that a person was there ([docs/api.md](../docs/api.md), section 6). In the app that is one press, and then the question of macOS: a finger, an Apple Watch or the login password. Nobody types a code.

**What happens.** The page calls `yes_ask` with the text that the service made for this one request (`Ask.text`). The app reads the text strictly: a field that it does not know, one that is missing or one that stands there twice, and it signs nothing. It shows every word of it in a window of its own: what would be done, the factory, who asked, what it costs, why it is asked every time. Signs that hide or turn text are written out. A long text has to be read to its end. Then macOS asks, and the key of this app signs `daychain yes 2 ` with the SHA-256 of the text. The page gets the signature and hands it to `asks.settle`. A page that shows one thing and sends another gets a signature that does not count, because the service compares it with its own text.

**When it is one window and when two.** An ordinary answer that you just gave in this app asks macOS at once: the window of the app stands behind the question of macOS. What always asks, and what came from a browser, a terminal or another program, needs a press on "Yes" in the window first, and shows the code that has to stand at the other place too. For what cannot be taken back, Return presses nothing. Escape is always the no.

**Ten minutes.** After a yes your ordinary answers in this app count for ten minutes without asking. The service counts them, not the app, and the window says so before every yes. They hold for windows of the app and of a browser, and never for a terminal. What cannot be taken back, leaves the factory or gives rights asks every time: `always()` in `api/src/rights.ts`, listed in docs/api.md.

**What a page cannot do.** It cannot press in the window or read it. The window opens only while the app is in front and the page that asks has the focus, one at a time, and not again within a second. macOS lets no app bring itself to the front, so a page cannot do that either.

**The key.** One for each factory and person, made in the Secure Enclave of this Mac (P-256). The enclave signs only after macOS has seen the person: that is a rule of the key itself (`.userPresence`), and not a question that this program asks and could skip. What lies in `desktop/yes/` in the state folder is a block that only this enclave can use. On another Mac it is worthless.

**The first time.** The app makes itself known without a word when it opens the factory on this computer: over the private socket, after the service has proven itself, with the first sign-in of the app (`desktop.token`), and only while the person has no other way to say yes. At a factory elsewhere it does so right after connecting: over SSH at any time, by an address while the sign-in is less than ten minutes old. A page only says at which of the app's factories (`yes_key` with `here` or a connection). For whom the key is, the app asks that factory itself, so no page can have keys made for factories that do not exist. Whoever is first there is trusted, so it happens as early as it can.

**A second Mac, a browser.** Every further way needs a yes with one that is there already. The new Mac shows a code, the old one shows the same code in its window, and you say yes there. A passkey for a browser is let in in the same way. When the old Mac is sold or set up anew, *That Mac is gone…* stands beside it and leads to the next paragraph.

**A lost key.** When all ways are lost, *Settings, Protection, How you say yes* lets this app take their place (`yes_key` with `lost`). The app asks you that in a window of its own, and the factory takes it only over its private socket: from its own computer, or over SSH. It counts after a day. Until then every device of yours shows a warning with "It was not me", and any yes with an old way takes the new one away again.

Wrong tries lock only the word, because only a word can be guessed, and only for the sign-in that guessed. So nobody can lock you out of your own app by guessing.

### What holds without a paid Apple signature, and what gets better with one

The app is signed ad hoc: macOS knows it by the hash of this one build, and by no name that lasts. Each line below was tried on this Mac (Apple silicon, macOS 27.3) on 27 December 2026 with small programs that were signed in the same way, and read up in Apple's documentation ([TN3137](https://developer.apple.com/documentation/technotes/tn3137-on-mac-keychains), [Protecting keys with the Secure Enclave](https://developer.apple.com/documentation/security/protecting-keys-with-the-secure-enclave), [Storing CryptoKit keys in the keychain](https://developer.apple.com/documentation/cryptokit/storing-cryptokit-keys-in-the-keychain)).

| Way | Today, ad hoc | With a Developer ID |
|---|---|---|
| Item in the login keychain | Works. But the item belongs to one build: after the next one macOS refuses it (-25293), or asks for the password of the keychain. It asks for no finger. Apple calls this keychain "on the road to deprecation" | The item stays with the name of the team over new builds. Still no finger |
| Item in the data protection keychain, which can ask for a finger | Refused (-34018): it needs an access group, and only a provisioning profile gives one | Works |
| Key that stays in the enclave for good (`kSecAttrIsPermanent`), `LARightStore` | Refused (-34018), for the same reason | Works |
| **Key of the enclave whose encrypted block the app keeps itself (CryptoKit)** | **Works without any permission, asks for the person at each signature, and goes on after a new build. This is what the app does** | Works. The block belongs in the data protection keychain then, where other programs cannot read it |

What this means today:

- Another program of the same user can copy the block from `desktop/yes/` and hand it to the enclave. It gets no signature from that: macOS asks the person, and names the program that asks. Do not agree to a question of macOS that you did not begin in Daychain.
- The first way is taken on trust. A program of the same user that is faster than the app at the very first start could make itself known in its place. The list in *Settings, Protection, How you say yes* shows every way.
- macOS gives a Mac app no paper that says "this key lies in an enclave". So the service knows that a key signed, and not where it lies.

With a Developer ID and a profile: put the block into the data protection keychain under an access group of its own (`Keys` in `src-tauri/src/proof.rs` is the one place), take over the blocks that are in the folder at the first start, and remove the folder. The key itself, the text and the service stay as they are.

A Mac without a Secure Enclave has no such key. The app says so and leads to the page with a passkey. There is no weaker key in its place.

### Trying it

`cargo test --features played-person` and `cargo build --features played-person` make a test build. It plays the answer of macOS: the file that `DAYCHAIN_PLAYED_PERSON` names holds `yes`, `no`, `stranger` (another finger), `looks` (somebody sits there and has not answered), or anything else (nobody is there). Its keys ask nobody, lie in another folder, and its window says that it is a test build. A release build with this feature does not compile, and a test looks into the real program to see that the switch is not in it. `cargo test --lib -- --ignored the_question_of_macos` shows the real question of macOS for two seconds and takes it back. Press nothing.

## Files

| Path | What |
|---|---|
| `ui/calls.ts` | For whoever builds pages: every call and event, with types |
| `ui/calls.json`, `ui/links.json` | One good call of each kind, and links that are good and bad. The tests of both sides read them |
| `ui/menus.json` | The menus the web app sends, written by its test |
| `ui/start.*` | The small window for the time before there are pages, the only page in the app itself |
| `ui/bar.js`, `ui/window.js` | Added to every page: where a window can be moved, and which window it is |
| `ui/door.ts` | `askFar()`: `fetch` for a factory on another computer |
| `src-tauri/src/lib.rs` | Wiring |
| `src/start.rs`, `src/first_window.rs`, `src/trouble.rs` | Getting the service to answer, watching it and bringing it back; the small window; its words |
| `src/calls.rs`, `permissions/pages.toml` | What a page may call. A test holds both and `ui/calls.ts` to one list |
| `src/desk.rs` | Does what was called for |
| `src/tell.rs` | What the app tells a page |
| `src/notices.rs`, `src/clock.rs` | When a person is called, and what is due later |
| `src/status.rs`, `src/sign.rs` | The words of the number and the sign, and what a click there does |
| `src/windows.rs`, `src/places.rs`, `src/closing.rs` | Windows, finding their places again, and what closing one means |
| `src/menu.rs`, `src/keys.rs`, `src/bar.rs` | The application menu and its keys |
| `src/items.rs` | Things that can be opened, and links |
| `src/far.rs`, `src/far_calls.rs` | Factories on other computers, over `connect/` |
| `src/terminal.rs`, `src/take_off.rs` | The command in the Terminal; taking the app off this Mac |
| `src/secret.rs` | What can be asked, and handing the value over |
| `src/proof.rs`, `src/agree.rs` | The text for a yes, the keys, making the app known; and opening the window for it |
| `src/mac/person.swift`, `src/mac/person.rs`, `src/mac/yes_window.rs` | The key in the enclave and the question of macOS, and the window for a yes |
| `src/saves.rs` | Files that a page saves |
| `src/update.rs` | Whether there is a newer version, and whether it is ours |
| `src/shell.rs`, `src/keep.rs`, `src/only_one.rs` | What the app knows and keeps, and that there is one of it |
| `src/mac/` | The parts of macOS that Tauri does not reach, one file for each. `full_screen.rs`: a window got a screen of its own. `sizes.rs`: how large the windows of the system are drawn. `trash.rs`: the Trash and the Finder |
| `src/config.rs`, `src/health.rs`, `src/service.rs`, `src/token.rs`, `src/signals.rs` | State folder and port, the proof, attaching and starting, the token file, signals |
| `src/nav.rs`, `src/log.rs`, `src/words.rs` | Which addresses a window may load, the log file, text that is fit to show |
| `tests/native.rs` | The windows for a secret and for a yes, the menus and the sign, on the main thread and never shown |
| `Info.plist` | The scheme of the links |
| `tauri.conf.json`, `tauri.bundle.conf.json` | Windows, identifier, signing, and what the packaged app carries |
| `icons/` | The app icon and the mark for the menu bar, made from `brand/` |

Paths from the eighth row on are in `src-tauri/`.

In `desktop/` in the state folder the app keeps `windows.json`, `choices.json`, `notices.json`, `service.json` and `app.lock`, readable by this user only. They can be deleted while the app is closed. They are read entry by entry, so one odd entry costs only itself. The folder `yes/` beside them holds the keys for your yes: without it this app has to be let in again. The folder `factories/` holds your other factories and the sign-ins there. A file that cannot be read at all is set aside as `<name>.broken` and begun anew.

There are two logs in the state folder. `desktop.log` holds this app's own lines and the output of a service it started. `desktop-own.log` holds only the app's own lines, and *Something went wrong?* in the settings takes its facts from there: a service can write anything into the first one, also something that looks like a line of the app. Above 1 MB a log is moved to `<name>.old` at the next launch.

## Take Daychain off this Mac

*Settings, This computer, Take it off…* The page only says what goes and what stays. The app asks, in two windows of its own, and Return says no in both. A no to the first changes nothing. A no to the second leaves the factory where it is.

| | |
|---|---|
| Goes after the first yes | The start at sign-in. The command in the Terminal, when it leads to this app. What macOS keeps for the pages under the name of this app: `~/Library/WebKit`, `Caches` and `HTTPStorages`, and the places of its windows |
| Goes after the second yes | The state folder: the record, the messages, the keys, the way this Mac signs in to other factories, and the products that were made in it. The question names the folder and these products |
| Your last step | The Finder shows the app, and you put it into the Trash. An app cannot do that to itself |
| Stays | Products in folders of your own. The copies for safety, in `<state folder>.keep`. What you put into the Keychain through a window of the app (*Daychain* in Keychain Access). An empty settings file of macOS in `~/Library/Preferences` |
| Stays elsewhere | Factories on other computers, with the sign-in and the way to say yes of this Mac. Take a factory off the list first, and this Mac is signed out there. Its way to say yes goes in *Settings, Protection, How you say yes* there, with a way that stays |

Files go to the Trash and are not erased, so all of it can be put back until you empty it. A state folder that is not only a factory, for example one that holds your own folder, is never moved. Neither is one whose service the app did not start, because that service goes on.

## Build the app

From the repository root:

```sh
tools/build-desktop.sh
```

It builds the web app, compiles the service and the command into one program, builds the shell and prints the path of the result. In the app that program is `Contents/MacOS/daychaind`; `Contents/Resources/bin/daychain` is a link to it, and under that name it is the command ([cli/README.md](../cli/README.md)). `Contents/Resources/bin/daychain path:add` makes it known in the terminals:

```
shell/src-tauri/target/release/bundle/macos/Daychain.app
```

Needs Bun, Node with npm, Rust, and Apple's command line tools: one small file is Swift, because the enclave is reached that way only. Nothing is installed outside the repository. The app is signed ad hoc, for this Mac only.

## Work on the shell

```sh
cd shell/src-tauri
cargo test
cargo build
cd ../ui && bun test
```

`DAYCHAIN_PICTURES=<folder> cargo test --test native` draws the windows for a secret and for a yes into that folder. `cargo test -- --ignored keychain` writes a made-up item into your Keychain and removes it again.

A debug build does not carry the service. Either run the service yourself and let the app attach:

```sh
tools/daychaind serve &
shell/src-tauri/target/debug/daychain-shell
```

or put a `daychaind` program and an `app/` folder with the built pages next to the debug binary in `target/debug/`. Started like this it is no app for macOS: it has no messages and no start at sign-in.

A new call is one line in `src/calls.rs` with its form, its name in `permissions/pages.toml`, its types in `ui/calls.ts` and an example in `ui/calls.json`. The tests then try it from everywhere it must not work.

## What it costs

Measured on 27 December 2026 on a Mac mini (Apple silicon, 16 GB, busy with other work), packed app, one small project:

| | |
|---|---|
| From opening it to its window | about 0.5 seconds; 1.1 the first time after an update |
| Memory at rest, one window | 159 MB in all: this program 32, the service 53, the rest is WebKit |
| Memory at rest, four windows | 322 MB: about 50 MB for each page more |
| In the background, no window open | 155 MB, and about 13 seconds of processor time in an hour (0.35 % of one core), counted over 12 minutes: the service 8, the page 3.5 |
| On the disk | 129 MB, 116 of them the service |

## Known limits

- macOS only.
- The proof keeps the token from a program that only takes the port. It does not help against a program that runs as the same user: that one can read `service.key` and `desktop.token` itself.
- A service that runs with another state folder than the app's is not used, because it cannot give the proof.
- An app started from Finder gets a short `PATH`. A service started by the app inherits it, so command-line tools it calls must be found there.
- With a yes: Touch ID, an Apple Watch and a Mac with an Intel chip and a T2 were not tried. This Mac has none of them, so macOS asks for the login password here.
- "All of these are lost" works for the factory on this computer and for one over SSH. One that is reached by its address does not take it.
- The place of the private socket may be 103 bytes long. With a longer path of the state folder there is none: the app writes that into its log, and can neither say yes nor take a secret for that factory.
- The pages for keys (`app/src/connect/keys.ts`) open the window for a secret. The whole way from there into the vault of the service was not tried in the packed app.
- A secret can be given only to a factory on this computer.
- A Mac that really sleeps was not tried. Waking is tested with the event that macOS sends.
- A factory by address needs a certificate that macOS trusts for that name. A proxy that this Mac has to use for the web is not used.
- Before macOS 14 the page of a hidden window runs more slowly, so a message can come later.
- A new version is only found, not installed. That needs an Apple certificate, a release key and an address.

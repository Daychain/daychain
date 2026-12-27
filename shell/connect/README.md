# daychain-connect

The part of the desktop app that reaches factories: on this computer, over SSH, and by an address on the web. A Rust library without Tauri. `shell/src-tauri` puts it behind its named commands, one function for each. What goes in and out has exactly the shapes of `contract/client-contract.ts`.

```rust
let mut settings = Settings::new(app_folder, factory_home, version, "MacBook of Anna");
settings.local = Arc::new(MyService);              // starts the service on this computer when asked
let connections = Connections::open(settings)?;    // Arc; call it inside the Tokio runtime
```

| Command | Function of `Connections` |
|---|---|
| `app_info` | `app_info()` |
| `connections_watch` | `watch(outlet)` |
| `connection_change`, `_try`, `_remove` | `change(id, name, off)`, `try_now(id)`, `remove(id)` |
| `add_start`, `add_reply`, `add_cancel` | the same names |
| `request` | `request(asked)` |
| `factory_ask`, for a page of the app | `carry(call)` |
| what the app itself asks, and no page | `own(call)` |
| `stream_open`, `stream_close` | `stream_open(id, scope, outlet)`, `stream_close(number)` |
| `project_send`, sending only | `send_file(id, upload, file, progress)` |
| `result_fetch`, getting only | `fetch_result(id, workstream, new_file, progress)` |

`Err` is always a sentence. From `request` and `add_reply` it means a mistake in the screens. A factory that fails is never an `Err`: it is a state, a step or `{ got: "nothing" }`.

## What the shell has to do

- **Outlets.** An `Outlet` takes a text and returns `false` once the page is gone. Pass the text on unchanged; the page parses it. Never put it into a script.
- **Page loads again:** call `page_loads()`. **Quitting:** call `close()`, which ends every `ssh` and lets go of `app_folder`. One app at a time uses that folder: `Connections::open` gives a second one a sentence to show.
- **The service on this computer:** implement `LocalFactory::start(home, need)`. It is asked once when the connection is lost. It is asked again after "Try now", or when a new connection has held for 30 seconds, so a service that keeps ending is not started without end. Return `false` when a person has stopped the service. `Need::SignInRefused` and `Need::TooOld` mean start it anew.
- **Sleep and network changes** are noticed here. If the shell hears of them sooner, it may call `woke()`.
- Choosing folders, git, opening links and the question at quitting are the shell's. Check `ResultHead::branch` before it goes to git: it is the factory's word.

## Good to know

- Act on `{ reload: true }`, not on the events `hello` and `bye`, which are passed on as they came.
- A `summary` stream opens nothing at the factory: each connection follows the light stream anyway.
- The app's folder holds `connections.json` (no secrets), a second copy of it in `connections.last.json`, `servers` (known server keys) and, without an Apple certificate, `sign-ins.json`. `in-use` only keeps a second app out. `app_info().sign_ins` says whether the keychain or the file is used.
- A damaged file does not keep the app shut. A list is set aside as `connections.damaged-<time>.json` and the second copy is used; `app_info().list` says so. Damaged sign-ins count as none, so each factory asks for a new code. Only a list from a newer app is an error.
- On a full disk everything that is connected goes on. Adding stops at "not-saved" before the code is sent, and `remove` answers `erased_here: false`.
- When a connection is tried again by itself is one table: `Reason::again` in `src/reason.rs`. A refused login is never repeated by itself, because servers block who does that.
- A server that needs longer than 10 seconds gets twice the time at each next try, up to 60.
- `ssh` takes the first value that it is given for an option. `ssh_words` in `src/ssh.rs` is the contract's list. `first_words` puts a longer time to connect before it, for a line that has shown that it needs one.
- The checks before a sign-in leaves are types in `src/line.rs`: `Reached`, `Proven`, `Line`. Each can only be made from the one before.
- **By address** (`src/tls.rs`): `https://studio.example.com`, or a link that somebody was sent. The service holds no certificate of its own; a proxy in front of it or a private network does. So the road is right when macOS trusts the certificate for that name, and there is no button to go past a bad one. A link brings the factory's key, so nobody else who answers there gets its secret. An address alone takes the key from the road, as over SSH, and asks for a code. A link that makes an owner waits for the yes of a present one, and the same link lets in after that.
- Each call by address opens a connection of its own. The second one is quicker, because TLS remembers the first. A proxy that this computer has to use for the web is not used, and a certificate that only the factory itself vouches for does not count yet.
- Pages of the app call a far factory through `src/carry.rs`: only addresses of the service, only the headers in its list, never the sign-in, which stays here. The calls that give a sign-in or prove a factory (`/api/identity`, `/api/join`, `/api/join/look`, `/api/pair/claim`, `/api/v1/join`) are refused. Every such call carries `Daychain-Page: 1`, which no page can leave out or say itself, so the factory takes it for a page and not for somebody at its own computer. `own` sends without the mark.

## Tests

`cargo test` needs nothing else, takes about 15 seconds after building, and contacts no other computer. Most of it uses a made-up `ssh`. `real_ssh` uses this computer's own `ssh` and `sshd`, with made-up keys and settings. After a change in `examples/`, run all of it: `cargo test --test all` does not build the made-up `ssh` again.

The rest needs Bun and a folder that holds `linux/`, `server/` and what they use, side by side. Take a copy when somebody else is working in them. When a folder that they use is missing in it, every `joined::` test fails at `install`:

```sh
DAYCHAIN_LINUX=/path/to/linux cargo test -- --ignored real_
DAYCHAIN_LINUX=/path/to/linux cargo test -- --ignored --nocapture --test-threads=2 joined::
```

- `real_`: the server's real bridge, with a made-up `ssh`.
- `joined::`: both sides together, in about half a minute. This computer's own `ssh` logs in to a copy of its own `sshd`, run by you on 127.0.0.1 with made-up keys. It is not Remote Login: a login there can start only the bridge of the test, and nothing in `~/.ssh` is read. Behind it are factories that `server:install` made, with the project's service in them. One answer is made up: the service's example never finishes work, so the file that was sent last comes back as its result.

`DAYCHAIN_SERVER=/path/to/server cargo test -- --ignored a_real_service_behind` puts a proxy with a certificate of its own in front of the project's service, and goes in with a link that the service made.

`cargo test -- --ignored keychain` makes and removes one item in the login keychain.

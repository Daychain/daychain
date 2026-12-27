# One client, many factories

The desktop app is a client. Factories run where it suits them: on this computer or on a Linux server. You add a factory once and switch between them, the way a database client handles databases.

Status, 27 December 2026: this is the design. Most of the first version is built: several factories in one app, on this Mac, over SSH and by their address, each with its own sign-in ([shell/README.md](../shell/README.md)). Your yes, messages of macOS, several windows and taking the app off again are built too. Section 12 says what is proven. Parts are marked **first** (the first version) or **later**. This page wins where an older page says something else.

## 1. Words

- **Factory**: one running Daychain service with its own people, rules, limits and record. It has one set of factory files (`docs/framework.md`, section 2) and holds one or more workstreams, each on its own project. When the factory files are inside a project (`.daychain/`), the factory covers exactly that project. When you make a factory in the app, or an organization has one of its own, the files are in a repository of their own, kept by the service on that machine, and you can add projects. The first version starts with one project and must not make a second one hard to add.
- **Connection**: one line in the app: how to reach a factory, and this device's sign-in there.
- **Client**: the app. It holds no work. Closing it stops nothing on a server. A factory on this Mac works while the Mac is awake; when agents are busy and you quit, the app asks, each time: keep working, or stop.

## 2. The app brings its own screens

**A factory sends data. The app never loads a page from it.** All connecting happens in the app's native layer (Rust), not in the screens and not in a separate helper service.

```
Desktop app                                    Factory (Mac or Linux)
┌──────────────────────────────┐               ┌───────────────────────────┐
│ screens: bundled, no secrets │               │ daychaind                 │
│      │ a short list of calls │               │  door: a private socket   │
│ native layer: sign-ins,      │── this Mac ──▶│  people, record, events   │
│  checks, limits, streams     │── ssh ───────▶│  one engine per project   │
│                              │── HTTPS ─────▶│  sealed computers, models │
└──────────────────────────────┘               └───────────────────────────┘
```

- The screens ask: "for connection X, do this call". Only calls on one fixed list go out. Calls that answer with a sign-in are made by the native layer itself, so the screens never see one. The native layer marks what a screen asks, so a factory gives it no more than a page in a browser, also over the private socket.
- What adds, changes or removes a factory works only in a window that is in front.
- Whatever a factory sends is checked to be plain data, within limits for size, speed and time, and handed to the screens as text. A factory that goes over a limit is disconnected, and only that one.
- No frames, no outside pages, no redirects, no scripts or pictures from a factory. Of a factory's look (`x-daychain.brand`) the first version shows the name, and the app makes the mark. Accent colour and logo come **later**, as checked values and a redrawn picture.

**Who is trusted with what**

| Who | What a break-in there costs |
|---|---|
| The network | nothing: it can only cut the line |
| The factory's server, its administrator, the factory's own user | everything of that factory, and nothing of another. It can also lie in all it shows |
| A program that runs as you on your Mac | your Mac's own factory, and what you can do at the others |

So a hacked factory cannot run code in the app or use another factory's sign-in. It *can* write "paste your new key here" in a question. Therefore the app always shows its own mark and your own name for the connection. In the app's own dialogs, a name, role or inviter from a factory is quoted as "says the factory". A command to type always comes from the app, never from a factory. Answers that look like a key are stopped with a warning, and secrets are never typed into a page of the app (section 9). What you get back as a result is code from that server: running it on your Mac is trusting that server.

**Where sign-ins are kept.** In the system's keychain when the app is signed with an Apple certificate. Without one, every update would lock the app out of its own items, so those builds use a file only you can read. Settings says which it is.

## 3. Ways to connect

| Way | For | What you type | State |
|---|---|---|---|
| This Mac | the factory on this computer (one, in the first version) | nothing: it is found, and started when needed | first |
| SSH | a server on which you have a login | `anna@build-01`, then once the code the server shows | first |
| By address | a factory that has an address on the web | `https://studio.example.com`, and once the code it shows | built |
| Invite link | a teammate, a further device | paste the link | built, at a factory with an address |

There is no plain HTTP and no "connect anyway". A clickable link of our own type is not planned: any program could claim it.

**SSH.** The app starts the system's `ssh` with your keys and settings, and on the server starts `daychain bridge`. That is a small pipe to the factory's private socket. The factory opens no port, not even on the server itself, and nothing listens on your Mac.

- What you type is taken apart first: user, server, port. Anything else is refused, so a name can never become an instruction to `ssh`.
- Host name, user, port, key and jump host from your ssh settings are used. Handing over keys, opening ports, running extra commands and skipping the server check are switched off for this connection, and only the app's own list of server keys counts.
- Two things stay as you set them, because they are the road itself: a jump host is reached with your own settings, and a command of yours that makes the connection (`ProxyCommand`) runs. The app shows that there is one. Neither can pass for the server, whose key is checked at the end.
- Before the first contact the app shows where the name really goes: "build-01 is 203.0.113.7, as root, through gate.example.com".
- An unknown server stops there. The app shows its key. The installation and `server:invite` print the same line beside the code, so you compare two lines you can both see. It is remembered only after you say it is right. A changed key stops with no button to go past it. After a real reinstall of the server you remove the factory in the app and add it again, which begins with comparing the new key.
- Your key has to work without a question, for example from the system's key agent. The app never shows text from `ssh` or the server as a question.

**The sign-in over SSH.** Your login on the server is only the road. It lets you knock; it does not make you an owner. The installation, or `sudo daychain server:invite`, shows a code of twelve letters, `AB3D-K7QM-2XWP`. It works once, for 15 minutes, and ends after five wrong tries. You type it in the app, and this device gets its own sign-in with a name, a role and an end date. No shared owner token lies on a server.

**The order of checks.** Every connection, every time, before anything secret leaves the Mac:

1. The typed address is taken apart, or refused.
2. The road is right: the private folder and the same user (this Mac), the known server key (SSH), a certificate that macOS trusts for that name (HTTPS).
3. The factory proves who it is. It signs a fresh random value with its own key, made at setup. The app compares that key with the one it stored. The first time there is none: on this Mac and over SSH the key is then taken from the road that was just checked. An invite link brings it.
4. Versions are compared (section 8).
5. Only now the code or the sign-in is sent.
6. The factory says who you are and what you may do there.
7. Everything on screen is read again. Only then can a decision be pressed.

A factory *is* its key. Certificates and addresses may change; a different key is a different factory, and nothing is sent to it. The same factory added twice becomes one line.

**The invite link** is an ordinary address: `https://<address>/join#v=1&f=<factory key>&i=<invite>&s=<secret>`. What follows `#` is not sent to any server or link preview. Pasting it contacts nobody; first you see the full address and press Connect. After the identity check the app shows the role and the inviter as "says the factory". A link works once, for 24 hours. A new owner has to be approved by a present one. **Later**: the factory's key in the link allows a server without a domain or bought certificate, because the proof then also covers the certificate that was used. The app checks that part of the proof already, and still wants a certificate that macOS trusts.

## 4. States, in words

| You read | The app | Who acts |
|---|---|---|
| Connected | shows live data | |
| Connecting | checks, then reads everything again; decisions are off | |
| Slow | missed a sign of life; keeps going | |
| This computer is offline / *server* does not answer | tries again: soon, then slower, at once after waking or when the network is back | |
| The server answers, the factory is not running | the same; on this Mac it offers Start | whoever runs the server |
| *Factory* is being updated | waits | |
| Signed out here | stops; asks for a new code; its data is gone from this device. On this Mac the app signs in again by itself | an owner, or whoever runs the server |
| The server did not accept your key / the server on the way did not let you pass / this login may not reach this factory | stops, because repeating can get you blocked | whoever runs the server |
| There is no Daychain on that server | stops | whoever runs the server |
| The server is not known yet | shows its key to compare | you |
| The server's key changed / a different factory answers / it cannot prove who it is | stops, sends nothing | whoever runs the server |
| Needs a newer app / the factory is too old | stops | you / its owner |
| It sent too much | disconnects that one, and leaves it so until you try again | you |
| Disconnected by you | leaves it alone | you |

- A connection counts as lost after 45 seconds without a sign of life. Reading stops after 15 seconds without a new byte, a change after 30, and both after two minutes in all. Sending a project may take longer, but never a minute in silence. Nothing waits for ever.
- "Stops" means that nothing is sent. Except for a refused login, which only a person repeats, the app looks again every five minutes and after waking, because whoever runs the server may have put it right. It sends nothing until every check has passed.
- One factory that is signed out or away changes nothing for the others.
- While away you see its name, its state and since when, and what is still in memory, marked "last seen 18:04". Of what a factory sent, only name, time and state are kept on disk. Your own drafts, open tabs and filters are kept too, until this device is signed out there or you remove the factory.
- **Nothing waits in a queue.** While away, no answer or approval can be given: it might be about something that has changed.

## 5. The app

**First start.** The app begins with a factory on this Mac: *Set it up*, *Look around with an example first*, or *I have a link or a code*. One on a server is added with *Add a factory* and then *On another computer*. After that, a factory without a project shows the next step, never invented work: add a project, answer the four questions of `daychain init` (what it is, which model, how much on its own, the daily limit), say yes to the protected settings, give a goal. No work starts before an owner's yes (`docs/framework.md`, section 5), so these screens are part of the first version. Nobody has to go to the server for them.

**The switcher.** The top of the left column shows the mark and name of the factory you are in. Clicking it lists all of them: name, where it runs, state in words, and a quiet dot when something waits on you. `⌘1` to `⌘9` switch. Below: *Add a factory*. With one factory it is just its name.

**The window** moves by its top bar wherever nothing can be pressed, and a double click there does what macOS is set to do. In full screen the bar leaves no room for the three buttons, because they are not there.

**Closing and quitting.** Closing the last window does not end the app: it says once that the factory goes on. It promises to call you only when macOS lets it, and otherwise has a button to allow that. *Quit* ends the app, and the factory on this Mac when the app started it, and asks first when agents are at work.

**All factories.** The same list with room for actions: rename, disconnect, remove, version, last used. Removing is asked in a window of the app. It signs this device out there, or says that it could not, and deletes nothing at the factory. This Mac's way to say yes there stays in that factory's list until somebody takes it away there with another way. Money is shown per factory, never added up: each has its own day and its own payer.

**Factories stay apart.**

- The app gives every connection its own random number. A factory never chooses it, because two factories may both have a workstream called "demo", and a hacked one could copy a name on purpose.
- Each connection has its own data, live stream, open tabs, drafts, filters and scroll positions. The address in the app starts with the connection. No call goes to "the current factory".
- A decision card belongs to the connection it was drawn for. An answer that comes late lands there or nowhere.
- A proposal or decision always names its factory. Two similar names both show where they run.
- If a factory's key or your person there changes, everything held for it is thrown away.

**Decisions.** An answer says exactly which text you saw. If that changed meanwhile, the factory refuses and shows the new text. Each press has its own number, so a repeat after a broken line is not done twice, and the app says "It was received" or "It was not sent". An answered question shows how far it got: saved, received by the engine, work continued.

**Your yes.** What only a person decides needs a proof that you are there: one press, a window of the app with the whole text, and then macOS asks for your finger, your watch or your password. A new Mac is let in once with a way that you have. When that way is gone, *That Mac is gone…* lets the new one take its place after a day, and until then every device can stop it.

**Pause and Go on** are buttons for an owner beside the factory's state, not only something to ask the Orchestrator: when no model answers, there is nobody to ask. Go on names what it lifts, for example "on hold since the backup was put back".

**The Inbox** holds only decisions for a person: money, law, promises to customers, data policy, lowering a protection, release, direction. Trouble with the engine, the server or a sign-in is not a decision. It is one line at the factory's state, in the app's words, with what the factory does about it or the command that fixes it. Home has them for all factories that you are signed in to, and the app calls you while it runs.

**A project on a server (first).** *Add a project*: send a folder from this Mac, or start empty. Sending copies the committed state of that git repository over a connection of the same kind and says so. When the folder is not a git repository, has nothing committed, or this Mac has no git, the app says which and what to do. *Get the result* puts the finished work into your own folder as a new branch; your own branches stay as they are. **Later**: a GitHub repository with a pull request, and opening the running product through the connection.

**Taking it off.** *Settings, This computer, Take Daychain off this Mac* says what goes, what stays, and offers a copy first. The app then asks twice: whether, and whether the factory on this Mac goes to the Trash as well. Nothing is erased. Factories elsewhere go on. The whole list is in [shell/README.md](../shell/README.md#take-daychain-off-this-mac).

**When you close the laptop** the work goes on. If it needs a decision, it works on around the question; the Orchestrator asks what it can already see before you leave. The first version cannot reach you while the app is closed. **Later** the factory sends one short message itself, by email or Slack. Coming back shows what was finished, decided without you, spent, and what waits.

## 6. A factory on Linux

**What it needs (first).** Debian 13 or Ubuntu 24.04, x64 or arm64, git 2.40 and Docker 26 or newer. Other systems and Podman come later. With ordinary Docker the factory can control the whole server, so use a server that does nothing else; setup says this. Factories of different clients belong on different servers.

**How it runs.** One service per factory, with its own user, data and version. It starts with the machine, starts again after a crash and goes on where it was. A mistake in its settings stops it with a clear message instead of an endless loop. Its memory for sealed computers is a fixed amount chosen at setup, and its daily limit follows the time zone chosen at setup.

| Command | What it does | When it is interrupted |
|---|---|---|
| `server:install` | Looks at the machine and names what is missing, with the command that fixes it. Shows its plan and asks once. Makes the user, folders and service, starts it, checks that it answers, lets your login reach it, shows the code and the server's key to compare. Installs nothing else | run it again: finished steps are skipped |
| `server:status` | State, version, what runs and waits, last backup, free disk, and for each trouble the command that fixes it, also when a mistake in the settings stopped the service. Changes nothing | |
| `server:logs` | The service's log, without secrets or chat text | |
| `server:invite` | A code for a further device of the owner, or for a new owner with `--new <name>`, with the server's key to compare. With several owners it asks which one. The way back when the only owner lost their device. Written to the audit log | the code ends by itself |
| `server:secret <name>` | Asks for a value without showing it, stores it for this service only, and restarts after running steps | the old value stays |
| `server:backup` | Copies a running factory to a new folder and checks the copy | the unfinished copy is removed next time |
| `server:restore <folder>` | Checks the backup, builds the data beside the present data, then switches | before the switch nothing has changed; after it the new data is complete |
| `server:update <file>` | see below | the next command, or the next start of the machine, finishes or undoes it |
| `server:uninstall` | Shows what it takes away and asks once. Removes the service and the program; keeps data, backups and secrets and says where. `--delete-data` deletes those too, after the short name is typed | run it again: finished steps are skipped, also after a setup that broke off |

All need the administrator, take `--factory` when there is more than one, and `--json`. They end with 0 done, 1 nothing changed, 2 wrong use, 3 a yes is missing, 6 undone, 7 run it again, which are the numbers of every command ([cli/README.md](../cli/README.md)).

**An update** checks that the file is signed by Daychain and that there is disk space for the way back. It puts the factory on hold, waits at most an hour for running steps, stops it, copies the databases and starts the new version, still on hold. The new version has to answer as itself, read its record and stay up. Then the hold is lifted. If not, the old program **and** the old databases come back together, because an old program cannot read a newer record. If the steps take too long, nothing changes and work goes on. A pause by a person, or a stop for safety, is never lifted by an update.

**A backup** holds the record, proof, memory, project branches, settings and the factory's key. It does not hold model sign-ins or secrets. It is not encrypted yet and contains conversations: treat it like a password. **After a restore** the factory stays on hold until an owner presses Go on in the app. Open codes are ended and devices signed out since stay out. When this server does not know that, for example on a new machine, everybody is signed out and a new owner code is shown.

**Models.** Any model, as everywhere in Daychain. On a server the simplest is a key of a gateway or provider, stored with `server:secret`. A local model on the server works too. A model program can also be signed in there by the person whose plan it is, under that vendor's terms.

**Low disk.** At 15% free the factory says so and cleans what can be made again. At 5% it finishes its steps and starts none.

## 7. People and devices

- A **person** has one record and one role in a factory: viewer, member or owner. A **device** belongs to a person. Adding your own device and inviting someone are two different things; a teammate is never signed in under your name.
- Viewers read. Members talk to the Orchestrator and answer questions of direction. Money, law, promises, data policy, lowering a protection and release need an owner. So do two kinds that look like direction: a question that no rule could place, because it may be about money or law, and a change to what every agent is told. Adding a project, the yes to protected settings, the daily limit, Pause and Go on are an owner's too. The factory decides this and tells the app, so buttons and rules cannot differ. **Later** an owner can hand one kind of decision to a named person.
- A chat shows whose it is. A proposal shows who asked for it.
- **Signing out a device** ends its open screens and its open codes in the same step. The app asks whether to sign out what that device added as well; for a lost one the answer is yes. It cannot call back what was already on the screen of a lost laptop, and says so. If the device came over SSH, it adds: "This person can still log in to the server. Remove their SSH key there too."
- A sign-in ends after 90 days without use. The administrator of the server can always make a new owner, because they control it anyway.

## 8. Different versions

App and factory each say which protocols they speak, before a sign-in is sent. The app works with the present protocol and the one before it.

| Factory | What you see |
|---|---|
| a little older | It works. What it cannot do is grey, with "Needs Daychain 1.4 on this factory". An owner also sees the update command; others see whom to ask |
| too old | "Runs a Daychain that is too old for this app", and the update command |
| a little newer | It works. An action, question or kind of decision this app does not know is shown as text with "Update the app to decide this", and has no button |
| too new | "Needs a newer Daychain app". The download address comes from the app, never from a factory |

**The factory on this Mac** comes with the app and has its version. It may still run in the old one after the app was updated. Then the app lets it finish its running steps, keeps a copy of its databases, and starts it in the new version. No command is needed.

No safety step is skipped because a factory says it is old. Updating a factory from the app is **later**: a service cannot replace its own program without administrator rights, and should not be able to.

## 9. Secrets

A secret goes into the factory's vault and nobody can read it back. In a terminal: `daychain key:add <name>`, which asks for the value without showing it. In the app it is typed into a window of the Mac itself, never into a web page, a chat or an answer (`shell/src-tauri/src/mac/secret_window.rs`; not tried with a real hand for this page). On a server the administrator can also store one with `server:secret`, which no connector can use yet.

## 10. The earlier team server design

From the earlier team server design **stays**: remember a factory's identity, address and key together. Show who and what before joining. Invites are short and work once. Adding a person is not adding a device. Stop at redirects and changed keys. Chat text never approves. Remove local copies when access ends. Restore with work on hold, and apply later sign-outs. Keep the previous program with its matching data.

**Dropped**: the separate chat server, a signing key per person, a second address per team, shared pages in sync, a required HTTPS address, and runners on other machines as part of the first server.

## 11. Order of work

1. **Make one factory right.** Read everything again after a gap, limits on waiting, no double sending, "changed meanwhile", answers that reach the engine, trouble out of the Inbox, sign-out that ends streams.
2. **Many factories, this Mac and SSH.** Native layer, private socket, factory key, one store per connection, switcher and list, bridge and codes.
3. **The Linux server.** The server commands, setting up a project with the owner's yes, sending it and getting the result. *This completes the first version.*
4. **People.** HTTPS, invite links, roles per kind of decision, one Inbox over all factories, notifications, a message when the app is closed.
5. **Later**: setup and updates of a server from the app, GitHub, seeing the product run, moving a factory (it leaves a "moved" mark, so the old copy refuses to start), scheduled and encrypted backups, Podman, look and logo, a window per factory, a device key that can do nothing but reach the factory, the browser version outside this Mac, Slack, lists managed by an organization, its own identity provider, a relay, Windows and Linux apps.

**The first version is done when** a person runs one install command on a clean Linux server, types `anna@build-01` and the code in the app, sends a project, gives it a goal, closes the laptop, and gets the finished work back as a branch the next morning, next to a second factory on their own Mac. And when two factories with exactly the same ids never mix.

## 12. What is proven, and what is not

Tried on this Mac in throwaway programs: the native layer with streams, restarts and a stand-in for `ssh`; refusal of calls that are not on the list; HTTPS with a pinned key; the bridge's pipe carrying 200 calls at once and a live stream; `ssh` reading our options over a hostile settings file; update, backup and restore killed at many points, with a stand-in for systemd. On Linux arm64 in a container: the compiled service starts, answers, stops and recovers.

The library that reaches factories (`shell/connect`) is built. Its tests let this Mac's own `ssh` log in to a copy of its own `sshd` on 127.0.0.1, with the real bridge and the real service behind it: the first look at a server's key, a key that changed, a refused login, another server in between, a line that is cut or goes dead, and a hard kill of the app. With a made-up `ssh`: a server that is slow, a network that keeps changing, and a second app. A damaged list, damaged sign-ins and a folder that takes nothing more were tried as well.

The packed app was tried on this Mac on 27 December 2026 as a copy with a name, a folder and a port of its own, and without being seen: the first start, the example, a question that a message opens, a yes from the press to the answer, closing and finding the windows again, quitting, a copy for safety, and taking it off with and without the factory. The person was played there, which only a test build can do.

Not proven: a yes with a real finger, watch or password; a message that macOS really shows and somebody presses; Touch ID, and a Mac with an Intel chip. SSH between two computers, another version of `ssh` than 10.6, this Mac really asleep, the full service file on a real server, Docker on Linux, x64, a power cut, a full disk on a server, a night of real work, and a keychain with an Apple certificate. Signed releases do not exist yet, and no program starts an engine on a real project yet; both are needed for the first version.

Not settled, and needed before the part that depends on it is built:

- **How Daychain gets on the server.** One file, but there is no public address for it, nor for updates. Without it the "one install command" does not exist.
- **Someone without an SSH key.** Many servers come with a password. The app refuses that and does not yet say how to make a key.
- **A model key on this Mac.** `daychain key:add` stores one in the vault. A program that Apple's certificate does not sign keeps the vault's key in a private file, not in the keychain.

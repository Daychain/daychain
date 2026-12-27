# Daychain on a Linux server

One factory is one service on the server. The app on your computer reaches it over SSH. Nothing listens on the network, and the server needs no address of its own.

This folder holds the program for the server: its commands, the bridge that carries the app's calls through SSH, and the service files. `src/contract.ts` is the one place that says where everything lies, what goes through the pipe and what each command prints.

## Use it

The server needs Debian 13 or Ubuntu 24.04, systemd 254, git 2.40, Docker 26 that runs, an SSH server, 4 GB of memory and 15 GB of free disk. Use it for nothing else: the factory starts its sealed computers with Docker, and whoever controls Docker controls the whole server.

1. Copy the program for the server's processor to the server.
2. Type `chmod +x daychain-linux-x64`, and then `sudo ./daychain-linux-x64 server:install`. It looks at the server, names what is missing with the command that brings it, shows its plan and asks once.
3. It ends with a code and the server's keys. In the app choose "Add a factory", then "On another computer", compare the key, and type the code.

All commands need the administrator: put `sudo` in front.

| Command | What it does |
|---|---|
| `daychain server:install` | Sets up a factory. Run it again after an interruption, or to change `--name`, `--memory` or `--zone` |
| `daychain server:status` | What runs, what waits, and what to type when something is wrong |
| `daychain server:logs [--lines <n>]` | The newest lines of the service, with secrets taken out |
| `daychain server:invite` | A code for a further device of an owner. `--new <name>` makes one for a new owner |
| `daychain server:secret <name>` | Stores a key or password. It is typed without being shown, or comes from another program through a pipe |
| `daychain server:backup` | A copy, made and checked while the factory works on |
| `daychain server:restore <backup>` | Puts a copy back beside the present data |
| `daychain server:update <file>` | A newer version. When it does not come up, the old one comes back by itself |
| `daychain server:update --back` | Back to the version from before the last update, and its data, for a week |
| `daychain server:uninstall` | Takes a factory off the server. Its data stays, unless `--delete-data` says otherwise and you type its short name |

`--factory <short name>` chooses between several factories. `--yes` asks nothing. `--json` prints one object, in the form that every command has ([cli/README.md](../cli/README.md)), and asks nothing; without `--yes`, `server:install --json` only prints the plan and ends with 3.

A command ends with 0 when it is done, 1 when it is not done and nothing was changed, 2 when it was called wrongly, 3 when it waits for a yes and nothing was changed, 6 when it was undone, and 7 when it stopped halfway: type it again.

Good to know:

- **Taking it off keeps what you made.** `server:uninstall` shows its plan and asks once. It stops the service and deletes it, the program and the sealed computers it left; the data, the backups, the secrets and the key of the vault stay, and it says where. `server:install --factory <short name>` sets the factory up again with them, and `server:uninstall --factory <short name> --delete-data` deletes them, at a terminal only, after you type the short name. Run it again after an interruption, also on a setup that never finished. Once the last factory is gone, so is the `daychain` command: type these with the file you installed from. Docker itself and the images that it fetched stay.
- **A command that dies does no harm.** From the moment an update or a restore begins, the server itself waits for its end, and finishes or undoes it when it ends too early. The same happens when the machine starts again.
- **An older record comes back on hold.** After `server:restore` and `--back` nothing starts until an owner presses Go on in the app, or types `sudo daychain resume --lifts restored` in a terminal of the server after signing in there (`sudo daychain server:invite` gives the code, `sudo daychain sign-in --at <short name>` takes it). Until then `daychain status` and the app say that it waits. Only those get in who could then and still can now: devices, programs and links that were ended since stay ended.
- **A backup is not encrypted** and has the conversations in it. Treat it like a password, and keep a copy on another machine. No model key can be read from it. On another server the recovery word opens the keys of the vault; without one they are stored again. `server:restore` says which it is, and names the keys of `server:secret` that are missing. While the keys of a factory are closed because what opens them is not on this machine, the service says that too.
- **A copy says what it is.** Of which factory it is, which projects are not in it and why, and whether this machine wrote its list of files. A project whose disk is away stops no copy: the copy is made without it and says so. Copies of other factories on the same disk are shown as such, with eight more letters behind their name, because two factories can make one in the same second. Nobody counts them as a copy of this one.
- **The app asks for the same.** Copies, updates, going back and putting back are there as buttons and calls too (`backups.*`, `updates.*`). The service has no right to do them. It writes a request into `/var/lib/daychain/<short>/asks`, and systemd starts `server:asked` as administrator (`unit/daychain-asked@.path`). That knows six words and no others, takes a program only with Daychain's signature, makes at most twelve copies within a day, and keeps at least three good copies of different days and every one of the last three days, whatever the service says. A server from before this gets it with one more `sudo daychain server:install`.
- **Copies go by days.** The newest copy of each day stays for as many days as `copiesKept` says. What always stays: every copy of the last three days, the last one that opened, and for a project that is missing in the newest copy the last one that has it. A copy with a date in the future stays too, because nobody can tell which clock was wrong.
- **A newer version is only what a signed list names.** The list has the day on which it was signed (`made`), and a factory takes none that names an older version than it has seen before. Whoever signs releases signs the list again every few weeks, even when nothing is new, because an old list is no answer to whether there is something new.
- **`server:update` takes no file yet.** `src/program/release-key.ts` has no public key, so there is no release that it can trust.

## Build and test

```sh
BUN_LINUX=<folder with Bun for Linux> linux/build.sh x64   # or arm64, or all. SIGN_WITH=<private key> signs it
cd linux && bun test && bun run typecheck
```

The tests change nothing on this computer. A folder stands in for the server, with stand-ins for `systemctl`, `useradd` and the service. Installing, updating, going back and restoring are killed after every step. The last three also find the disk full at every step. `DAYCHAIN_EVERY=1` tries all pairs of steps and takes long.

Two scripts do the whole flow with a real systemd, in a container without a network that is thrown away. They use images that are already there and take a few minutes:

```sh
BUN_LINUX=... sh linux/test/on-linux/run.sh                          # setup, bridge, secrets, a hostile factory user
BUN_LINUX=... sh linux/test/exchange/on-linux/run.sh                 # update, back, backup, restore; killed, and without power
BUN_LINUX=... SERVICE=real sh linux/test/exchange/on-linux/run.sh    # the same commands with the real service
```

`test/joined/` is the server for the tests of the app's library: the project's own service, in factories that `server:install` made, behind a real SSH login. `shell/connect/README.md` says how to run them. They need a temporary folder with a short path, because a socket's path has at most 100 letters.

A Docker on another machine does as well: `DOCKER_HOST`, and `PROCESSOR`, `GIT` and `NAME` for the second script. It has to know `writable-cgroups`, which Docker 26 does not.

## What the other parts offer to it

This folder knows the other parts only through what stands here. All of it is there today. `SERVICE=real` tries the part of the service. Whoever changes one of these changes this folder too.

### The service

**Start.** systemd runs `daychain serve` as the factory's own user, with `DAYCHAIN_HOME` as the data folder. `server:install` writes these into its `config.json` and leaves all others alone:

```json
{ "name": "Acme shop", "door": "/run/daychain/acme/door.sock", "admin": "/run/daychain/acme/admin.sock",
  "port": null, "localSignIn": false, "zone": "Europe/Amsterdam", "computersMb": 8192 }
```

- It makes `door` with mode 0660 and `admin` with 0600, and replaces what an earlier run left there. systemd makes the folder.
- With a mistake in `config.json` it says what is wrong and ends with 78. systemd then does not start it again.
- A secret stored as `GATEWAY_KEY` is the file `secrets_GATEWAY_KEY` in `$CREDENTIALS_DIRECTORY`.
- SIGTERM means: stop now, in order. It has five minutes.
- Its log never holds a secret, a code or the text of a chat. `server:logs` takes out what looks like one, but that is only a second net.
- It starts this program again with the word `engine` for each project. `src/program.ts` passes it on.

**The administrator's socket.** HTTP on `admin.sock` with `Host: localhost`, JSON both ways, errors as `ErrorBody`. There is no sign-in: only root and the factory's own user can open it. These calls exist nowhere else. The types are `AdminCalls` in `src/contract.ts`.

| Call | What it does |
|---|---|
| `GET /admin/state` → `AdminState` | Answers as soon as the record can be read, also when an engine does not |
| `POST /admin/restart` → `AdminState` | Answers at once. Starts nothing new, waits until no step runs, and ends with 0. systemd starts it again, with settings and secrets read anew. It is not kept: after a crash there is nothing to undo |
| `POST /admin/first-owner` `{ name: string }` → `{ id, name }` | Makes the first owner. If there is one, it makes nobody and gives the one who came first |
| `POST /admin/invites` `{ for: { device: id } \| { person: string, role } }` → `{ code, ends, person }` | A code that works once, for 15 minutes. The audit log says that it was made on the server |

An update and a restore rely on these fields of `AdminState`:

| Field | What it has to mean |
|---|---|
| `version` | The same as `data.version` in what `daychain --version --json` prints |
| `key` | The factory's identity. It comes from the data folder, so a backup has it |
| `run` | New at every start |
| `ready` | The record is open and in this version's form |
| `holds`, `working` | Read at that moment. **`update` in `holds` and `working: 0` in one answer means that nothing can start any more**: the service is stopped right after |
| `owners` | Those who are here, the first one first |

**Its record.** `src/restore/sign-ins.ts` decides who gets in after an older record came back. It uses:

```ts
openStore(path: string): Store                                    // server/src/store.ts
  .transaction<T>(fn: () => T): T    .prunePairings(now: Millis): void    .sql   // and the table share
openBook(store: Store, now: () => Millis): Book                   // server/src/people/book.ts
  .devices()  .getDevice(id)  .signOut(id, added: boolean)  .role(id, project)  .projectRoles(id)
openApiStore(path: string): ApiStore                              // api/src/store.ts: program, sign, proof, hook, allowed
open(bytes: Buffer, key: Uint8Array): SealedContent | null        // vault/src/sealed.ts
```

A new way in needs a line there. `test/exchange/sign-ins.test.ts` fails when another table keeps the digest of a secret.

**The form of databases** changes only at the start, before the first answer with `ready: true`. An older program that finds a newer record stops with a sentence. An update keeps the way back for databases only, so while the hold `update` is on, a new version changes nothing else in the data folder.

### The engine

**Holds** are files, because they have to work while the service is stopped, broken or older, and must not change when databases are put back.

| File in `$DAYCHAIN_HOME/holds/` | Written by | Removed by |
|---|---|---|
| `update` | `server:update` | `server:update`, and what finishes or undoes it |
| `restored` | `server:restore` and `--back`, before the service sees the data | the service, when an owner presses Go on |

- It looks at the folder before its first step and again in the same moment in which it takes work. Any file there is a hold, and so is a folder that cannot be read. No folder means no hold.
- On hold it answers, shows everything and takes messages. Running steps finish. No model is called, nothing is merged or sent out.
- Holds by a person, a limit, credentials, integrity or environment are its own. Nothing here touches them.

**Its record**, read by `src/backup/complete.ts`: `evidence(run, file, sha256)` and `task.commit_id`. Proof is written before the row that names it and never changes. A commit is on a branch before the task names it.

`hideInText(secrets: string[]): (text: string) => string` in `engine/src/computer/secrets.ts` cleans the log.

### The command and the factory

```ts
program(more: () => Promise<Command[]>): Promise<void>  // cli/src/program.ts. program.ts here gives it the entries of src/commands.ts
Command                                                 // cli/src/commands.ts
version: string    boxFiles, starterFiles: Files     // factory/src/box.ts. The version has to be that of server/package.json
compare(a: string, b: string): number                // factory/src/versions.ts
```

`cli/` gives a command `{ terminal, env, args, flags, options }`, as `ServerContext` in `src/contract.ts` says.

### What lies in the data folder

A backup takes **everything** in `$DAYCHAIN_HOME`, so a new file is in it without anybody thinking of it. These are the exceptions:

- Databases are named `*.db`. One under another name stops the backup, because a plain copy of it would be damaged.
- Left out: at the top `desktop.token`, `holds` and `codex`, the folder that Codex has there on a Mac; `vault/vault.key`; beside an `engine.db` the names `context.db`, `git`, `work` and `turns`; and every folder with a file `CACHEDIR.TAG`. Whatever can be made again belongs in such a folder.
- A git repository is kept as a bundle of all branches and tags, plus the files that are changed and not committed. Hooks, ignored files and all but the newest stash are not kept.
- A project that lies in a folder of a person comes along as its commits, branches and factory files, without what is in no commit. Where the folder is still there when the copy is put back, it is left alone. Where it is not, the project goes on in the data folder.
- The vault is taken as it is stored, closed. Its key is in no copy. After `backups.set_word` the key is in there too, closed with a recovery word that only the owner has.
- A link stops the backup, because what it points to would be missing. The sentence names the link at its end. So does finished work that is in none of the repositories there.

A restore keeps what belongs to this computer: how the factory is reached, its memory, the key of its vault and, on a Mac, the sign-in to Codex. Model sign-ins are in the home folder beside the data and secrets in `/etc/daychain`. Neither is in a backup.

### On a computer

There the service does the same with the same code, without systemd and without an administrator ([server/src/update](../server/src/update/index.ts)). What a server has in four places lies in one folder beside the state folder: `<state folder>.keep`, made by the first copy. In it are the copies, the programs that updates brought, the way back, and the data of before. The service hands its own process over to `keep:change`, which exchanges the program or the data, starts the service as its child to see whether it answers, and hands the process back. So whoever started Daychain sees one process with one number all the time. A computer that lost its power in between is put right by the next start, before anything is opened.

### One program

There is no file beside the source any more. `daychain inside` shows what is found, and `test/program.test.ts` fails when somebody adds a place that looks for a file beside its source. `tools/compile.ts`, which the Mac app uses as well, changes a few lines of `playwright-core`, because it reads files beside itself; it stops when they are written in another way.

## What is still open

- **A public key for releases** in `src/program/release-key.ts`, and somebody who keeps the private one.
- **The vault's key and the factory.** `server:install` makes it, encrypts it with a key of this server (`/etc/daychain/<short>/vault.key.cred`) and has systemd hand it to that one factory. While the factory runs, programs of its user can read it. A server set up before has the key beside the vault until `server:install` is run once more.
- **`server:secret` does not ask where a key may go,** so no connector can use a key stored that way. `daychain key:add` does.
- **An address for the outside.** Setup does not ask for one, so programs from elsewhere and links to a goal have no way in. The setting is `address`.
- **An update exchanges only the program.** When a release changes the service files, `sudo daychain server:install` puts them in place.

These need a real server. No test here has shown them:

- the protections in `unit/daychaind@.service`: the containers have no right to set them up, so `test/on-linux/weaker.conf` switches them off
- the real service with a project, a model and Docker: work that runs through an update, a backup and a restore
- setup on a rented Debian 13 and Ubuntu 24.04, and the app coming in through its SSH server
- a power cut on a real disk. The container is killed, but what it wrote is not lost

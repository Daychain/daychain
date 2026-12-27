# The service (daychaind)

This page says what the service in `server/` does today. Where it differs from the code, the code is right: `api/operations` for what can be called, `server/src/protocol.ts` for protocol 1, `shell/connect/contract/client-contract.ts` for protocol 2.

## What it is

One program that runs all the time, on a Mac or on a Linux server. It keeps the projects, starts one engine for each of them, keeps the record that people read, and answers everybody: the app, the command line, programs of other makers, and agents. No window has to be open for work to go on.

```
engine of project A ─┐                         ┌─ /api/v1, /mcp    programs, agents, the command line
engine of project B ─┤  private sockets        ├─ the door         the app (protocol 2)
engine elsewhere    ─┴──────▶  daychaind  ─────┼─ /api, the port   the app in a browser (protocol 1)
                                               └─ the admin socket the commands of a server
```

## Principles

1. **You talk to the team, and Quin leads it.** Somebody writes to a colleague by name or to Quin, and the answer comes in the same place. Quin is the Orchestrator: he answers from the record, does what the person asked for with the person's rights, and puts under his answer as a card what only a person decides. How talking works stands in [messages.md](messages.md).
2. **Agents are members.** Every message has the agent that produced its content as author. A message without real content behind it is never made.
3. **People decide what, agents decide how.** A person is asked about money, law and licences, promises to customers, data, a weaker protection, a release, and direction. Agents settle everything else and tell it afterwards.
4. **A sign-in is not a person.** What only a person decides needs a proof that the person is there, on every way in.
5. **What is shown is true now, or it says since when it is not.** An engine that is away shows nobody at work.
6. **A fault stays where it is.** One project, one file, one answer or one full disk does not stop the others.
7. **Local first.** It listens on 127.0.0.1. Nothing is sent to anybody unless the owner opens it up.
8. **Untrusted content.** What engines, models, tasks and repositories say is data. It is never run, never shown as HTML, and never widens what somebody may do.

## Layout

```
server/                  Bun + TypeScript, no framework
  src/main.ts            the commands: serve, token, pair, status
  src/service.ts         puts all parts together, starts and stops them
  src/parts.ts           what the parts know of each other
  src/config.ts          the state folder and config.json;  settings/  the same, changed while it runs
  src/store.ts           control.db;  projects/db.ts  service.db
  src/projects/          how a project comes in, its questions, the owner's yes, when its engine runs, how it goes
  src/engines/           the processes of the engines, their keys, their images, their sockets
  src/adapters/          engines that somebody else runs, and the example
  src/sync.ts            engine → store → bus;  bus.ts  the live events with a replay buffer
  src/team.ts, narrate.ts, policy.ts    seats, messages of agents, what waits on a person
  src/messages/          rooms, messages, who answers them and how far that is, wishes, promises, names, who may read what
  src/orchestrator/      Quin: his model, what he may look up and do, his cards, and the conversations as older apps show them
  src/people/            people, roles, devices, invites
  src/doors/             protocol 2, the private sockets, answers on their way, the need for a yes (yes.ts)
  src/http/, http.ts     protocol 1, the files of the app, the table of routes
  src/api.ts             what api/ gets from the service
  src/notices/, shares/, search.ts    telling people, showing a goal outside, looking everywhere
  src/trouble.ts, log.ts, steady.ts   what is wrong, the log, work that is done again and again
  src/loop/              what should be better: reports, the one list, its goals and proof, issues on GitHub
```

`api/` holds the catalogue of everything that can be done, and the service mounts it at `/api/v1`, `/mcp`, `/confirm/`, `/oauth/` and `/.well-known/` (`docs/api.md`).

## State

`DAYCHAIN_HOME`, or `~/.local/state/daychain/control`, for this user alone (0700). One service works with one folder. A second one is refused with a sentence.

| What | Where |
|---|---|
| What people see of the work, questions, people, sign-ins, the audit log | `control.db` |
| Messages and rooms, also those of agents and the talks with Quin. Projects, the log, what is wrong, and the list of improvements | `service.db` |
| Requests, programs, long work, events of the catalogue | `api.db` |
| The record of the work itself, per project | `engines/<project>/` |
| Projects made here, and copies that were sent | `projects/`, `copies/`, `trees/`, `factories/`, `sources/` |
| Keys that were given | `vault/` |
| What the factory is known by | `factory.key` |
| An owner's sign-in for the app on this computer, unless `localSignIn` is false | `desktop.token` |
| Holds that count for every engine | `holds/` |

`config.json` is optional and is written by the settings too. Without it there is no project: one is made in the app or with `daychain projects:create`.

| Name | Says | Usually |
|---|---|---|
| `name`, `zone` | what the factory is called, and where its day begins | "Daychain", the computer's zone |
| `port`, `bind`, `hosts`, `address` | where it listens, more names it answers to, its https address from outside | 4180, 127.0.0.1. `null` for no port |
| `door`, `admin` | the two private sockets | `door.sock` in the state folder, no admin socket |
| `localSignIn` | whether `desktop.token` is made | true |
| `computersMb` | memory for all sealed computers together | a quarter of the computer, 1 GB at least |
| `demo` | the example | false |
| `workstreams` | engines that somebody else runs: `engine` (a private socket), `host` (the older project host), `fixture` (made up) | none |
| `orchestrator` | the model of the conversations of those engines; `none` switches all conversations off | none |
| `app`, `inside` | where the built app is; names in a private network that secrets may go to | |

`port` and `bind` count after a restart, everything else at once.

## Projects

A project is made from a starter, from a folder, a repository or a bundle that was sent. Its state goes: `new` (its questions are not answered) → it waits for the owner's yes → its engine runs. The setup writes the factory files (`factory/`) and commits them.

Only what an owner said yes to is in force. The yes is for a digest of the files. When they change, the engine goes on with the approved copy, and the change waits for a new yes. A set-up that was cut off is finished at the next start, or can be answered again.

Files are looked at every 15 seconds. A project whose files cannot be read or whose folder is away stops alone, says why, and starts by itself when that is over. A folder of a person is never removed.

## Engines

One process for each project (`engine/`), started by the service, with its private socket. It gets its keys over standard input and never in arguments, environment or files. When the service ends in any way, the engine ends by itself.

- **Watching.** It is asked every 2 seconds. An answer that takes longer than 5 seconds is waited for: the project then says "answers slowly". After 45 seconds without any answer it is "silent", and after 5 minutes it is ended and started again. The time is counted with a clock that does not jump, so sleep or a changed clock ends nobody.
- **Ending.** An engine that ends is started again after 1 second, then with longer pauses up to 5 minutes. After 8 failures in a row, or when it says that only a person can help (exit 78), it is left alone until something changes.
- **Strange answers.** An engine that answers in a form that this service does not know is shown as silent with the reason. It is left running.
- **Docker.** When it is away or takes a call and does not answer within 8 seconds, that is said, and work goes on by itself afterwards.
- **Models.** A model that failed several times in a row is on the list of troubles until it answers again. When nobody is signed in to its program, that is what is said.

## Improvements

`src/loop/` keeps the one list of what should be better, for every project. [Its readme](../server/src/loop/README.md) says how it works; `improvements.*`, `signals.*` and `issues.*` of the catalogue answer from it.

- **What it hears.** People and outside agents report with `signals.report`. By itself it reads three things from an engine: what the tester met beside a goal, what was agreed and does not hold when a goal ends, and the same refusal again and again.
- **What it does.** Nothing begins by itself in a project before an owner says so with `improvements.set`. Then it is one at a time, at most three in a day, with half of what a goal gets and at most a quarter of the day. The engine holds the same limits for `service:improvements`, whatever the service says.
- **What it needs.** The approved profile of the project says which files a person decides about. Without an approval nothing begins by itself.
- **Reports about Daychain** go to the project that an owner named with `improvements.set --daychain`. Whoever may not see that project hears that the report was taken, and nothing else.
- **GitHub** has three switches, and all are off. The key stays in the vault: it goes into a request at the vault's door, only to `api.github.com`, and only for this window. Whoever gives the key has to allow that address too.

## What is wrong

`/api/v1/trouble` is the one list of what is wrong with the factory itself: an engine that is silent or stopped, a missing sign-in or key, Docker, a full disk, an answer that is stuck, a record that cannot be written. Each line says what it is, what happens next, and who can help. It is no question, so nobody has to decide it. Programs hear of it as `trouble.began` and `trouble.ended`.

When the record cannot be written three times in a row, the projects are shown as "unreachable" and not as they were, and `GET /api/health` says `"record": false` beside `"ok": true`. It ends by itself when there is room again.

Work that is done again and again (sync, answers, notices, shares) tells a fault once and goes on. What nobody caught ends the service in good order with one line in the log and exit 1, so that whoever keeps it running starts it again.

## Sync

For each project every 3 seconds, and at once when its engine has something new: the snapshot, new events, new tries and those that ran. Each pass is one transaction, then one batch of bus events, in this order and only when not empty: workstream, tasks, agents, messages, attention, decisions. Marks are in the store, so a restart goes on without doubles.

A snapshot carries an `epoch`. When it changes, the history of the engine was replaced, and what was copied is read again. What was said stays. The rooms of the goals before get names that nobody uses again, because the numbers begin anew.

The adapter for engines elsewhere (`adapters/adapter.ts`) only reads. Its one way to write is `act()`, and a person starts it.

## Team

Agents are seats. A seat is a role and a number (`worker-3`) with a fixed name. A try takes the lowest seat of its role that is free when it starts and keeps it until it ends, so the seats follow from the tries alone.

An agent is `working` while a try of it runs and its engine answers, `waiting` when an open question names it, else `idle`. When the engine is off, nobody is at work, and a try that was cut off says so.

## Messages

`src/messages/` keeps what people and agents say to each other, and is the only place that does. [messages.md](messages.md) has the whole of it. In short:

- **A room and a turn.** Every message stands in a room: everyone, a goal, a colleague, Quin, a line between people, or one that somebody made. For each agent that a message is for there is a turn, and its line says how far that is: "Mara reads this at the next step." What one person says to her until she answers is one turn.
- **Who answers.** The engine, when it says that it carries turns (`can` in its snapshot). Without that Quin answers, and the line says why. When the engine is away, the turn waits up to an hour for it.
- **Who may read.** One question, `mayRead`, for lists, search, events, notices and what Quin looks up. A line between people is for those in it and for no owner. A talk with Quin is for the one who has it, until they share it. A program is asked as itself and never as its person.
- **An event has no words of anybody.** It names the message, and whoever may read it asks for it.
- **Money.** Talking has shares of its own, for colleagues and for Quin. When that of the colleagues is used, Quin answers. When his is used too, the program answers from the record without a model.

The talks from before there were rooms moved over once. A talk that was private stayed private.

## Narrator

It makes a message of an agent out of a line of the engine's record, or none (`narrate.ts`), for the screens of the older protocols and for engines that somebody else runs.

- The author is the agent of the try. It speaks to the agent that will act on it.
- The body has the real content: the finding, the reason, the first line that failed, cut at a sentence near 600 letters. A short lead-in may stand before it, chosen by the event, so that it always reads the same.
- Lines without content of their own become a `notice` of the system, or `progress`, where lines that follow each other fold into one.
- A line that nobody knows becomes a `notice` with its text unchanged. When the author is not on record, no author is made up.
- Paths of the computer and what looks like a key are taken out.

The lines of the older project host, and what they become:

| Event starts with | Kind | Author → to |
|---|---|---|
| `tests, try n/N: model (harness)` / `code, try …` | progress | the attempt's agent |
| `tests approved, coding can start` | finding (accept) | reviewer → test author, next coder |
| `refused (review): …` | finding | reviewer → author of the work |
| `refused (check\|gate\|scope\|blocked\|…): …` | objection | the attempt's agent, about its own attempt |
| `Handed up to <role>` | handoff | previous agent → next seat |
| `passed everything, waits for the director's sign-off` | done | worker → validator |
| `signed off by the director: …` | decision (sensitive_path) | director |
| `sent back by the director: …` / `refused three times …` | decision | director → worker |
| `repaired / split into smaller tasks / dropped by the director: …` | decision (scope) | director |
| `decided by the director: …` / `decision revised …` | decision | director |
| `the task itself has to change (…): …` | objection | the attempt's agent → director |
| `every model failed; the architect found a cause …` | decision (engineering) | architect |
| `every model on the ladder failed: goes to the director` | handoff | system → director |
| `the tests themselves fail the full check …` | objection | coder → test author |
| `Architect started planning` / `specified as n task(s)` | kickoff | architect |
| `the architect asks the director` | question (agent to agent) | architect → director |
| `needs you: …` | question | handled by policy, see below |
| `merged into <branch> as <sha>` | done | the accepted coder, evidence commit |
| `new direction: …` / `the director looks at the whole plan` | decision (direction) / progress | director, thread `general` |
| `Daychain wave n · …`, `Queued …`, `Paused …`, `Resumed …`, engine lines | notice | system, thread `general` |
| `<gateway> answered <status> for <model>: …`, `no fault of the task: …` | notice | system |

There the channels are saved views: `reviews` = finding, `decisions` = decision, `merges` = done with a commit, `blockers` = objection and question. Rooms have only one view, `checks`, with what agents say to each other.

## Decision rights

`policy.ts` makes two things: decisions that agents settled, and items that wait on a person.

| What happened | Class | Result |
|---|---|---|
| The engine asks a question and says what kind it is | what the engine says | an item, when the kind is a person's: `legal`, `data_policy`, `spend_limit`, `promise`, `security_lowered`, `release`, `direction` |
| An engine elsewhere asks without a kind | by its words | the same. When no rule fits it is shown under `direction`, with a line that says why |
| A task waits for sign-off because of its paths | `sensitive_path` | never a person. The sign-off becomes a decision |
| A task keeps failing, or one agent asks another how to build something | `engineering` | never a person |
| The limit of the day is reached | `spend_limit` | an item, for that day and that limit. The day is that of the factory's zone |
| An engine is silent, stopped or paused by itself for more than 2 minutes | `operations` | an item for the app of today, beside the line in the list of troubles |

An item whose cause is gone closes by itself. One that a person answered is not opened again. Members answer what is about direction, an owner answers everything, and an owner can hand a question or a kind of question to somebody.

An answer is written down first and then brought to the engine. When the engine is away it is brought again every 5 seconds until it has arrived, also after a restart, and never twice. After a minute it is on the list of troubles.

## A person's yes

A program that runs under the same login can read a sign-in from a file. So the sign-in of an owner is not enough for what only a person decides: an approval, a sign-in or an invite for somebody, signing out another device, more money or freedom, a question that belongs to an owner, work that a person stopped. `api/src/rights.ts` has the rule, and it holds on every way in, also for the routes of the app.

Without a proof nothing is done. A request stands there instead, and the answer says where the yes is given:

```
409  This waits for your yes with a proof that it is you: daychain confirm 7KQM
```

The same call sent again makes no second request. The yes is given at `/confirm/<code>`, with `daychain confirm <code>`, or in the app, with a passkey, a word or the app's own key. Then it is done exactly as it was shown. When `api/` could not be opened, all this is refused and never let through.

Two things need no proof, because whoever can do them can read the state folder anyway: `daychaind pair` and `daychaind token new` in a shell of the factory's own user.

## Orchestrator

People know him as Quin. He answers in the room where somebody writes to him, and in his own room with that person, which nobody else reads unless they share a talk. `chats.*` shows those same talks to older apps. One that is begun there is for everybody in the project, unless it is begun with `shared: false`. What a person says while he writes belongs to the same turn, and he begins again when he has done nothing yet.

- **Model.** The one that the approved factory names for its foreman, from cheapest to strongest, over the same programs, sign-ins and keys as the engine. When the first cannot work, the next takes over, as long as nothing was said or done yet.
- **What it knows.** How things stand, what changed since it last spoke, the last 20 messages of that room, and all operations of the catalogue that are open to agents.
- **What it does.** It reads at once. A change that could be taken back is done at once with the rights of the person who wrote. What is final, leaves the factory, gives rights or belongs to an owner becomes a card under the answer. At most 5 changes and 3 cards in one answer.
- **What it did.** Each answer of a tool ends with the list of what this answer really changed, and the next answer hears it too.
- **A card** is confirmed as it was seen. When the project changed since, it is out of date. Confirming follows the rules of a person's yes.

It has no tools of the program that runs the model, no settings of the user, and an empty folder to work in. Its key for the tools is made for one answer.

## Ways in

| Way | For | Rules |
|---|---|---|
| `/api/v1`, `/mcp` | programs, agents, the command line | `docs/api.md` |
| the door (`door.sock`, protocol 2) | the app, also over a bridge | `docs/desktop-client.md`. Each press has a number, and the same number does something once |
| `/api/*` on the port (protocol 1) | the app of today in a browser | below |
| the admin socket | the commands of a server | whoever may open the file is root or the factory's own user |
| `/shared/<id>` | somebody without a sign-in, for one goal until a date | no money, names, files or addresses |
| `/in/<inlet>` | another service with the key of this one address (`src/loop/inlets.ts`) | it only makes a report from outside. Whoever has no key learns nothing, not even whether the address is there |

- A sign-in is 32 random bytes, shown once and kept as SHA-256. It belongs to a person and never does more than its person. It ends after 90 days without use. A sign-in for a role that is higher than that of the person is refused, and making one never changes the role of anybody.
- Roles: a viewer reads, a member gives work and talks and answers what is about direction, an owner does everything. In one project a member can have another role, and that one counts there, also in its conversations.
- People come in with an invite: a code to type, or a link that works for 24 hours, or up to 7 days. `POST /api/pair/claim` takes such a code too, so the field for a code in today's app works. An invite of somebody who is gone or is no owner any more lets nobody in, and the same holds for pairing codes. After five wrong tries an invite ends. Five wrong pairing codes from one address lock that way for 5 minutes.
- What changes something needs `Content-Type: application/json` and no `Origin` of another site. The `Host` has to be a name of the service. No CORS headers are sent.
- The audit log has every change: who, through what, for whom, with whose yes. It never holds a key, a code or the text of a conversation.
- Listening on more than this computer needs `--bind`, and the start says what that opens. A private network in front of 127.0.0.1 is better.

## Copies and newer versions

`src/backup/` and `src/update/` are what an owner sees of `linux/src`, which does the work on a server and on a computer alike.

- **A copy** is made every day at night, and before every update, while everything goes on. Afterwards it is put together in a folder of its own and every part of it is opened. One that does not open is marked, does not count, and is never put back. `copiesKept` stay (14), and `copiesIn` names another disk. When there is no room, or the disk is away, that is in the list of what is wrong, with the day of the last good copy.
- **The keys** in a copy open only on the machine that made it. A recovery word (`backups.set_word`) opens them elsewhere. It is shown once and is written down nowhere.
- **Putting back** says first what came after the copy, and keeps the present data beside it. Nothing starts until an owner presses Go on.
- **An update** is fetched from `updatesFrom`, a folder with `daychain-<system>.json` and the program, both signed with the key in `linux/src/program/release-key.ts`. Then the engines finish their steps, a yes and long work that run come to their end, and the service leaves its place. When the new version does not answer with everything open, the old program and the old data come back. The job of the one who asked goes on in the service that comes after, and says how it ended.
- **A program that is older than the data** says so and touches nothing. One that is newer and came another way, as with an update of the app, copies what the old one left first.

## Stopping

`SIGTERM` or `SIGINT`: no new call comes in, streams get a last line, answers on their way are kept, engines put their steps away and end, then the service ends. On a full disk it ends too, with exit 1. After a `SIGKILL` the engines end by themselves, and the next start goes on where it was.

## What is not there yet

- Connecting GitHub answers "not built" until `engine/src/publish/github.ts` has what [src/loop/github-README.md](../server/src/loop/github-README.md) names under "What the engine has to offer".
- `server.extras`: files with a message, signs, a room that is quiet for one person, and passing a message on.
- A public key for releases and an address with newer versions. Both come from the owner of Daychain. Until then `updates.check` says that it has none.
- Limits for the whole factory. Today each project has its own. What colleagues spend on talking counts in the engine's limit of the day, and has a share of its own in it. What Quin spends has a share too, but does not count in that limit yet.
- The search does not look into memory and finished files, and is slow with thousands of tasks.
- The app of today has no window for the yes with a proof. It shows the sentence above, and the yes is given at the command line or at the page.

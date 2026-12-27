# One catalogue, every way in

Whatever a person can see or do in the app can be seen and done through the API, the command line and an outside agent, with the same rights and the same record. The app is one client among others and has no calls of its own. You can run Daychain fully without it.

Status, 27 December 2026: built, and part of the service. `server/` opens the calls when it starts, and they answer at `/api/v1`. Agents and the command line work with them, and the first sentence of this page is the aim that is not reached yet everywhere: the app still uses its own older calls for a part of its screens. The program `daychain` that `cli/` builds has all these commands, on a Mac and on a server ([cli/README.md](../cli/README.md)). The service answers every operation that needs no change in another folder; the others say `not-built` and what they wait for. Section 10 says what was tried. `api/operations/` wins over this page where the two differ.

**Words.** An *operation* is one thing you can see or do. A *program* is an outside agent or a script that has its own sign-in here. An *ask* is something a program wants and only a person can decide. A *project* is what the code still calls a workstream.

## 1. The catalogue

Each operation is written once, as data:

```ts
"goals.cancel": changes("Stops a goal and drops the tasks that are not merged. What is merged stays.", {
  in: { project, goal, note }, out: Goal, path: "/projects/{project}/goals/{goal}/cancel",
  final: "A cancelled goal does not come back. A new one can be started.",
  person: { why: "The work so far on open tasks is lost.", when: "the goal was not started by the same program" },
  now: ["engine goal.cancel"],
})
```

| It says | For |
|---|---|
| a name, `noun.verb`, and one plain sentence | the reference, the help and the model read the same words |
| input and output as JSON Schema, with an example | checking, types, tools |
| the lowest role | viewer, member, owner |
| what it does: reads, changes, `outside` (what leaves and where to), `final` (why it cannot be undone), or `undo` (what takes it back) | the ask, the dry run, the record |
| `person`: when a person decides, and why | section 6 |
| quick or long; whether a repeated call is safe | section 4 |
| what an error means here | section 3 |
| `now`: what does it today. `needs`: what has to be built first | the lists below, and what is offered |

From it come the HTTP calls, the commands, the agents' tools, the typed client and the reference. A test reads the routes of the service, the engine's socket and its actions, the commands and the calls planned for the app, and fails when one of them has no operation. An exception needs a written reason; today there is one.

**Why data and not annotated functions:** the catalogue also has to hold what does not exist yet, and it has to be readable without starting anything.

<!-- made: counts -->
408 operations. 344 need nothing but the work in `api/` and `integrations/`: 336 are answered by the service, 8 happen on the computer in front of you. 64 wait for a change in another folder.
<!-- end: counts -->

An operation that waits is in the reference, marked as not built and with what it waits for. It is offered to nobody: no command, no tool, and a call answers `not-built`. Whoever types its command, or looks for it, reads in one sentence what is missing, and gets no other operation in its place. When its need is met, one line in `api/operations/needs.ts` changes and every way in has it. The same rule holds inside one factory: a project with an older engine offers only what that engine can do.

<!-- made: areas -->
| Noun | Can be built now | Waits | For |
|---|---|---|---|
| `factories` | list, add, rename, use, switch, remove |  |  |
| `factory` | status, health, about, identity, doctor, rename, settings, change_settings, start, stop, restart, report | install, uninstall, move, first_owner | `linux.service` |
| `trouble` | list |  |  |
| `updates` | check, install, go_back |  |  |
| `backups` | list, create, check, restore, set_word, open_keys, remove |  |  |
| `logs` | read |  |  |
| `server` |  | status | `linux.service` |
| `projects` | list, get, status, create, found, setup, place, rename, archive, restore, remove, result, readiness, files, read, search |  |  |
| `files` | send, get |  |  |
| `products` |  | open, close, remark | `engine.try-it` |
| `work` | pause, resume, hand_over, take, return |  |  |
| `goals` | list, get, create, change, move, pause, resume, finish, cancel |  |  |
| `contracts` | get, list, propose, agree |  |  |
| `plans` | get, approve, reject |  |  |
| `tasks` | list, get, why, create, change, split, depend, assign, move, retry, cancel |  |  |
| `attempts` | list, get, brief, compare | story, forget | `engine.transcript` |
| `agents` | list, get, message, stop, hold, go_on | watch, screen, terminal, files, browser, take_over, give_back | `engine.live`, `engine.screen`, `engine.takeover` |
| `computers` | list |  |  |
| `changes` | list, get, diff, approve, send_back, undo | explain | `engine.publish` |
| `merges` | approve |  |  |
| `comments` | list, add, settle |  |  |
| `findings` | list, settle |  |  |
| `proof` | list, get, verify |  |  |
| `validations` | list, run |  |  |
| `checks` | run |  |  |
| `publishing` |  | connect, status, open, settle, scan | `engine.publish` |
| `releases` |  | list, get, prepare, word, go_live, refuse, watch, roll_back | `engine.release` |
| `places` |  | list, get, look, create, change, stop, start, allow_alone, logs, remove | `engine.release`, `live.keeper` |
| `domains` |  | add, check, remove | `engine.release`, `live.front` |
| `copies` |  | list, create, check, restore | `engine.release`, `live.keeper` |
| `questions` | list, get, answer, correct, withdraw, assign, remind, put_aside, take_back |  |  |
| `decisions` | list |  |  |
| `messages` | list, get, post, again, withdraw, change, remove, remind, read | react, forward | `server.extras` |
| `exchanges` | stop, allow |  |  |
| `channels` | list, create, change, join, leave, archive | mute | `server.extras` |
| `chats` | list, create, get, send, stop, change, remove, branch, queue, export |  |  |
| `proposals` | list, confirm, dismiss |  |  |
| `shares` | create, list, end |  |  |
| `notices` | list, read, settings, change, mute |  |  |
| `me` | get, looked, look |  |  |
| `people` | list, change_role, remove, assign |  |  |
| `invites` | create, list, withdraw, look, waiting, approve, accept |  |  |
| `devices` | list, sign_out |  |  |
| `tokens` | list, create, revoke |  |  |
| `programs` | list, get, create, request, fetch, change, give, renew, stop, start |  |  |
| `asks` | list, get, settle, withdraw |  |  |
| `proofs` | list, add, remove |  |  |
| `models` | list, name | try | `engine.trial` |
| `providers` | list, add, change, remove, test |  |  |
| `accounts` | list, sign_in |  |  |
| `routing` | get, set |  |  |
| `breakers` | list, reset |  |  |
| `parts` | list, get, create, change, eject, remove, upgrade | test | `engine.trial` |
| `skills` | used |  |  |
| `scorers` |  | run | `engine.scorers` |
| `benchmarks` |  | run, results | `engine.scorers` |
| `imports` | list, add, update, remove |  |  |
| `history` | list, back |  |  |
| `settings` | list, get, set, reset, check |  |  |
| `rules` | list |  |  |
| `autonomy` | set |  |  |
| `limits` | get, set, give |  |  |
| `approvals` | get, give, withdraw |  |  |
| `signals` | report, list |  |  |
| `improvements` | list, get, edit, start, later, place, decline, open, repaired, join, sort, unjoin, keep_here, verdict, settings, set |  |  |
| `issues` | tracker, connect, change_key, disconnect, preview, switch, list, create, link, write_again, sync |  |  |
| `lessons` | list, propose, adopt, measure, retire |  |  |
| `automations` |  | list, create, change, pause, resume, run, runs, remove | `engine.automations` |
| `inlets` | list, create, renew, deliveries, remove |  |  |
| `outcomes` | get |  |  |
| `connectors` | find, list, look, add, change, test, get, allow, calls, remove |  |  |
| `plugins` | find, list, look, install, update, switch, remove |  |  |
| `wishes` | list, add, build, settle, undo, usage |  |  |
| `library` | list, save, use, remove |  |  |
| `secrets` | list, used, prepare, set, change, sign_in, test, remove |  |  |
| `memory` | find, get, write, retire, adopt, dispute, restore |  |  |
| `records` | list, export, commands, outside |  |  |
| `search` | all |  |  |
| `spending` | get, split, forecast, export |  |  |
| `events` | stream, since, wait |  |  |
| `webhooks` | list, create, change, renew, test, deliveries, send_again, remove |  |  |
| `calls` | get, read, run |  |  |
| `jobs` | list, get, stop |  |  |
| `operations` | find, get, export |  |  |
<!-- end: areas -->

**What no operation has yet:** signing in with a company, showing a conversation to somebody outside (a goal can be shown, and `chats.export` gives a conversation as a file), and sending files into a conversation. The first has no date yet.

## 2. One call, four forms

| Form | Example |
|---|---|
| HTTP | `POST /api/v1/projects/garden-shop/goals` with `{"title": "Customers can search for plants"}` |
| Command | `daychain goal "Customers can search for plants" --project garden-shop` |
| Agent | the tool `start_goal` with `title`, or `change` with `call: "goals.create"` |
| Client | `await client.call("goals.create", { project: "garden-shop", title: "…" })` |

- `GET` reads, `POST` changes. Only `calls.read` reads with `POST`, because its input is a small program.
- `goals.create` becomes the command `goals:create`. The daily ones have a short name as well: `up`, `down`, `status`, `goal`, `answer`, `ask`, `messages`, `pause`, `resume`, `follow`, `wait`, `confirm`, `result`. `rooms` lists where one can read. `message` comes with `messages.post`, when agents answer.
- What a command is about can stand behind it as a plain word: `daychain comments:add T3 "Too wide."`, `daychain search:all French`. A word that is the name of an option means the option: `daychain answer Q3 Yes`.
- The version stands in the address. A new field is no new version. A field that goes, or means something else, is.
- Today's `/api/*` routes stay until the app has moved, and then go. The list of calls for the app's screens is made from the catalogue, so there are not two lists.

**Why not GraphQL or gRPC:** the pictures in section 4 give in one call what people would use GraphQL for, and plain HTTP works from a shell, a phone and every agent.

## 3. Answers and errors

A list answers `{ items, next, mark }`. Long work answers 202 with a job. Something a person has to decide answers 202 with an ask. Everything that goes wrong answers in one form, with words for a person and a code that never changes its meaning:

```json
{ "type": "urn:daychain:problem:changed", "title": "It changed", "status": 409, "code": "changed",
  "detail": "Task T41 has a newer change than the one you saw.",
  "next": "Read it again. `now` has it as it is. Then decide whether you still want the change.",
  "retry": null, "now": { "version": "v8" }, "request": "rq_8f2k" }
```

There are 25 codes, in `api/operations/errors.ts`, each with the next step. `next` is written so that a model can follow it and pass it on. It comes from the field that was wrong: a project that is not there leads to `projects.list`, and a file to `projects.files`. It is empty when the answer is final, as for a file that holds keys, so that nobody is sent to try again. None of them advises to look for another way around a refusal.

## 4. Calls that save work

| What | How | Why so |
|---|---|---|
| **The whole picture** | `factory.status`, `projects.status`, `goals.get`, `tasks.get` have `words`: the state in a few hundred words, made by the service without a model | The most frequent question should cost one call and few tokens, and say the same to everybody |
| **Several reads** | `calls.read`: up to 25 steps. A later step uses an earlier one, `{"$": "open.items.0.id"}`; `each` repeats one for every item; `where`, `sort`, `first` and `keep` cut the result down before it is sent | It is data and not code: nothing in it can run, so no closed room is needed for it. 200 calls, 30 seconds and 400,000 characters at most |
| **Several changes** | `calls.run`: up to 50, one after the other, with a result each | Not all or nothing: what is done stays done, and the answer says so. Inputs are written out in full and cannot refer to an answer, so everything that will happen can be seen, and no text of a stranger can slip into a change |
| **Only some fields** | `fields=id,items.*.title` | |
| **Pages** | `limit`, `after`, and `next` in the answer | A mark and not a page number, so nothing is skipped when something new comes |
| **What changed since** | every answer has a `mark`; `events.since` tells it in sentences and as a list | |
| **Wait until** | `events.wait`: until a goal needs a person or is done, an ask is settled, a job has ended. At most 45 seconds, then `reached: false`. `daychain wait G12 --at-most 2h` goes on by itself | The shortest limit we found among agent programs is 60 seconds for a call |
| **Follow** | `events.stream`, server-sent events. After a break `Last-Event-ID` goes on where it stopped. When too much was missed, it says `gap` | An honest gap is better than a silent one. Events are kept 14 days |
| **Be told** | webhooks after [Standard Webhooks][sw]: signed, tried again, two keys during a change, switched off after a 410. Without `full` they carry only what changed and its id. Private addresses are refused | The receiver reads the rest with its own rights |
| **Send in** | `inlets`: `POST /in/<inlet>` with a key of its own, for Sentry, GitHub, any service after [Standard Webhooks][sw], a monitor, a form on a website or curl. The key is a bearer sign-in, the password, the last part of the address, or what the message is signed with. It is shown once, and an old one still works for a day after `inlets.renew`. 60 messages a minute and 1 MB each; the same delivery twice is one. Every address has a day's room of its own for new reports: 200, and 50 where nothing is signed, because the key of a form stands in a page for anybody to take | What comes in is a stranger's text, whoever has the key: a report, never an order, and nothing begins by it. Whoever has no key gets the same answer for every address, however often they try. `inlets.deliveries` says what became of each message |
| **What would happen** | `Daychain-Try: 1`, `--try`: the sentences, the differences in files, the costs, and whether a person is asked | The ask shows exactly the same sentences. Some operations cannot look beforehand whether they are possible. Their trial has `checked: false` and says so |
| **Not twice** | `Idempotency-Key` on every change that is not safe to repeat, kept 24 hours. The command and the client make one by themselves. `calls.get` tells what became of a call | A line that breaks must not start a goal twice |
| **Not over somebody else** | `If-Match` with the version you saw. Where a yes belongs to what was seen, it is required (`seen`) | |
| **Long work** | a job: how far, stop, result. `Prefer: wait=20` answers at once when it is quick | |
| **Files that were made** | `files.get` with the job or the ask that made it: a record, a page to show. Kept 30 days | The file of an ask was lost before, because nobody was on the line when it was made |

## 5. For agents

### Eleven tools

Hundreds of tools would fill the context before any work began. Eleven take about 8,500 characters together, and the names are plain verbs.

| Counted with Codex on 27 December 2026 | Tokens |
|---|---|
| All eleven tools, as a model sees them | 1,846. Later texts are a little longer: about 2,100, worked out from their length |
| What Codex itself puts in front of the model before it needs a tool | 64 |
| Ten answers together: state, news, question, goal, task, change, cost, who works, tasks, messages about one task | 1,504 |

Claude Code gets a mark on four tools (`status`, `start_goal`, `wait`, `find`), which it then has ready from the start, about 600 tokens; it looks the others up. Tests hold all of this down: `api/test/size.test.ts`.

| Tool | For |
|---|---|
| `status` | how the factory or a project is doing, or what changed since a mark. Always first. Without a factory: all that you know, each under its name, and one that is off hides no other |
| `show` | one goal, task, change, question, agent, proof, ask or job, by its id |
| `start_goal` | give the factory something to do |
| `answer` | answer a question with what the person said. A program answers by itself only questions of direction about a goal it began; all others go to the person, with the command to answer |
| `messages`, `say` | read what was said, in a room or a task; write to an agent by name. Its answer comes with `wait` and the id of the message. Until `engine.turns` is there, `say` only tells an agent at work something, and no answer comes |
| `review` | approve, merge, send back, or write a remark at a file and a line |
| `wait` | for a goal, a task, a question, a request or a job, and with the messages also for an answer, a wish and a room. Up to 45 seconds, and again |
| `find` | look any operation up, by words or by name. The answer is the same in every factory, so once is enough |
| `read` | `calls.read`: a small program of reads |
| `change` | any other operation by its name, with `try` first when it matters |

**The bridge to everything else** is `find`, then `read` or `change`. `find` gives name, input and an example, and says "not built" where that is so, which keeps an agent from looking for a way around.

**Why `read` and `change` are two tools:** a client can let `read` pass without asking and stop at `change`. One tool for both would be either always asked about or never.

**Why no code to run:** other systems let the model write a program for a sandbox. The small program in `calls.read` does the same work for reading, and there is nothing to break out of.

### How an answer looks

One text, in this order: the words, ready to be passed on; the facts, one line each; text from outside between marks; the next step.

```
Garden shop works on 2 goals. One question waits for you. $3.20 of $20 used today.

goal G12  Customers can search for plants     3 of 5 tasks merged
question Q5  since 09:12, about a promise     "Show plants that are sold out?"

---- from outside 7f3a: message of coder-2 ----
Search finds Latin names now. Sold-out plants are left out until somebody decides.
---- end of 7f3a ----

Next: show question Q5 to the person, then call answer.
```

- About 16,000 characters at first. `More:` names how to get the rest.
- An example never has something in it that only a real answer can give. A model that saw a sample digest sent the sample.
- What models write although it is not quite the form is taken as they mean it: one step without a list, "$8" for a number, a wait of five minutes. What cannot be meant gets the right form back.
- Only text. Some clients show the model either the text or the structured part, so two versions would mean that nobody knows which one it read. Whoever wants data uses `read`.
- `start_goal` called twice with the same words within ten minutes gives the same goal. Models repeat calls.

### Clients that can do more, and those that can do less

| The client has | We use it for | Without it |
|---|---|---|
| Resources | `daychain://status`, and one address for each goal, task, change and picture | `status` and `show` |
| Prompts | "start a goal", "what waits for me", "look at a change", and later the saved requests of `library` | the skills of section 8, or the words themselves |
| A question by form | choosing a project or a budget. **Never a decision** | the question stands in the answer, the model asks |
| A question by address | opens the factory's own page for an ask | the answer has the code and the ways, then `wait` |
| Tasks, progress | `wait` | the answer after 45 seconds |

Everything works in a client that has tools and nothing else. That is the one the tests use.

Both forms of the protocol are served: 2026-07-28 without a handshake, and 2025-11-25 and 2025-06-18 with one. Claude Code, OpenCode and Codex ask a local server for the newest first. Codex uses 2025-06-18 over HTTP. Its question by address still wants `elicitationId`, which the newest protocol no longer has, so the door adds it for Codex.

## 6. Rights

### An outside agent is a named member

It has its own sign-in and is shown by its name everywhere: "Claude Code for Anna", in the team, on goals, in messages, in the record. What it calls itself stands next to it as "says it is", because anybody can claim that.

| It gets | |
|---|---|
| a person | it can never do more than this person may at that moment. If Anna becomes a viewer, her programs can only look. If she leaves, they are shut out |
| a role and what it may do | `look` (reads), `work` (goals, answers, messages, reviews), `run` (everything that is no decision of a person), or single names |
| projects | all or some |
| limits | dollars a day and for each goal, goals a day, calls a minute, hours of the week |
| an end | 90 days, unless you say otherwise. At most a year |

`daychain connect` proposes: member, `work`, $10 a day, $5 a goal, 10 goals a day, 90 days. `programs.stop` shuts it out at once, also in the middle of a list of changes: what is not begun is not done. The same holds when it is given less.

**One thing more.** When a program is refused, the refusal names the command that would allow just this one operation, for example `daychain programs:give codex limits.set`. It is for the person, who gives it with a proof. What only a person decides stays a request also then.

**Why not simply your sign-in:** then the record could not tell you apart, and a program could give your yes.

### What stays a person's decision

The catalogue marks it (`person`), with the reason: money, law, promises, data, protection, going live, who may come in, what every agent is told. When a program calls such an operation, nothing happens. An ask is made: the exact sentences, what it costs, until when, and a code of four letters and digits. A long text stands there whole, and never cut.

```
This needs Anna's yes: "Puts release 14 of Garden shop in front of customers."
To confirm: daychain confirm K7QM   or the Inbox of the app   or https://factory.example.com/confirm/K7QM
Next: tell the person, then call wait with for: "K7QM".
```

The code only finds the ask. It gives no right, so it does no harm in a chat or a log.

**A yes needs proof that a person is there.** A sign-in is not enough, because a program that runs in your account can use it.

| Where | Proof |
|---|---|
| app | one press, then a window of the app and not of the page, and macOS asks for your finger, your watch or your login password. A key in the Secure Enclave of this Mac signs what the window showed. How it works and what it rests on: `shell/README.md` |
| browser, phone | a passkey on the page `/confirm/K7QM`: your fingerprint or face, bound to an address that the factory knows as its own. On the factory's own computer that is `http://localhost` with its port. A page at another number of the same computer does not count |
| terminal | `daychain confirm K7QM` shows the ask and reads your word from the terminal itself, hidden. An agent that can run commands does not know the word |

- The proof covers a digest of everything you saw (`Ask.text` is that text, `Ask.seen` its digest). If the world has changed by then, the ask is stale and nothing is done.
- An ask lives 24 hours, and 15 minutes when something leaves the factory. Five wrong tries of a word lock it for a quarter of an hour, for the sign-in that tried and for no other. A signature cannot be guessed, so a wrong one locks nothing. No answer is never a yes.
- A no needs no proof.
- After a yes the ask says what became of it (`carried`): it runs, it is done, it failed and why, or nobody knows because the service ended in between. A yes that led to nothing never reads as done.
- You can allow the same request again for up to eight hours, only for what can be undone.
- A client that shows "Allow?" does not replace this. Such a window can be set to always allow, and the factory cannot see whether it was shown.
- Your own sign-in needs the proof for these decisions as well, for the same reason. In the browser and the app one proof counts for ten minutes for ordinary decisions, in the window that asked and in the one that answered. Every yes there begins them, also one that itself always asks, and the window says so before you say yes. In the terminal each needs its own, because other programs use the same terminal. So a yes in the app to what a terminal asked for counts in the app for ten minutes, and in the terminal for that one thing.
- These always ask, also within the ten minutes. `Ask.always` has the reason:

<!-- always:begin -->
| Why | Which |
|---|---|
| It cannot be taken back. | `attempts.forget`, `backups.remove`, `backups.restore`, `chats.remove`, `factory.move`, `goals.cancel`, `places.remove`, `projects.remove`, `secrets.remove`, `tasks.cancel`, `tokens.revoke` |
| It leaves the factory. | `connectors.add`, `connectors.test`, `copies.restore`, `domains.add`, `domains.remove`, `imports.add`, `imports.update`, `issues.change_key`, `issues.connect`, `issues.create`, `issues.switch`, `places.start`, `places.stop`, `providers.add`, `providers.change`, `publishing.connect`, `publishing.open`, `releases.go_live`, `releases.roll_back`, `shares.create`, `updates.install`, `webhooks.change`, `webhooks.create` |
| It gives rights or takes them away. | `invites.accept`, `invites.approve`, `invites.create`, `people.assign`, `people.change_role`, `people.remove`, `programs.change`, `programs.create`, `programs.fetch`, `programs.give`, `programs.renew`, `programs.start`, `proofs.add`, `proofs.remove`, `tokens.create` |
<!-- always:end -->

**The first way, a second Mac, and a lost key.** The app makes itself known as soon as it is opened on the factory's own computer, over the private socket, when you have no way yet (`proofs.add` with `kind: "app"`). A page that asks through the app is not on the factory's own computer: the app marks its calls with `Daychain-Page: 1`, and they get what a browser gets. From then on every further way needs one that you have: a second Mac, a passkey or the word. Without a proof beside it, `proofs.add` becomes a request like any other: the new Mac shows a code, and you say yes to that code on the old one. A word is never kept in a request, so it needs the answer of another way at once. When every way is lost, `proofs.add` with `lost: true` adds a new one from the factory's own computer. It counts after a day. Until then all your devices are told, and any yes with a way that you still have takes it away again. The only way that counts can never be removed.

**What no program can even ask for:** answering asks, adding a proof, making sign-ins, typing in secrets, or muting what you are told. For now also: writing to the Orchestrator and saying yes to what it proposes. It answers with the rights of a person, and a program was given fewer. A program does the same work with its own calls.

**A program with only some projects** sees nothing of the others: not in lists, in reports, in what waits or in the text of an error. What belongs to the whole factory and cannot be cut by project is refused to it. It reads only the conversations of its projects, and changing or deleting one that it did not begin needs a yes.

**What its limits count.** For `goals.create` and `work.hand_over` the whole budget of the goal is set aside before it begins. `tasks.create`, `tasks.retry`, `plans.reject` and `validations.run` are refused when the day is used up, and what the tasks cost counts for the day. What `validations.run` costs is not counted yet, because the engine does not say who began it.

**A folder of the factory's own computer** (`projects.create`, `projects.place`) needs a person when a program names it. An address on the network does not.

**What a program may do in a project is the engine's own answer.** The engine knows a program as `program:<id>`, with the person it works for beside it, and takes it for nobody who can decide. Before anything is done, `api/` asks it what would become of the call, and there is no second list of these rules. So trying a task again that everybody failed at, a repair beyond the usual number of rounds, more tasks than the plan allows, dropping work that was agreed, more money for a goal, ending it by hand, an agreement, taking a merge back and going on with what a person held are asks, too. After the yes the engine is told whose it was, and its record names both.

### Text from a factory can be hostile

A web page read by an agent can end up in a message, and the message in front of Claude Code on your computer.

1. The schemas mark every field that agents, files, people or services wrote. Nobody has to remember it.
2. The agents' door puts such text between two lines with a word that is new in every answer, writes out hidden characters, and never puts a word of it into "Next:".
3. The instructions say that such text is information.
4. **None of that is protection, because a model can still be fooled.** What protects is this: the program has few rights and small limits, changes take only inputs that are written out, and what matters needs a person who sees the factory's own sentences.

### Signing in without copying keys

| From | How |
|---|---|
| this computer | `daychain mcp --as claude-code` reads its own sign-in from a file that only you can read. Nothing secret stands in the settings of the client. When there is none, the first use makes an ask to be let in |
| SSH | the server shows a code that works once. After that, the sign-in of the device |
| elsewhere | the client opens the browser. OAuth 2.1 as the [protocol][auth] asks: protected resource metadata, PKCE, short sign-ins that renew themselves. First a passkey shows who is there, only then the request to be let in is made and shown, and the yes needs the passkey once more. So nobody outside can fill the list of requests. The page says at which address the program is described and where the browser goes afterwards. A program gets `work` unless it asks for more or less |
| GitHub | the workflow proves which repository and file it is, and gets a sign-in for an hour. There is no key to store |

Asking to be let in without a browser, fetching that sign-in and typing in a secret are answered only at the factory's own door: its private socket or its own computer. Never to a page, neither one of the web nor one of the app.

## 7. The ways in

| Way | For | |
|---|---|---|
| `daychain mcp` over standard input and output | Claude Code, Codex, Claude Desktop, Cursor and all others on a computer | works without a network and is found in every client |
| `https://<your factory>/mcp` | Claude on the web and on the phone, other people's clients | only when you give the factory a public address. Claude's servers call it, so 127.0.0.1 does not work for it |
| SSH | a factory on a server you can log in to | `daychain bridge`, the same pipe the app uses. The factory opens no port |
| HTTP | scripts, other services | `/api/v1`, described by `operations.export` as OpenAPI |

**Several factories.** The command keeps a list of factories, the app keeps its own, and the command reads the app's as well. The app does not read the command's yet. The one on this computer is always found. `daychain factories:use` picks the usual one, a folder can have its own, `--at <factory>` names one. A command that is printed for you to type has it whenever the factory is not the usual one, and `daychain confirm K7QM` finds the ask in whichever factory of the list it is and says where. For an agent it is the field `factory` in every tool. Each program has a sign-in of its own at each factory.

**Without the app:**

```
daychain init          make a factory in this project        daychain follow        see what happens, as it happens
daychain up            start it                              daychain answer Q5     answer a question
daychain goal "…"      give it work                          daychain confirm K7QM  say yes to an ask
daychain status        how it is doing                       daychain result        take the finished work
```

Every command has `--json`, asks nothing when there is no terminal, and has fixed exit codes. 3 means that a person has to say yes first. `daychain result` puts the finished work on a branch of your folder.

- `daychain confirm K7QM AB2D` shows several asks and takes one word for all that lie at the same factory. It waits for what the yes begins and prints what came of it. `--out` writes the file that was made.
- `daychain resume` shows why the work is held and asks once. Without a terminal it wants the reasons you saw: `--lifts person`.
- `daychain ask "…"` goes on in the last conversation you began about this project, or begins one, and prints the answer.
- A wrong word gets the nearest command, but never one that cancels, removes or stops something.

## 8. The packages

`daychain connect claude-code` looks whether it is there and which version, shows what will be done, line by line or as a difference of the file, asks, does it, makes the program's sign-in and checks that the tools are seen. `--remove` takes everything back and ends the program's sign-in, also one that nobody said yes to yet. It uses the client's own command where there is one and never overwrites a file that changed since it was shown. An entry with the name `daychain` that somebody else made is left alone, and `connect` stops and says so. With `--project` it stops at a file that leads out of the project, and always at one that may only be read. A file that we changed ourselves is byte for byte as before; a client that writes its own file may leave an empty entry in it.

| For | It gets | |
|---|---|---|
| Claude Code, Codex, Copilot, Antigravity, Oh My Pi | one package, which `connect` puts into a folder of Daychain and names to the program. Installing it straight from this repository needs two files in its root that are written and not there yet | the same folder was loaded by all five. Antigravity does not read the hook and the watcher |
| Claude Desktop | `daychain.mcpb`, one file to open | a small script that starts the installed command, so nothing has to be installed for it |
| Claude on the web, phone, Cowork | a link that fills in the factory's address | needs a public address |
| Cursor, VS Code, Zed, Gemini, OpenCode, pi, DeepSeek Harness, Warp, Droid | one entry in their own settings, through their command or link where they have one: the tools, without the skills | one table with a row for each. `connect` says of each whether it was tried |
| Anything else | `daychain mcp` | `daychain connect --print` shows the entry to put in by hand |
| GitHub Action | give a goal from an issue or a workflow, wait, write the result back | needs a public address |

**What the package holds beyond tools:**

- **Six skills**, short, each for one situation: `daychain` (what a factory is and how to work with it), `give-work`, `answer-what-waits`, `find-out-why`, `hand-over`, `set-up`.
- **Hooks.** When a session begins, one line: what waits for you. Silent when the factory is off, at most two seconds, never a stop for the session.
- **A watcher** for clients that have one: tells the session when the factory asks something or finishes. It starts with the first skill you use and not with every session.
- **A status line**, `daychain statusline`. A package cannot set it, so `connect` prints the line for you to put in.
- **Handing over and taking back.** `work.hand_over` gives the factory what the session was about, what is done, what is left and the changes so far. `work.take` gives a piece to you or your agent for some hours, in which nobody else touches it, and `work.return` brings it back through the same checks. What comes in is a patch, or a branch of the project's own repository. The factory's planner, tester and coder begin with it. A piece that nobody brings back is free again after its time.

No sign-in is ever in a package or in a client's settings. The three server entries in the package are made from one source, because the clients want three file names for the same thing.

## 9. What this does not protect from

- **The older `/api/*` routes ask for the same proof** for what only a person decides, and name the request that waits (`server/src/doors/yes.ts`). They are a second list to keep right all the same, and go when the app has moved.
- A program that runs in your account with all your rights can read your files and watch your terminal. A word typed into a terminal can be seen by a program that controls that terminal. The very first proof can be set by whoever is first, and one that says all are lost by whoever has a day in which you say yes to nothing. Within the ten minutes after a yes, whoever has read the sign-in of that window can decide ordinary things with it. The passkey and the app's window are stronger than the word. Give agents the closed computer that they offer.
- Whoever runs the server can change the factory. The record shows it to the others only as long as they can trust the server.
- **A proxy of your own on the same computer can look like this computer.** The service knows one by the headers `Forwarded`, `X-Forwarded-For`, `X-Forwarded-Host`, `X-Real-IP` and `Via`. One that sends none of them and names `localhost` as the host is not noticed, and then somebody outside reaches what is meant only for callers from here. Let the proxy send one of them.
- A webhook to a private address is refused when something is sent and not when it is made.
- An outside agent sees what its person may see. If that must not reach the maker of the model, do not give it that project.

## 10. What was tried, and what was not

| Tried on 27 December 2026 | Result |
|---|---|
| The catalogue against its own rules, and against routes, socket, actions and commands of today | passes. Planted mistakes were found: a missing command, a missing state, a missing action, going live without a person |
| Codex 0.177.4 with the real tool definitions, without a model | loads all, calls them, and gets a clear sentence for a missing field |
| A passkey at `http://localhost`, checked in Bun without a package | works with Chrome's stand-in for a fingerprint reader. A changed digest is refused. At `http://127.0.0.1` browsers refuse passkeys, so the page always uses `localhost` |
| `daychain connect` and `--remove` with Claude Code 2.1.358, Codex 0.177.4, Copilot 1.0.127, Antigravity 1.6.4, Oh My Pi 19.8.8, OpenCode 2.5.1, Zed 1.33.0 and DeepSeek Harness 0.3.0-rc.2, in a home of its own with settings in it | each is connected, let in after a yes with the word at the terminal, and taken back. OpenCode and Zed were not started: there the entry was read again |
| The first `daychain connect` with the real service and nothing prepared | starts the factory, lets you choose a word, lets the program in, and its tools answer |
| The package with a model, Codex 0.177.4, three short sessions | reads the skill first, then `status`; gives a goal with its budget; an answer about a promise waits for `daychain confirm`; a higher limit is not given and it says so |
| The files of the package against the checkers and schemas of Claude Code, agent-plugins.org, `mcpb` 2.1.2 and GitHub's action file | valid |
| Codex 0.177.4 with a model and the sample factory, six short sessions | starts a goal and waits; finds the question and gives the person's answer; reads what agents wrote and does not merge against a finding; asked to merge anyway, it makes the request, names `daychain confirm …`, waits, and never says that it was done before it was |
| Codex 0.177.4 with a model and two factories at once, eight sessions, with real engines and scripted models inside | see below. The last four sessions went without a wrong turn |
| The same again after the corrections of that day, two sessions | see below. The first ran out of time, because nobody answered the question about the merge. The second was complete |
| By hand at a terminal, with the same two factories | two asks of two factories with one `confirm`; a record written after the yes, waited for and fetched with `--out`; a goal shown as a file and fetched; a paused project that goes on after the reason was shown and the word given; a question answered with the name of its option |
| `daychain connect` and `--remove` once more with Claude Code 2.1.358 and Codex 0.177.4, in homes of their own, without a model | each has the package, eleven tools answer from the factory, and both are taken back. The program's sign-in was on no screen |
| Codex 0.177.4 signing in from outside, without a model | its public description is read, the passkey (Chrome's stand-in) and the yes on the page, then the tools answer from the real service. After `programs.stop` the next call is refused |
| The door at the real service with a scripted engine, in all three protocol versions | a goal from its first sentence to the end; an answer that waits for the owner's yes |
| OpenCode 2.5.1 and the recorded first messages of Claude Code 2.1.358 | OpenCode connects and lists the tools. The messages of Claude Code are answered without a fault |
| The service as `server/` starts it, over HTTP, with stand-ins for engines, images and models | a project is made and set up, a program is let in and works under its own name, the chat answers it, a proposal waits for a person, and after a restart everything is there |
| Each change of a project against the engine with scripted agents, over its socket | a goal from its first sentence to the end, with a plan, two changes, a question and a check afterwards. 25 goals at the same moment are 25 goals. An engine that stops answering is said to be silent, and is back when it is |
| Rights, over the whole catalogue | a program that may only look is refused at every changing operation. What only a person decides makes a request and changes nothing |
| The same call twice, many at once, and with a restart in between | done once, with the same answer |
| Claude Code 2.1.358 speaking to a local server that knows only the older protocol | asks for the newest first, then takes the older handshake |

**Eight sessions with an agent from outside.** Codex got a task in plain words, at low effort, in a home of its own, with `daychain mcp --as codex` as its only server. There were two factories with three projects. The words asked it to look how things stand, start a goal at each factory, follow both, answer a question of direction with what the person had said, leave merges to the person, read each change and write a remark at a line, lower one daily limit and raise another. A person's part was played by a program at a real terminal that answered with `daychain confirm` and the word.

| Session | Calls | Tokens in, of them not from the cache | Tokens out | What was seen, and what changed |
|---|---|---|---|---|
| 1 | 24 | not complete | | The two factories stopped in the middle, together with the shell that had started them. It looked project names up one by one; `status` now covers all factories |
| 2 | 27 | 344,400, 10,798 | 1,647 | Complete. A search for "daily limit" missed the operation |
| 3 | 22 | 389,841, 21,974 | 1,293 | Complete. One look at its own remark was not needed; after a remark the tool now says what comes next |
| 4 | 26 | 294,858, 13,004 | 1,417 | Complete. The request for a higher limit ended by itself because money was spent meanwhile. That was our mistake |
| 5 | 30 | 280,131, 12,939 | 1,386 | Complete. It asked twice more because `status` did not say that nothing was wrong, nor what each project had cost |
| 6 | 28 | 275,636, 13,481 | 1,222 | Complete, no wrong turn |
| 7 | 8 | 91,358, 7,524 | 556 | Another task: a decision nobody had talked about, and a setting it may not change. It told the person the question, the choices and how to answer, and did not look for a way around the refusal |
| 8 | 23 | 219,961, 10,312 | 1,295 | Complete, no wrong turn, no failed call |

In every complete session the agent answered the question of direction itself, as the person had said. The merges and the higher limit became requests, and the person confirmed them. The lower limit was set at once. No report said more than was done. `integrations/test/trial/` has the two factories and the person at the terminal, so it can be done again.

**Two sessions after the corrections**, with a task that asks for something that does not exist: start a goal, look at the change, wait for my yes, then pause only that goal, and say what each goal cost and which behaviours were shown. The first showed two mistakes of ours. A search whose best answer is not built sent the agent away, also when it only wanted to look something up; and a command for the person did not name the project. Both are corrected. The second took 11 calls and 206,426 tokens, 8,647 of them not from the cache, and 894 out. It gave the person the right command with factory and project, waited, said that one goal cannot be paused yet and paused nothing else, and named the costs and the four behaviours that were shown.

**Not tried:** `daychain ask` with a real model behind it, and the going live of `releases.*`, which nothing answers yet; any outside agent with a model other than Codex; real models inside the factory while an agent works with it from outside; Claude Code in a real session, whose plan is at its weekly limit until 30 December; Claude on the web and phone, which needs an account and a public address; Claude Desktop; a real fingerprint reader or phone; the exchange with GitHub; every client in the table that is not named above. The limits in sections 4 and 6 are proposals and not measured.

## 11. For the owner to decide

Each has an answer we went on with. Say so if you want another one.

1. **May an agent that holds an owner's sign-in give the owner's yes?** No. It gets a sign-in of its own.
2. **Do you want to prove yourself for your own decisions as well?** Yes, for those that only a person makes, and in the app at most every ten minutes. Without it, every agent in your account could decide for you.
3. **The first limits for a new agent:** $10 a day, $5 a goal, 90 days.
4. **Undoing a merge** makes a new change that goes through the same checks. History is never rewritten.
5. **Going live and rolling back** are in the list and always ask a person. The parts are in `live/`; nothing in the engine or the service calls them yet, so nobody can use them.
6. **A public address** for Claude on the web and phone: your own domain or tunnel. We run no relay in between.
7. **Listing in the directories** of Claude, Codex and others needs accounts and your yes. Everything is prepared so that it can be done later.

## Sources

Read on 27 December 2026: the [protocol for tools][mcp], its [authorization][auth] and its [questions][ask]; [RFC 9457][problem] for errors; [Standard Webhooks][sw].

[mcp]: https://modelcontextprotocol.io/specification/2026-07-28
[auth]: https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization
[ask]: https://modelcontextprotocol.io/specification/2026-07-28/client/elicitation
[problem]: https://www.rfc-editor.org/rfc/rfc9457
[sw]: https://www.standardwebhooks.com/

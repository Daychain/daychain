// What Daychain cannot do yet, and who has to change what for it. An operation with an open need is in the catalogue and in the reference,
// marked as not built, and is offered to nobody. When the change is there and tried out, `done` becomes true, the handler is written, and
// every way in has it. lists.ts puts them together folder by folder.

export type Folder = "live" | "engine" | "server" | "factory" | "cli" | "linux" | "shell" | "app" | "vault" | "extend" | "packs"
/** `what` is for whoever builds it, `says` for everybody else. `step`: when it is its turn. `file`: where, below its folder. */
export type Need = { in: Folder; what: string; says: string; done: boolean; step?: number; file?: string }

const open = (folder: Folder, step: number, file: string, says: string, what: string): Need => ({ in: folder, what, says, done: false, step, file }), there = (folder: Folder, what: string): Need => ({ in: folder, what, says: "", done: true })

const rows = {
  // engine: work
  "engine.goal-edit": there("engine", "Actions goal.change, goal.move, goal.pause, goal.resume and goal.finish, each while work is going on (src/core/goals.ts)."),
  "engine.contract-edit": there("engine", "Actions contract.propose and contract.agree. A new version comes after the one in force, and what is being built is brought in line with it (src/core/agreement.ts)."),
  "engine.task-edit": there("engine", "Actions task.change, task.split, task.depend and task.assign (src/core/tasks.ts)."),
  "engine.waiting": there("engine", "GET /waiting and /waiting/:id on the socket: why each task or goal that does not go on waits, for what, and what would help."),
  "engine.refuse": there("engine", "Action change.refuse with remarks. The note goes whole into the next brief of its maker (src/core/back.ts)."),
  "engine.findings": there("engine", "Action finding.settle. What is minor a program settles too. A change that nothing else holds up goes on as it is (src/core/findings.ts)."),
  "engine.undo": there("engine", "Action change.undo: a goal with a change of its own that takes a merged one back (src/core/back.ts)."),
  "engine.compare": there("engine", "GET /attempts/:id/patch, and ?against= for what differs between two tries of one task."),
  "engine.checks": there("engine", "Action check.run, and GET /checks and /checks/:id with what each one said (src/core/checks.ts, src/run/asked.ts)."),
  "engine.publish": open("engine", 8, "src/publish/publisher.ts, src/engine.ts, src/serve.ts", "The factory cannot open pull requests on an outside forge yet.", "Wire publish/ into the engine: actions publish.connect, publish.open, publish.update, publish.settle, publish.scan, and GET /published for the state of each pull request."),
  "engine.release": open("engine", 9, "src/contract.ts, src/core/, src/run/release.ts, src/engine.ts, src/serve.ts", "The factory cannot put a product live yet.", "Wire live/ into the engine, as docs/live.md says in section 11: the actions of `LiveAction`, a question of the kind release whose effect holds what was seen, GET /releases, /places and their logs. The parts are in live/ and nothing in the engine calls them."),
  "live.keeper": open("live", 9, "src/keeper/", "The program that keeps a live product running is not installed by anything yet.", "The keeper installed on the server and started with it, as docs/live.md says in sections 9 and 10, and handed to the engine by server/src/engines/."),
  "live.front": open("live", 9, "src/front/", "A live product gets no domain and no certificate yet.", "Certificates and domains: Caddy before the front, downloaded and checked, and tried against a real authority once."),
  // engine: looking in
  "engine.answered": there("engine", "GET /questions and /questions/:id with every question, who answered, the answer and how far it got."),
  "engine.question-edit": there("engine", "Actions question.correct, which refuses when something was built on the first answer, and question.withdraw (src/core/answers.ts)."),
  "engine.live": open("engine", 9, "src/run/sessions.ts, src/serve.ts", "Nobody can look on while an agent writes yet.", "GET /attempts/:id/live as an event stream: the text of the session and every tool call, as they happen."),
  "engine.screen": open("engine", 9, "src/computer/, src/serve.ts", "Nobody can look into the computer of an agent yet.", "GET /attempts/:id/screen, /files, /terminal and /browser: look into the closed computer of a running attempt. Reading only."),
  "engine.transcript": open("engine", 9, "src/run/sessions.ts, src/core/schema.ts, src/serve.ts", "What an agent wrote step by step is not kept yet.", "Keep the text and the steps of every session as they come, with secrets taken out first and an end date from the first day. GET /attempts/:id/story, and action attempt.forget {attempt}."),
  "engine.brief": there("engine", "GET /attempts/:id/brief: which rules, notes and skills went into the brief, by name and version, as they were when the session began."),
  "engine.computers": there("engine", "GET /computers: every closed computer that runs, for which attempt, with processor and memory in use."),
  "engine.try-it": open("engine", 9, "src/run/whole.ts, src/computer/, src/core/kernel.ts", "The finished product cannot be kept open to try it yet.", "Keep the computer with the finished product open for a person: actions product.open and product.close {goal}, with an end time and a place in the memory count. The product is reached at an address of its own."),
  "engine.claim": there("engine", "Actions work.take and work.return. A piece that somebody has is free again after its time (src/core/claims.ts)."),
  "engine.takeover": open("engine", 9, "src/run/talk.ts, src/core/kernel.ts", "Nobody can work in the computer of an agent yet.", "Actions agent.take_over and agent.give_back {attempt}: the agent waits while a person works in its computer. First decide what is kept of what the person did."),
  "engine.commands": there("engine", "GET /commands: the log of actions with who, the answer and the time."),
  "engine.usage-by": there("engine", "GET /usage?by= summed in the engine by goal, task, day, person, program, model or role, and GET /forecast."),
  "engine.person-limit": there("engine", "Action budget.person: nothing starts for the goals of a person whose day is used up, and the reason says so (src/core/people.ts)."),
  "engine.breakers": there("engine", "GET /breakers: models that rest after faults, why, and until when."),
  "engine.breaker-reset": there("engine", "Action breaker.reset, with a name from GET /breakers (src/route/breaker.ts)."),
  "engine.memory": there("engine", "GET /memory?find=&kind=&after= and GET /memory/:id with its earlier versions."),
  "engine.memory-edit": there("engine", "Actions memory.adopt, memory.dispute and memory.restore, with a version from GET /memory/:id (src/memory/actions.ts)."),
  "engine.skills": there("engine", "GET /skills with who has each one and why nobody can open it, and GET /skills/loads with who opened which."),
  // engine: talking. The forms are in src/talk/types.ts, and what an engine can do stands in its snapshot under `can`.
  "engine.turns": there("engine", "Action turn.deliver, turn.drop and names.set, the tools answer, pass_on and take_back, a short session for whoever is free, and GET /turns?after= (src/talk/)."),
  "engine.hold": there("engine", "Actions work.hold and work.release, the tools hold and tell_when, and `held` in the snapshot (src/talk/hold.ts)."),
  "engine.exchanges": there("engine", "The tools say and object, the letter with refused work, GET /exchanges?after=, and actions exchange.stop and exchange.allow (src/talk/exchange.ts)."),
  // engine: by itself
  "engine.automations": open("engine", 8, "src/loop/automations.ts, src/engine.ts, src/serve.ts", "The factory does nothing on a clock or after an event yet.", "Wire loop/automations.ts: GET /automations and /automations/:id/runs, actions automation.create, change, pause, resume, run, remove."),
  "engine.outcomes": there("engine", "GET /outcomes?from=&to= from loop/outcomes.ts."),
  "engine.trial": open("engine", 8, "src/harness/trial.ts, src/host.ts", "A model cannot be tried outside of a goal yet.", "Action or call model.try {pick} from harness/trial.ts, outside of any goal."),
  "engine.scorers": open("engine", 8, "new, beside src/judges.ts", "Nothing scores finished work yet.", "Run a scorer over finished work and a benchmark over a set of tasks. The files exist in the factory, nothing runs them."),
  // server
  "server.projects": there("server", "One engine for each project, started and watched by the service, and a list of projects with the folder of the factory files. Then the ports in api/src/ports get their sockets and folders from it."),
  "server.people": there("server", "People, devices and invites as in the client contract, with their own ids. Today a person is a name on a token."),
  "server.identity": there("server", "The factory's key and name, and the signed answer on GET /api/identity."),
  "server.trouble": there("server", "One list of what is wrong with the factory itself, with since when and who can fix it."),
  "server.messages": there("server", "Messages of people and agents in one table, a turn for each agent that a message is for, the names of the agents, and the line under each message. src/messages."),
  "server.wishes": there("server", "A wish in a talk is followed until it is a goal or declined, promises are kept, one Orchestrator answers in the room, and `stop`, `wait` and `go on` work without a model. src/messages/{wishes,promises,plain,quin}.ts."),
  "server.rooms": there("server", "Rooms, members, what each person has read, change and delete, direct lines, and one question `mayRead` for every way out. src/messages/{rooms,see,read}.ts."),
  "server.extras": open("server", 10, "new: src/messages/", "Files, signs and quiet rooms are not there yet.", "Step 7: files with a message, signs, a room that is quiet for one person, and passing a message on."),
  "server.improvements": there("server", "One list of what should be better, from every source, with its order, its goals, its proof and what became of it. src/loop."),
  "server.trackers": there("server", "The window on the issues of a connected repository: they come in as reports, one comment of ours stands under each, and improvements become issues. src/loop/github.ts."),
  "server.chat": there("server", "The Orchestrator's chats: rename, delete, private ones, choice of model, files."),
  "server.notices": there("server", "What a person is told about, on which way, and what is quiet when."),
  "server.shares": there("server", "Show one goal to somebody until a date, without secrets, to be ended at any time."),
  "server.outside": there("server", "Count each address the factory reached: why, who allowed it, how much, and what was refused."),
  "server.settings": there("server", "Read and change the service's own settings while it runs."),
  "server.search": there("server", "One index over goals, tasks, messages, decisions, memory and files."),
  "server.logs": there("server", "The service's own log as lines with a time and a level, without secrets, for reading and following."),
  "server.app-routes": there("server", "Handlers beside those that people/ and notices/ have already, for what only the app's own routes do today: `questions.put_aside` and `questions.take_back` (POST and DELETE /api/attention/:id/aside), `me.looked` and `me.look` (/api/looked), `invites.look`, `invites.waiting` and `invites.approve`. The functions behind them are there (notices.putAside, takeBack, lookedAt, look; book.look, waits, approve)."),
  "server.repository": there("server", "Read a folder and a file of a project at a commit, and search in it, from its repository and never outside of it: no link that leads out, and no file that looks like a secret. src/projects/repository.ts."),
  "server.inlets": there("server", "Addresses with a key of their own to which other services send reports, and a list of what came in and what became of it. src/loop/inlets.ts."),
  "server.backup": there("server", "A whole copy while the service and its engines work, every day by itself and before every update, opened after it was made, and put back with the present state kept. src/backup/ and src/update/ do it with linux/src, on a computer and on a server."),
  "server.update": there("server", "A newer version is looked for at the owner's address, fetched, checked with the key of the releases and changed over to, with a way back by itself and by hand. src/update/, with linux/src/update/."),
  // factory
  "factory.edit": there("factory", "edit(where, part, text) and remove(where, part) beside make and eject, with the same dry run: the files, the difference, the problems. The service answers with them in server/src/projects/change.ts."),
  "factory.levels": there("server", "The service answers these calls with `changeSetting` of extend/src/settings, which works out a change of every setting in the files or a choice of the owner, and with `name` of factory/ for the name of a model."),
  "factory.library": there("factory", "A place in the factory's files for saved requests with blanks, so that the files stay valid under the Open Factory Spec."),
  "factory.readiness": there("factory", "How ready a project is for agents, as a list with what to do first."),
  // others
  "linux.service": open("linux", 10, "src/commands.ts, src/status.ts, src/install.ts, src/invite.ts", "These commands do not go by the names of the catalogue yet.", "The nine server commands by the names of the catalogue too, and with --json in the form that it describes. The commands are there, and the service answers their socket."),
  "vault.store": there("server", "The service answers these calls from vault/src/commands.ts, in src/projects/extend.ts. A value is taken only at the private door."),
  "extend.connectors": there("server", "The service opens extend/ for each factory (src/projects/reach.ts) and answers these calls from extend/src/commands, in src/projects/extend.ts. extend/src/commands/forms.ts gives the answers in the forms of the catalogue."),
  "extend.plugins": there("server", "The service answers these calls from extend/src/commands, in src/projects/extend.ts."),
  "extend.grow": there("server", "The service answers these calls from extend/src/commands, in src/projects/extend.ts. The engine of each project is on the line to extend/."),
} as const satisfies Record<string, Need>

/** Changes that stop no single operation, but without which the whole does not come together or is less true than it should be. */
export const alsoNeeded: { in: Folder | "root" | "docs"; step: number; file: string; what: string; proof: string }[] = [
  { in: "server", step: 1, file: "src/orchestrator/chat.ts, write() and confirm(); src/api.ts, chats.send and proposals.confirm", what: "A turn that a program asked for runs as that program, with its rights, its projects and its limits, ends when the program is shut out, and what it cost is counted for it. Today it runs as the person, so api/ lets no program write to the Orchestrator or confirm a proposal.", proof: "A program with one project and $1 asks the Orchestrator for a goal in another one: refused, and the record names the program. Then `person` goes from `chats.send`, `chats.queue` and `proposals.confirm` in api/operations/talk.ts." },
  { in: "server", step: 1, file: "src/api.ts, person()", what: "In a conversation a program is written down as a person. It is { kind: \"program\", for: … } like everywhere else.", proof: "`chats.get` after a program has written." },
  { in: "server", step: 1, file: "src/projects/factory.ts", what: "`approvals.get` answers with `digest`, and `approvals.give` takes the same thing as `seen`. Everywhere else both are `seen`. To be changed together with `Approval` in api/operations/models.ts. The command knows both until then.", proof: "integrations/test stays green without `digestIn` in integrations/cli/made.ts." },
  { in: "server", step: 4, file: "src/http/, src/doors/calls/", what: "The old routes go. Before them the native layer and the app have to be over (step 3). Both read the same record until then. The old ones ask for the same proof meanwhile (src/doors/yes.ts).", proof: "`GET /api/me` answers 404. At every operation with `person`, a program and an owner's bare sign-in only make a request, and nothing has changed." },
  { in: "shell", step: 1, file: "src-tauri/src/menu.rs, sign.rs", what: "An entry in the menu of the app that makes `daychain` known in the terminals. The app carries the command in Contents/Resources/bin. `daychaind path:add --json` shows what would be done (exit code 3), the app asks, and the same with `--yes` does it. `path:remove` takes it back.", proof: "A new Mac with only the app: the entry, then `daychain status` in a terminal." },
  { in: "shell", step: 3, file: "connect/contract/client-contract.ts, SCREEN_CALLS", what: "The calls under /api/v1, made from the catalogue as app/dev/operations.ts makes the table of the app. Without them the app cannot use the new calls at a factory far away. Not on it: what gives a sign-in, a file or a stream, and what is only for the private door.", proof: "The contract's own check, and one call of each kind through `daychain bridge`." },
  { in: "shell", step: 3, file: "connect/src/records.rs", what: "Read the command's own list, factories.json, so that a factory added in one is offered in the other. integrations/ reads connections.json already. Neither writes the other's file, and each device has its own sign-in.", proof: "Add one with the command: the app offers it." },
  { in: "app", step: 3, file: "src/calls/, then one screen after another", what: "src/calls/ is the line to these calls, and its table comes from the catalogue. Each screen moves over whole. Then api.ts, derive.ts, actions.ts, operations.ts and live.ts go: changes, holds and pictures come ready.", proof: "No file below src/ has \"/api/\" in it but src/calls/. A test that compares the table with the catalogue." },
  { in: "app", step: 1, file: "src/calls/table.ts", what: "Made anew with `bun dev/operations.ts`, because operations got new names and new ones came: lessons, improvements, places, domains, copies, `connectors.look`, `projects.files`, `projects.read`.", proof: "The app's own test of the table." },
  { in: "app", step: 3, file: "src/inbox/, src/ui/", what: "Open requests in the Inbox with exactly the sentences of `asks.get`, and the ways to say yes: the window of the system, or the passkey in a browser.", proof: "A request of a program, settled by mouse and by keyboard. A stale one cannot be settled." },
  { in: "app", step: 3, file: "src/shell/, src/team/", what: "Programs by name with \"for\", what each may do and spend, and a switch that shuts each out. \"Connect an agent\" shows the one line of `daychain connect`.", proof: "Shut out in the app: the next call of the program is refused." },
  { in: "app", step: 2, file: "src/shell/Keys.tsx, new: a page Tools", what: "Keys, connectors, plugins and settings over the calls of step 2, as in docs/extend.md, section 8.", proof: "The value of a key is typed into a window of the system and never reaches the page." },
  { in: "linux", step: 10, file: "src/install.ts, src/commands/settings.ts", what: "Ask for the public https address and write it as `address`. Sign-in from outside and Claude on the web need it. Until then `factory.change_settings` sets it.", proof: "The two documents under /.well-known/ name that address." },
  { in: "root", step: 1, file: ".claude-plugin/marketplace.json, .agents/plugins/marketplace.json", what: "The contents of integrations/marketplace.json and integrations/marketplace.codex.json, so that `claude plugin marketplace add` and `codex plugin marketplace add` find the package in this repository.", proof: "Both commands in a home of their own." },
  { in: "docs", step: 1, file: "product.md", what: "Sections 5.13 and 7: `lessons.*` and `improvements.*` have the proposed names now. Signing in with the company, and showing a conversation to somebody outside, are in no catalogue: either they get a plan, or the page says that they do not come.", proof: "Read once." },
  { in: "docs", step: 4, file: "control-plane.md, desktop-client.md, the-daychain-way.md, framework.md", what: "The new calls, programs as a kind of member, and that no call exists for the app alone; that SCREEN_CALLS is made from the catalogue, and the passkey as a proof; that outside agents are members with a name and a limit, never owners; the honest limit of a program that runs in your own account.", proof: "api/test/documents.test.ts reads them too." },
]

export type NeedId = keyof typeof rows
export const needs: Record<NeedId, Need> = rows

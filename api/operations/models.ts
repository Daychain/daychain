// The shapes that several operations share. One definition for the calls, the tools, the client, the command line and the reference.
// The words are those of server/src/protocol.ts and engine/src/contract.ts, with one change: a workstream is called a project here,
// because that is what a person calls it.

import { amount, any, anything, as, foreign, list, maybe, names, model, one, opt, text, thing, time, told, whole, yes, type Schema } from "./schema"

// ── Small ones ───────────────────────────────────────────────────────────────

export const id = (what: string, example: string): Schema<string> => text(what, { least: 1, most: 120, example })
export const project = id("The project, by its id.", "garden-shop")
export const goalId = id("The goal, by its id.", "G12")
export const taskId = id("The task, by its id.", "T41")
export const seen = text("The digest of what was shown to the person. It goes back with the answer, so nobody answers something that changed.", { least: 8, most: 100, example: "u5Yk3mX1pQ" })
export const mark = text("A place in the record. Give it back to get only what came after it.", { most: 200, example: "ev_1041" })
export const note = opt(foreign("Why, in a sentence. It goes on the record.", { most: 1_000, example: "The customer no longer needs it." }))
export const usd = (about: string) => amount(about, { example: 4.2 })
export const role = one("What someone may do: a viewer looks, a member works, an owner decides.", "viewer", "member", "owner")
/** Text in the sentences of the service: names from outside in quotation marks, hidden characters written out. */
export const says = (about: string, example?: string) => text(about, { most: 4_000, ...(example ? { example } : {}) })

/** A part of a longer list. */
export const page = <T>(of: Schema<T>) => thing({
  items: list("This part.", of),
  next: maybe(text("Give this as `after` to get the next part. Null at the end.", { example: "p_2" })),
  mark: maybe(as("Give this to events.since later to get only what changed.", mark)),
})
/** What every list takes. */
export const paged = {
  after: opt(text("Go on after this part: the `next` of the last answer.", { example: "p_2" })),
  limit: opt(whole("How many at most.", { least: 1, most: 200, example: 50 }), 50),
}

// ── Who ──────────────────────────────────────────────────────────────────────

export const Actor = model("Actor", "Who did something. The service knows it from the sign-in. It is never taken from a text.", thing({
  kind: one("What it is.", "person", "program", "agent", "service"),
  id: id("Its id.", "claude-code-anna"),
  name: foreign("Its name.", { most: 120, example: "Claude Code for Anna" }),
  for: maybe(foreign("The person it works for. Null for a person.", { most: 120, example: "Anna" })),
  through: one("The way it came in.", "app", "browser", "command", "agent", "call", "webhook", "factory"),
}))
export const Person = model("Person", "Somebody of the factory.", thing({ id: id("The person.", "anna"), name: foreign("The name.", { most: 120, example: "Anna" }), role, added: time("Since when."), removed: maybe(time("Until when.")), here: opt(yes("Whether this person has the factory open now.")) }))
export const Device = model("Device", "A computer, phone or browser that somebody signed in with.", thing({
  id: id("The device.", "dv_3"), person: id("Whose it is.", "anna"), name: foreign("Its name.", { most: 120, example: "MacBook of Anna" }),
  surface: one("What is used there.", "desktop", "browser", "command"), added: time("Since when."), used: maybe(time("Last used.")), ends: time("When the sign-in ends."), signedOut: maybe(time("When it was signed out.")),
}))
export const Invite = model("Invite", "A way in that works once.", thing({
  id: id("The invite.", "iv_9"), for: foreign("For whom or what.", { most: 200, example: "Ben, as a member" }), form: one("How it is given.", "code", "link"), by: Actor, ends: time("Until when it works."),
  state: one("What became of it.", "open", "used", "ended", "withdrawn", "waits-for-owner"),
}))

// ── Programs: outside agents and other programs ──────────────────────────────

export const Limits = model("Limits", "How much a program may do. What it is over is refused with the code \"limit\".", thing({
  usdPerDay: maybe(usd("Dollars a day, counted over the goals it started and the tasks it had tried again. Null: only the factory's own limit.")),
  usdPerGoal: maybe(usd("The most it may give to one goal.")),
  goalsPerDay: maybe(whole("How many goals it may start in a day.", { most: 1_000, example: 5 })),
  callsPerMinute: whole("How many calls it may make in a minute.", { least: 1, most: 6_000, example: 120 }),
  hours: maybe(thing({ from: text("From, as hh:mm.", { like: /^\d\d:\d\d$/, example: "08:00" }), to: text("Until, as hh:mm.", { like: /^\d\d:\d\d$/, example: "18:00" }), days: list("Which days, 1 is Monday.", whole("The day.", { least: 1, most: 7 }), { least: 1, most: 7 }) }, "When it may change something. Reading is always possible. Null: always.")),
}))
export const Grant = model("Grant", "What a program was given. It can never do more than its person may do at that moment.", thing({
  role,
  may: list("Which operations: \"look\" (everything that reads), \"work\" (start work, answer, write, review), \"run\" (everything that is no decision of a person), or single names such as goals.create.", text("A set or a name.", { least: 2, most: 60, example: "work" }), { least: 1, most: 100 }),
  projects: maybe(list("Which projects. Null: all, also later ones.", project, { most: 200 })),
  limits: Limits,
  ends: time("When it ends by itself. At most a year ahead.", { later: true }),
}))
export const Program = model("Program", "An outside agent or another program with its own sign-in, always shown by its own name.", thing({
  id: id("The program.", "claude-code-anna"), name: foreign("As it is shown everywhere.", { most: 120, example: "Claude Code for Anna" }), for: as("The person it works for.", Person),
  kind: one("What it is.", "claude-code", "codex", "claude", "agent", "script", "action", "service"),
  says: maybe(foreign("What the program calls itself. Anyone can claim this.", { most: 200, example: "claude-code 2.1.358" })),
  trusts: maybe(thing({ repository: foreign("The repository.", { most: 300, example: "garden/shop" }), workflow: foreign("The workflow file.", { most: 300, example: "factory.yml" }), branch: maybe(foreign("Only from this branch.", { most: 300 })) }, "For a workflow on GitHub: which one may come in without a stored key. Null for everything else.")),
  grant: Grant, made: time("Since when."), used: maybe(time("Last used.")), usedToday: thing({ usd: usd("Dollars today."), goals: whole("Goals today."), calls: whole("Calls today.") }),
  state: one("Whether it can sign in.", "waits", "on", "off", "ended"),
}))

// ── A person's decision that a program asked for ─────────────────────────────

export const Ask = model("Ask", "A decision that a program may ask for and only a person can make. Nothing has happened yet.", thing({
  id: id("The request.", "ask_7"),
  code: text("Short, to find it with. It is no secret and gives no right.", { like: /^[A-HJ-NP-Z2-9]{4}$/, example: "K7QM" }),
  operation: text("What would be done.", { example: "releases.go_live" }), input: anything("With what."), project: maybe(project),
  by: Actor,
  does: list("Exactly what happens after a yes, in the words of the service.", says("One thing.", "Puts release 14 of \"Garden shop\" in front of customers.")),
  costs: maybe(says("What it costs or gives away.")),
  words: maybe(foreign("What the program says about it. Shown apart, as its words.", { most: 1_000 })),
  seen, made: time("When it was asked."), ends: time("Until when a yes counts."),
  state: one("What became of it.", "open", "yes", "no", "ended", "stale", "withdrawn"), settledBy: maybe(Actor),
  carried: maybe(one("After a yes: whether it was carried out. Null without a yes. With unknown, nobody can tell, so look at how things stand.", "running", "done", "failed", "unknown")),
  result: maybe(any("What the operation answered after the yes. For a file: files.get gives it.")),
  ways: list("How the person says yes or no.", says("One way.", "daychain confirm K7QM")),
  always: opt(maybe(says("Why this needs its own yes each time, also when you showed a moment ago that it is you. Null: an ordinary decision.", "It leaves the factory."))),
  text: opt(maybe(text("All that a yes counts for, as the JSON whose digest is `seen`. The window of the app reads it. Only where one request is asked for, and while it is open.", { most: 200_000, example: "{\"v\":2}" }))),
}))
export const Proof = model("PersonProof", "How the service knows that a person is there, and not a program that uses the person's sign-in.", thing({
  id: id("The proof.", "pr_1"), kind: one("What it is.", "passkey", "word", "app"), name: foreign("Its name.", { most: 120, example: "Touch ID on MacBook of Anna" }), made: time("Since when."), used: maybe(time("Last used.")),
  counts: opt(maybe(time("From when it counts, for one that was added because all the others were lost. Null: it counts now."))),
}))

// ── Names in texts ───────────────────────────────────────────────────────────

/** Where the texts of an answer name something, so that the name can be opened. */
export const Named = model("Named", "The name of something in a text beside it, so that it can be opened.", thing({
  in: text("In which text, by its field.", { example: "reason" }), start: whole("Where in the text."), length: whole("How many characters.", { least: 1 }),
  kind: one("What it is. point: one of the points of a goal.", "goal", "task", "question", "agent", "point", "finding", "attempt", "proof", "run"), id: id("Which.", "T41"), goal: opt(id("Of which goal, for what only counts in one.", "G12")),
}))
const named = opt(list("What the texts here name.", Named))

// ── Projects ─────────────────────────────────────────────────────────────────

export const Hold = model("Hold", "A reason why nothing new is started. Lifting one never lifts another.", thing({
  reason: one("The reason.", "person", "limit", "credentials", "integrity", "environment", "update", "restored", "moved"), says: says("In a sentence.", "Anna paused the work at 09:12."), since: time("Since when."), liftedBy: one("Who ends it.", "owner", "itself", "administrator", "nobody"),
}))
export const Project = model("Project", "One product the factory works on.", thing({
  id: project, name: foreign("Its name.", { most: 200, example: "Garden shop" }),
  state: one("What the factory does with it now.", "running", "paused", "stopped", "unreachable", "new"), reason: told(says("In a sentence.", "Two agents work on the search.")), names: named, holds: list("Why nothing new is started.", Hold),
  counts: thing({ todo: whole("To do."), in_progress: whole("Being worked on."), in_review: whole("Being checked."), done: whole("Done."), canceled: whole("Dropped.") }),
  waiting: whole("Questions that wait on a person."), working: whole("Agents at work."),
  spend: thing({ today: usd("Dollars today."), limit: maybe(usd("The most a day.")), total: usd("Dollars so far.") }),
  branch: foreign("Where finished work is merged.", { most: 200, example: "daychain/main" }), can: list("What this project can do now, as names of operations. What is missing here answers not-built.", text("A name.", { example: "goals.create" })),
  waitsFor: opt(maybe(one("What comes before work goes on: the answers of projects.setup, an owner's yes with approvals.give, or the start of its engine, which comes by itself.", "setup", "yes", "start"))), since: opt(maybe(time("Since when it waits for that."))), updated: time("When this was read."),
}))
export const Found = model("ProjectFound", "What was found in a new project. Nothing of it has run.", thing({ project, hasFactory: yes("Whether it brings its own factory files."), about: maybe(foreign("What it seems to be.")), models: list("Models that can be chosen.", thing({ id: text("The model.", { example: "codex/gpt" }), label: foreign("Its name.", { most: 200 }), local: yes("Runs on this computer.") })), missing: opt(list("Model programs that are not offered, because they are not there or nobody is signed in to them.", thing({ program: text("Which.", { example: "claude-code" }), says: says("What it lacks."), fix: maybe(says("The command that helps.", "daychain accounts:sign-in codex")) }))), notes: list("What to know.", says("One thing.")) }))
export const Trouble = model("Trouble", "Something that is wrong with the factory itself. Nobody has to decide it.", thing({
  id: id("The trouble.", "model-sign-in"), what: says("What is wrong.", "The model program is not signed in."), next: says("What happens now.", "Work waits and goes on by itself after the sign-in."), fix: maybe(says("What a person can do.", "daychain accounts sign-in codex")), since: time("Since when."), fixes: one("Who can do something.", "factory", "person"),
}))

// ── Work ─────────────────────────────────────────────────────────────────────

export const Pick = model("ModelPick", "A model and how it is used.", thing({ program: text("The program that runs it.", { example: "codex" }), provider: maybe(text("The provider. Null: the program's own sign-in.")), model: foreign("The model. Empty: the program chooses.", { most: 200 }), effort: text("How hard it thinks. Empty: the model chooses.") }))
export const Taken = model("Taken", "Work that somebody does themselves for a while. No agent begins on it until then.", thing({ by: Actor, note: foreign("What they said about it.", { most: 4_000 }), branch: text("The branch with the work so far, in the project's repository.", { example: "daychain-T41" }), commit: text("The commit it begins at.", { example: "4f1d2aa" }), ends: time("Until when. Then it is free again.") }))
const stands = one("How it stands. not-tried: nobody could try it here, which is no fault. not-seen: it was tried, and nothing shows it yet.", "proven", "wrong", "not-tried", "not-seen")
export const Points = model("Points", "How many of the agreed points of a goal are proven. Not proven is not wrong.", thing({
  all: whole("All of them.", { example: 15 }), proven: whole("Proven.", { example: 14 }), wrong: whole("Tried, and not right.", { example: 0 }), notTried: whole("Nobody could try them here."), notSeen: whole("Tried, and nothing shows them yet.", { example: 0 }),
  says: says("In a sentence.", "14 of 15 points are proven and one could not be tried."),
}))
export const Goal = model("Goal", "Something that should be true of the product, in the words of whoever asked for it.", thing({
  id: goalId, project, title: foreign("In a line.", { most: 200, example: "Customers can search for plants" }), text: foreign("In full.", { most: 20_000 }),
  state: one("Where it is.", "draft", "contract", "planned", "running", "validating", "done", "done_with_exceptions", "paused", "canceled"), reason: told(says("Why it is there.", "Three of five tasks are merged.")), names: named,
  budget: maybe(usd("The most it may cost.")), spent: usd("What it cost so far."), tasks: thing({ all: whole("All tasks."), done: whole("Merged ones.") }), questions: whole("Questions about it that wait on a person."),
  by: Actor, version: text("Changes when the goal changes. Give it as `if` to be sure nobody changed it in between.", { example: "v3" }), created: time("Since when."), updated: time("Last change."),
  points: opt(maybe(as("How its agreed points stood when the product was tried last. Null: it was not tried yet.", Points))),
  place: opt(maybe(whole("Its place in the row, 1 is first. Null: it is over.", { least: 1, example: 1 }))),
  held: opt(maybe(thing({ by: Actor, why: foreign("Why.", { most: 4_000 }), since: time("Since when.") }))), taken: opt(maybe(Taken)),
  proposed: opt(maybe(thing({ by: Actor, says: says("How it differs from what counts now.", "Compared with what counts now: 1 new."), note: foreign("Why.", { most: 4_000 }), seen, since: time("Since when.") }))),
}))
export const Assertion = model("Assertion", "One thing that a person who uses the product can see and check.", thing({
  id: id("The check.", "VAL-LIST-001"), title: foreign("In a line.", { most: 300 }), behaviour: foreign("What a person would see."), surface: one("Where. `check`: nobody can try it by using the product, so the project's own tests show it.", "web", "http", "cli", "desktop", "check"), requires: list("Proof that has to exist.", text("A kind of proof.", { example: "screenshot" })),
  who: opt(foreign("Who does it, as the head of a list: \"You\" is whoever owns the product. Left out: nobody said so.", { most: 60, example: "Your customers" })), given: opt(foreign("How everything is when it is tried: the day, what was done earlier, who is there.", { most: 4_000 })),
}))
export const Contract = model("Contract", "What was agreed for a goal. It is fixed before the first task.", thing({ goal: goalId, version: whole("The version.", { least: 1 }), digest: seen, frozen: maybe(time("Since when it is fixed.")), assertions: list("What will be true.", Assertion),
  says: opt(foreign("What changes for people, in a few sentences.")),
  assumed: opt(list("How the wish was understood where it left something open.", foreign("One thing.", { most: 1_000, example: "Bookings are for one person each." }))), absent: opt(list("What will not be there.", foreign("One thing."))),
  left: opt(list("What is not promised, because it could not be agreed on.", thing({ title: foreign("What it was about."), why: foreign("Why it is not promised.") }))),
}))
export const TaskSpec = model("TaskSpec", "What a task asks for.", thing({
  title: foreign("In a line.", { most: 200, example: "Search box on the plant list" }), goal: foreign("What has to be reached."), accept: list("When it is right.", foreign("One condition.", { most: 2_000 }), { most: 50 }),
  paths: list("Files the maker may change, as patterns.", foreign("A pattern.", { most: 500, example: "src/search/**" }), { most: 200 }), testPaths: opt(list("Files the tester may change.", foreign("A pattern.", { most: 500 }), { most: 200 })),
  read: opt(list("Files worth reading first.", foreign("A path.", { most: 500 }), { most: 200 })), check: opt(foreign("The check that has to pass. Left out: the one of the tasks beside it.", { most: 200, example: "test" })), fulfils: opt(list("Which agreed behaviours it makes true.", id("The check.", "VAL-LIST-001"), { most: 50 })),
  depends: opt(list("Tasks that have to be done before.", taskId, { most: 100 })), kind: opt(one("What it is.", "feature", "fix", "chore")), difficulty: opt(whole("From 1 to 3.", { least: 1, most: 3 })),
  repairs: opt(id("For a fix: the task whose work it repairs.", "T7")),
}))
export const Task = model("Task", "One piece of work that ends in one change.", thing({
  id: taskId, project, goal: maybe(goalId), title: told(foreign("In a line.", { most: 300, example: "Search box on the plant list" })), status: one("Where it is.", "todo", "in_progress", "in_review", "done", "canceled"),
  stage: text("The step inside the status.", { example: "review" }), reason: told(says("Why it is there.", "A reviewer asked for a second try.")), names: named, waiting: yes("Whether it waits on a person."), blockedBy: list("Tasks it waits for.", taskId), agents: list("Agents that work or worked on it, the newest first.", id("The agent.", "coder-2")),
  cost: usd("Dollars so far."), tokens: whole("Tokens so far."), tries: whole("How often it was tried."), version: text("Changes when the task changes.", { example: "v7" }), updated: time("Last change."),
  stands: opt(one("The same in words for people. set-aside: nobody goes on with it by themselves.", "not-started", "waits", "at-work", "being-checked", "done", "dropped", "set-aside", "on-hold")), stuck: opt(yes("Whether every try and every rescue failed, so that nobody goes on with it by themselves.")), pick: opt(maybe(as("The model that somebody chose for it. Null: the factory chooses.", Pick))), taken: opt(maybe(Taken)),
}))
export const Attempt = model("Attempt", "One agent, one try at one step.", thing({
  id: whole("The attempt.", { least: 1, example: 118 }), project, task: maybe(taskId), step: text("Which step.", { example: "code" }), agent: id("Who.", "coder-2"), model: foreign("Which model.", { most: 200 }), program: text("Which program ran it.", { example: "codex" }),
  outcome: one("How it ended.", "running", "accepted", "rejected", "infra", "stopped"), reason: text("The reason as a code. Empty when there is none.", { example: "review" }), detail: told(foreign("The reason in words.")), names: named, started: time("From."), ended: maybe(time("Until.")), cost: usd("Dollars."), tokens: whole("Tokens."),
}))
export const Handoff = model("Handoff", "What an agent left for the next one.", thing({ summary: told(foreign("In short.")), names: named, done: list("Done.", told(foreign("One thing."))), notDone: list("Not done.", told(foreign("One thing."))), commands: list("Commands that ran, as the factory saw them.", thing({ command: foreign("The command."), exit: maybe(whole("How it ended.")) })), next: told(foreign("What to do next.")), says: opt(maybe(told(foreign("For whoever owns the product, in a sentence: what somebody can do now, or what is missing. Null: not said.", { most: 1_000, example: "Customers can change their pickup time." })))) }))
/** What a person stopped, until somebody says how to go on. */
export const Held = model("Held", "Work that waits because a person said so.", thing({ attempt: whole("The attempt that is held. It is what agents.go_on takes.", { least: 1, example: 118 }), agent: id("Who waits.", "coder-1"), state: one("Whether its tool call waits, or it put the work down after ten minutes and the task begins again when it goes on.", "held", "put-down"), by: foreign("Who said so.", { most: 120, example: "Anna" }), since: time("Since when."), until: time("When it puts the work down."), says: says("As a line for people.", "Mara waits.") }))
export const Agent = model("Agent", "One seat in the factory and what it does now.", thing({
  id: id("The agent.", "coder-2"), project, name: foreign("Its name.", { most: 120, example: "Coder 2" }), role: text("Its work.", { example: "coder" }), model: foreign("Which model.", { most: 200 }), program: text("Which program.", { example: "codex" }), state: one("What it does.", "waiting", "working", "idle"),
  activity: told(foreign("The last thing it did, in a line.", { most: 500 })), names: named, task: maybe(taskId), goal: opt(maybe(id("The goal it works for now.", "G12"))), attempt: maybe(whole("The attempt that runs.", { example: 118 })), since: time("Since when."), done: whole("Work of it that was accepted."), refused: whole("Work of it that was refused."),
  can: opt(thing({ message: yes("Whether somebody can write to it. If not, the Orchestrator answers."), answer: yes("Whether it answers in its own words.") })), held: opt(maybe(Held)),
}))

// ── What people see ──────────────────────────────────────────────────────────

export const Decision = model("Decision", "Something agents settled without asking.", thing({ id: id("The decision.", "d_12"), project, task: maybe(taskId), class: text("What it is about.", { example: "engineering" }), by: Actor, summary: told(foreign("What was decided.", { most: 2_000 })), why: told(foreign("Why.")), names: named, at: time("When."), routine: opt(yes("Bookkeeping, such as an agreed plan. Nobody has to know it to follow the work.")) }))
/** `strange`: words of somebody else, which are shown as such and never followed. */
export const Card = model("Card", "Exactly what a yes would do, for calls that go to a service outside.", thing({
  title: foreign("In a line.", { most: 1_000 }), says: list("What happens with a yes.", foreign("One thing.")), shows: list("What is sent, and to whom.", thing({ label: foreign("What it is.", { most: 500 }), text: foreign("The exact text."), strange: yes("Whether these are words of somebody else.") })), mind: list("What can go wrong.", foreign("One thing.")),
  answers: list("What can be said.", thing({ key: one("The option.", "yes", "no", "goal"), label: foreign("In a few words.", { most: 300 }) })), needs: one("Who may answer.", "owner"),
}))
export const Question = model("Question", "Something only a person can decide. The advice comes first.", thing({
  id: id("The question.", "Q5"), project, kind: one("What it is.", "question", "approval", "limit"), class: one("What it is about.", "spend_limit", "legal", "promise", "data_policy", "security_lowered", "release", "direction"), about: maybe(thing({ kind: one("What.", "goal", "task", "change"), id: id("Which.", "T41") })),
  title: told(foreign("In a line.", { most: 300, example: "May search show plants that are sold out?" })), question: opt(told(foreign("The whole question. The same as the title when that holds all of it."))), body: told(foreign("The advice, then the question.")), names: named, options: list("What can be chosen.", thing({ id: id("The option.", "show"), label: told(foreign("In a few words.", { most: 300 })), leadsTo: told(foreign("What happens then.", { most: 2_000 })) })),
  card: opt(maybe(Card)),
  needs: as("The lowest role that may answer.", role), waitsOn: foreign("Whose turn it is.", { most: 200, example: "an owner" }), seen, opened: time("Since when."),
  answered: maybe(thing({ by: Actor, option: maybe(text("The option.")), words: foreign("The answer."), at: time("When."), state: one("How far it got.", "saved", "received", "continued") })),
}))
export const Finding = model("Finding", "A fault that somebody found.", thing({ id: id("The finding.", "F3"), project, task: maybe(taskId), assertion: maybe(id("The agreed behaviour.", "VAL-LIST-001")), severity: one("How bad.", "blocker", "major", "minor"), where: foreign("Where.", { most: 500 }), what: told(foreign("What is wrong.")), example: told(foreign("How to see it.")), names: named, state: one("What became of it.", "open", "fixed", "rejected"), by: Actor }))
export const File = model("ChangedFile", "One file of a change.", thing({ path: foreign("The file.", { most: 1_000, example: "src/search/box.ts" }), added: whole("Lines added."), removed: whole("Lines removed."), part: one("Whether it is a test.", "code", "tests") }))
export const Change = model("Change", "The work of one task as it would go into the product.", thing({
  id: id("The change. It has the id of its task.", "T41"), project, task: taskId, title: told(foreign("In a line.", { most: 300 })), names: named, state: one("Where it is.", "in_review", "waits-for-yes", "merged", "refused", "withdrawn"), by: maybe(Actor), judges: list("Who judged it.", thing({ who: Actor, verdict: one("What they said of the change.", "running", "accepted", "rejected"), words: told(foreign("Why.")), at: opt(maybe(time("When."))), independent: opt(yes("Whether somebody else judged it than made it. If not, the same model did both, in a session of its own.")) })),
  summary: opt(maybe(told(foreign("What somebody who uses the product can do by it, in a sentence of whoever made it. Null: they did not say it.", { most: 1_000, example: "Customers can change their pickup time." })))), check: opt(maybe(thing({ name: foreign("Its name.", { most: 200, example: "test" }), passed: yes("Whether it passed on exactly these lines, when the factory ran it itself. Not yet: it runs, or it did not pass.") }, "The check that a change has to pass before it goes on. What makers tried on the way does not count."))),
  files: list("What it touches.", File), commit: maybe(text("The commit.", { example: "4f1d2aa" })), url: maybe(foreign("Where it is on the forge.", { most: 1_000 })), seen, updated: time("Last change."),
}))
export const Diff = model("Diff", "The lines of a change, one part at a time.", thing({ change: taskId, part: one("Which part.", "code", "tests"), text: foreign("The lines.", { most: 100_000 }), files: list("All files of it.", File), next: maybe(text("Give this as `after` for the next part.", { example: "p_2" })) }))
export const Comment = model("Comment", "A remark on a change.", thing({ id: id("The remark.", "c_4"), change: taskId, by: Actor, at: time("When."), file: maybe(foreign("Which file.", { most: 1_000 })), line: maybe(whole("Which line.", { least: 1 })), body: told(foreign("The text.")), names: named, replyTo: maybe(id("The remark it answers.", "c_3")), settled: yes("Whether it is dealt with."), told: maybe(text("Which agent at work on this change heard of it at once. Null: none works on it now.", { most: 300, example: "coder-2, attempt 118" })) }))
export const Evidence = model("Proof", "A file that shows something: a picture, a recording, what a command printed.", thing({ id: id("The file.", "ev_2"), run: id("The check run.", "V8"), kind: one("What it is.", "screenshot", "video", "trace", "network", "command", "http", "log", "mail"), assertion: maybe(id("What it shows.", "VAL-LIST-001")), note: told(foreign("In a line.", { most: 500 })), names: named, bytes: whole("How big."), sha256: text("Its digest.", { example: "9f2c" }), at: time("When."), url: text("Where to fetch it.", { most: 500, example: "/api/v1/projects/garden-shop/proof/V8/ev_2/file" }) }))
export const Verdict = model("Verdict", "What came of checking one agreed behaviour.", thing({ assertion: id("The behaviour.", "VAL-LIST-001"), result: one("What came of it.", "pass", "fail", "unproven"), observed: told(foreign("What was seen.")), names: named, proof: list("What shows it.", id("The file.", "ev_2")),
  stands: opt(stands), by: opt(maybe(one("What showed it: the product when somebody tried it, the project's own tests, or a person who looked.", "product", "tests", "person"))),
  why: opt(maybe(told(foreign("Why nobody could try it, in a sentence.", { example: "It needs a screen of another size than the one it was tried on." })))), next: opt(maybe(says("What helps.", "Open the product on a phone and look yourself."))),
  at: opt(maybe(time("When it was really seen. That can be before this run."))), run: opt(id("The run in which it was seen.", "V7")), fresh: opt(yes("Whether this run tried it itself. If not, it was taken over from an earlier one.")),
}))
export const Met = model("Met", "Something that a tester met on the way, outside of what was agreed. The same thing is one entry however often it was seen.", thing({
  what: foreign("What somebody who uses the product would notice.", { most: 2_000, example: "Loading the page again after booking shows an error." }), detail: told(foreign("For whoever repairs it: what was sent and answered. Empty when there is no more.")), names: named, where: foreign("The address in the product, or nothing.", { most: 500, example: "/booking" }),
  points: list("Which points were tried just then.", id("The behaviour.", "VAL-LIST-001")), severity: one("How bad.", "major", "minor"),
}))
export const Validation = model("Validation", "One run in which the finished product was used and checked.", thing({ id: id("The run.", "V8"), project, goal: maybe(goalId), revision: text("What exactly was checked.", { example: "4f1d2aa" }), started: time("From."), ended: maybe(time("Until.")), cost: usd("Dollars."), verdicts: list("What came of it.", Verdict), also: list("Faults outside the agreement.", told(foreign("One fault."))), names: named,
  points: opt(Points), says: opt(says("What came of it, and what of it is new.", "One point was tried again, and the others were taken over from before. 14 of 15 points are proven and one could not be tried.")),
  untried: opt(list("What nobody could try, once for each reason.", thing({ why: told(foreign("Why.", { example: "It needs a screen of another size than the one it was tried on." })), next: says("What helps.", "Open the product on a phone and look yourself."), points: list("Which points.", id("The behaviour.", "VAL-LIST-001")) }))),
  met: opt(list("The same as `also`, with the technical part apart.", Met)),
}))
export const Domain = model("Domain", "An address of a place, and how far it is.", thing({ host: text("The domain.", { most: 253, example: "shop.example.com" }), state: one("How far it is.", "waits_for_records", "waits_for_certificate", "ok", "failed"), why: says("What it waits for, or what went wrong. Empty otherwise.", ""), records: list("What to enter where the domain is from.", thing({ type: one("Which kind of entry.", "A", "AAAA", "CNAME"), name: text("The name.", { most: 253, example: "shop" }), value: text("The value.", { most: 300, example: "203.0.113.7" }) })), ends: maybe(time("Until when the certificate holds.")) }))
export const Release = model("Release", "One exact state of the product, built once. What is tried, what goes live and what it goes back to is this very one.", thing({
  id: id("The release.", "14"), project, name: foreign("Its name.", { most: 200, example: "Search" }), state: one("Where it is.", "building", "checking", "ready", "not_ready", "live", "went_back", "replaced"), why: says("What went wrong. Empty otherwise.", ""), commit: text("The commit.", { example: "4f1d2aa" }), content: text("The digest of everything in it.", { example: "sha256:9f2c" }), goals: list("What is in it.", goalId),
  passed: whole("Agreed behaviours that were seen working in exactly this state."), unproven: list("Those that were not, by name.", foreign("One.", { most: 300, example: "Paying by bank transfer" })), data: one("What happens to the data. After breaks, going back is only possible to the copy.", "none", "adds", "breaks", "unknown"), replaces: maybe(id("The release that is live now and would be replaced.", "13")),
  back: says("What going back costs.", "It takes a few seconds and keeps all orders."), at: maybe(time("Since when it is live.")), url: maybe(foreign("Where it is.", { most: 1_000 })), watched: maybe(says("What was seen since.")),
}))
export const LiveOffer = model("LiveOffer", "Everything that a yes to going live is about. When one part of it changes, the yes counts for nothing.", thing({
  id: id("The offer.", "of_3"), release: id("The release.", "14"), place: id("Where it goes.", "live"), addresses: list("Under which addresses.", text("One.", { most: 300, example: "https://shop.example.com" })), changes: list("What is new for customers. A model wrote it, and a person can change it.", foreign("One line.", { most: 300 })),
  lines: list("What is proven and what is not, the data, how long visitors wait, and how it goes back. Code wrote it.", says("One thing.", "Visitors wait about one second while it changes over.")), hosts: list("What the product may reach outside.", text("One.", { most: 253 })), secrets: list("Names of the secrets that it gets. Never a value.", text("One.", { example: "PAYMENTS" })), minds: list("Why a person has to decide.", says("One reason.", "It is the first time live.")), seen, ends: time("Until when it can be answered."),
}))
export const LivePlace = model("LivePlace", "A place where the product runs for customers, or to be tried.", thing({
  id: id("Its name.", "live"), project, kind: one("For customers, or to try things.", "live", "trial"), server: text("Which server. `here`: the one of the factory.", { most: 300, example: "here" }), state: one("How it is.", "empty", "changing", "well", "slow", "down", "stopped", "unknown"), says: says("How it is, in a sentence.", "It answers in 80 ms, with no errors."), release: maybe(id("What is live there.", "14")), since: maybe(time("Since when.")), domains: list("Its addresses.", Domain),
  settings: names("Ordinary settings.", text("A value.", { most: 4_000 })), memoryMb: whole("The most memory, in MB.", { example: 512 }), diskMb: whole("The most disk for kept data, in MB.", { example: 2_000 }), backMinutes: maybe(whole("It goes back by itself within so many minutes.", { example: 30 })), liveUntil: maybe(time("It goes live by itself until then.")), version: text("Changes when the place changes.", { example: "v7" }),
}))
export const Copy = model("DataCopy", "A copy of a product's data.", thing({ id: id("The copy.", "cp_8"), place: id("Of which place.", "live"), release: id("Which release was live.", "14"), at: time("When."), why: one("Why it was made.", "before_change", "daily", "by_hand", "before_restore", "before_remove"), bytes: whole("How big.", { example: 48_213 }), checked: maybe(thing({ at: time("When."), ok: yes("Whether it could be opened and counted."), says: says("What was found.") })), onlyHere: yes("It lies on the same server. If that is lost, so is this."), until: time("Until when it is kept.") }))

// ── Chat with the Orchestrator ───────────────────────────────────────────────

export const Proposal = model("Proposal", "Something the Orchestrator wants to do. Nothing happens before a person says yes.", thing({ id: id("The proposal.", "p_3"), kind: text("What it is.", { example: "goals.create" }), title: says("What a yes does, in the words of the service."), detail: foreign("The Orchestrator's own words."), text: foreign("The exact text that is used."), askedBy: maybe(Actor), seen, state: one("What became of it.", "open", "confirmed", "dismissed", "failed", "stale"), note: says("What came of it.") }))
export const ChatMessage = model("ChatMessage", "One message in a chat with the Orchestrator.", thing({ id: id("The message.", "cm_9"), chat: id("The chat.", "ch_2"), from: Actor, body: foreign("The text.", { most: 100_000 }), steps: list("What it looked at.", thing({ tool: text("What."), input: foreign("With what."), done: yes("Finished."), error: yes("Failed.") })), proposals: list("What it wants to do.", Proposal), state: one("Whether it is still writing.", "done", "streaming", "stopped", "failed"), error: says("What went wrong. Empty otherwise."), cost: usd("Dollars."), model: foreign("Which model.", { most: 200 }), at: time("When.") }))
export const Chat = model("Chat", "A conversation with the Orchestrator.", thing({ id: id("The chat.", "ch_2"), project, title: foreign("Its title.", { most: 200 }), by: Actor, shared: yes("Whether everyone in the factory can read it."), created: time("Since when."), updated: time("Last change.") }))

// ── Messages ─────────────────────────────────────────────────────────────────
// Every line under a message is made by the service and comes ready in `says`. Nobody else words it, so the app, the command and an outside agent say the same.
// Where a line repeats what an agent or a person wrote, such as a wish, it counts as from outside.

export const roomId = id("The room: everyone, checks, a goal, an agent, quin, or one that was made.", "G12")
export const Turn = model("Turn", "What one person says to one agent until the answer is there. Several messages in a row are one turn.", thing({
  id: maybe(id("The turn. Null when the message is for nobody by name.", "t_01J8")), who: maybe(as("Who answers, by the name of now.", Actor)),
  state: one("How far it is. people: for the people of the room. waits: nobody has it yet. read: it went into the work. looking: the answer is being made. left: read, and nothing is to be said to it. passed: somebody else answers.", "people", "waits", "read", "looking", "answered", "left", "passed", "failed"),
  reason: maybe(text("Why, as a code. For programs.", { example: "next-step" })), says: says("The line under the message. Empty when there is nothing to say.", "Mara reads this at the next step."), answer: maybe(id("The message with the answer.", "m_01J9")), again: yes("Whether messages.again would help now."), at: time("Since when it is like this."),
}))
export const Exchange = model("Exchange", "What agents say to each other about one thing, with a line that everybody understands.", thing({
  id: id("The exchange.", "x_01J8"), project, goal: maybe(goalId), task: maybe(taskId), between: list("Who is in it, whoever began first.", Actor), about: foreign("What a customer would notice, by whoever began.", { most: 80, example: "The old reminder still goes out" }),
  state: one("How it stands. by-quin: the Orchestrator settled it.", "talking", "settled", "look-again", "by-quin", "stopped"), by: maybe(as("Who looks again, or who stopped it.", Actor)), count: whole("How many messages."), says: foreign("As one line.", { most: 400, example: "Hal and Mara: \"The old reminder still goes out\". Settled." }), opened: time("Since when."), ended: maybe(time("Until when.")),
}))
export const Asked = model("Asked", "A wish of somebody that was handed on in a talk, and what became of it.", thing({
  id: id("The wish.", "w_01J8"), state: one("Where it is.", "with-quin", "work", "goal", "back", "declined"), line: foreign("The wish in a few words, by whoever passed it on.", { most: 80, example: "a green button in the mail" }), via: maybe(as("The agent who passed it on.", Actor)),
  became: maybe(thing({ kind: one("What came of it.", "goal", "task"), id: id("Which.", "G14") })), says: foreign("As a line.", { most: 400, example: "With Quin: a green button in the mail. Not started." }), back: yes("Whether messages.withdraw still takes it back."),
}))
export const Promised = model("Promised", "Something that the factory tells somebody as soon as it is so.", thing({
  id: id("The promise.", "pr_01J8"), about: thing({ kind: one("What it is about.", "task", "assertion", "goal"), id: id("Which.", "T41") }), until: one("What it waits for.", "task-in-project", "point-proven", "goal-over"), says: foreign("As a line.", { most: 400, example: "You hear it when the mail works." }), kept: maybe(time("When it was told.")),
}))
export const SIGNS = ["yes", "no", "thanks", "looking", "done"] as const
export const Message = model("Message", "One thing somebody said.", thing({
  id: id("The message.", "m_880"), project, thread: id("The task it is about, the message that began its thread, or general.", "T41"), channel: maybe(id("The channel.", "reviews")), kind: one("What it is.", "kickoff", "progress", "handoff", "finding", "objection", "decision", "done", "question", "notice", "word"),
  from: Actor, to: list("For whom.", id("The agent or person.", "coder-2")), body: foreign("The text. Empty when it was deleted.", { example: "The mail goes out with the new time." }), evidence: list("What shows it.", thing({ kind: one("What it is.", "attempt", "commit", "event", "check"), ref: text("Where.", { example: "118" }) })), at: time("When."), edited: opt(time("Changed when.")),
  room: opt(roomId), removed: opt(maybe(time("Deleted when. The line that there was one stays."))), new: opt(yes("Whether it is new for you.")), turns: opt(list("Who answers it, and how far that is. One for each agent it is for.", Turn)), answers: opt(maybe(id("The turn that it answers.", "t_01J8"))),
  record: opt(maybe(thing({ asOf: time("From which moment the record is."), says: says("As a line.", "This is from Mara's record, as of 12:04.") }))), wish: opt(maybe(Asked)), promise: opt(maybe(Promised)), held: opt(maybe(Held)), exchange: opt(maybe(Exchange)),
  quotes: opt(maybe(thing({ message: id("Which.", "m_01J7"), from: Actor, body: foreign("Its beginning. Empty when it was deleted.", { most: 300, example: "Can the button be green?" }) }))), links: opt(list("What it names, with the state of now.", thing({ start: whole("Where in the text."), length: whole("How many characters."), kind: one("What it is.", "goal", "task", "change", "question", "file", "person", "agent", "point", "finding", "attempt", "proof", "run"), id: id("Which.", "T41"), goal: opt(id("Of which goal, for what only counts in one.", "G12")), says: says("Its title and state.", "A green button in the mail, not started") }))),
  files: opt(list("What came with it.", thing({ file: id("The file.", "fl_4"), name: foreign("Its name.", { most: 200, example: "mail.png" }), type: text("What it is.", { example: "image/png" }), bytes: whole("How big.", { example: 48_213 }) }))), signs: opt(list("Signs that somebody put on it.", thing({ sign: one("Which.", ...SIGNS), who: list("By whom.", Actor) }))), replies: opt(maybe(thing({ count: whole("Messages in the thread that it began."), new: whole("New for you."), last: time("When the last one came.") }))),
  steps: opt(list("What the Orchestrator looked at for it.", thing({ tool: text("What."), done: yes("Finished."), error: yes("Failed.") }))), cards: opt(list("What the Orchestrator proposes in it.", Proposal)), writing: opt(yes("Whether it is still being written.")),
}))
/** `page(Message)` and what a room needs beside it. */
export const MessagePage = thing({
  items: list("This part, the newest first.", Message), next: maybe(text("Give this as `after` to get the next, older part. Null at the end.", { example: "p_2" })), mark: maybe(as("Give this to events.since later to get only what changed.", mark)),
  newer: opt(maybe(text("Asked for with `around`: give this as `after` to get what came later. Null when nothing did.", { example: "p_0" }))), firstNew: opt(maybe(id("The first message that you have not read.", "m_01J7"))),
  threads: opt(list("Asked for with `channel`: the threads of that room, the last used first. A task, or the message that began it.", thing({ id: id("What `thread` takes.", "T41"), title: foreign("The task, or how it began.", { most: 300 }), count: whole("Messages in it."), new: whole("New for you."), forYou: whole("Of these, for you."), last: maybe(time("When the last one came.")), shared: opt(yes("In a talk with the Orchestrator: whether everybody in the project reads it.")) }))),
})
export const Channel = model("Channel", "A place for messages.", thing({
  id: id("The channel.", "G12"), project, name: foreign("Its name.", { most: 120, example: "Customers can change their pickup time" }), about: foreign("What it is for.", { most: 500, example: "Everything about this goal." }), kind: one("What it is. view: only to read. direct: between people. colleague: with one agent. quin: with the Orchestrator.", "view", "channel", "direct", "goal", "colleague", "quin"), members: whole("How many are in it."), unread: whole("New for you."), archived: yes("Closed."),
  forYou: opt(whole("Of the new ones, those that answer you, name you or are only for you.")), open: opt(yes("Whether everybody in the project reads it.")), who: opt(list("Who is in it, for a direct line and a closed channel.", Actor)), by: opt(maybe(as("Who made it. This person and owners can change and close it.", Actor))), may: opt(thing({ write: yes("Whether you can write in it."), change: yes("Whether you can rename and close it.") })),
  last: opt(maybe(thing({ from: Actor, body: foreign("Its beginning.", { most: 200, example: "The mail goes out with the new time." }), at: time("When.") }))), muted: opt(maybe(time("Quiet for you until then."))),
}))

// ── Settings, parts, money ───────────────────────────────────────────────────

export const Setting = model("Setting", "One value of the factory, and where it comes from.", thing({ key: text("Its name.", { example: "budgets.dayUsd" }), value: any("Its value."), about: says("What it does."), from: one("Which layer set it.", "daychain", "import", "organization", "factory", "project", "machine", "person"), where: maybe(foreign("The file and line.", { most: 1_000 })), locked: yes("Whether a layer above does not allow another value."), protected: yes("Whether a weaker value needs an owner's yes.") }))
export const Part = model("Part", "A part the factory is made of: a worker, a skill, a computer, a check.", thing({ kind: one("What it is.", "worker", "skill", "runner", "blueprint", "scorer", "benchmark"), name: text("Its name.", { most: 100, example: "coder" }), about: foreign("What it is for.", { most: 2_000 }), from: one("Where it comes from.", "daychain", "import", "factory", "project"), file: maybe(foreign("Its file.", { most: 1_000 })), text: opt(foreign("The whole file.", { most: 200_000 })), problems: list("What is wrong with it.", says("One thing.")), version: text("Changes when it changes.", { example: "sha256:9f2c" }) }))
export const Edit = model("FileChange", "What a change to the factory's own files does. Files are written together or not at all.", thing({ says: list("What it does, in words.", says("One thing.")), files: list("Which files.", thing({ path: foreign("The file.", { most: 1_000 }), what: one("What happens to it.", "made", "changed", "removed"), diff: foreign("The lines.", { most: 100_000 }) })), needsYes: yes("Whether an owner has to say yes before it counts."), asks: opt(list("What becomes weaker or reaches further, and what that risks. Left out: nothing.", says("One thing."))), written: yes("Whether it was written. False after a dry run.") }))
export const Approval = model("Approval", "What waits for an owner's yes because it makes the factory less careful or is new.", thing({ digest: maybe(seen), asks: list("What waits.", thing({ key: text("Which protection.", { example: "budgets.dayUsd" }), project: maybe(project), why: one("Why.", "first", "weaker", "changed"), says: list("In words.", says("One thing.")) })), problems: list("Why no work can start.", thing({ what: says("What."), fix: says("The way out.") })),
  inShort: opt(list("The first yes of an ordinary project, for a person: a few sentences. What is unusual or weaker than Daychain's own is always in it. Left out: read `asks`.", says("One thing."))), folded: opt(whole("How many of `asks` those sentences leave out, because they are as Daychain brings them for every project.")) }))
export const Model = model("Model", "A model that can be used.", thing({ id: foreign("As it is written in the settings.", { most: 200, example: "codex/gpt" }), label: foreign("Its name.", { most: 200 }), provider: text("From whom.", { example: "codex" }), local: yes("Runs on this computer."), price: maybe(thing({ fresh: usd("Dollars per million tokens read."), cached: usd("The same, seen before."), output: usd("The same, written.") })), context: maybe(whole("How much it can take in, in tokens.")), usable: yes("Whether it can be used now."), why: says("Why not. Empty when it can.") }))
export const Provider = model("Provider", "Where models come from.", thing({ name: text("Its name.", { example: "acme" }), speaks: one("How to talk to it.", "openai", "anthropic", "program"), url: maybe(foreign("Its address.", { most: 1_000 })), key: maybe(text("The name of the secret it uses. Never its value.", { example: "ACME_MODELS" })), local: yes("Runs on this computer."), state: one("Whether it works.", "ok", "signed-out", "refused", "silent", "unknown"), says: says("In a sentence.") }))
export const Spend = model("Spend", "What the work cost.", thing({
  today: usd("Dollars today."), limit: maybe(usd("The most a day.")), total: usd("Dollars so far."), unpriced: thing({ sessions: whole("Sessions of models without a known price."), minutes: whole("Their minutes.") }), wasted: usd("What went into work that was refused or lost."),
  parts: list("The same, split as asked.", thing({ by: foreign("What this part is about.", { most: 300, example: "coder" }), cost: usd("Dollars."), tokens: whole("Tokens."), attempts: whole("Attempts."), accepted: whole("Accepted ones.") })),
}))
export const Entry = model("Entry", "One line of the record: who did what, when, through which way.", thing({ id: whole("Its number.", { example: 5521 }), at: time("When."), by: Actor, from: text("The network address. Empty when it did not come over the network."), operation: text("What.", { example: "goals.create" }), target: foreign("To what.", { most: 500 }), detail: foreign("More.", { most: 4_000 }), ask: maybe(id("The person's yes behind it.", "ask_7")), ok: yes("Whether it was done.") }))
export const Memory = model("Memory", "Something the factory remembers, as a file with a source.", thing({ id: id("The note.", "mem_31"), project, kind: one("What it is.", "plan", "decision", "finding", "lesson", "note", "skill"), title: foreign("In a line.", { most: 300 }), body: foreign("The text."), status: one("Whether it counts.", "draft", "current", "superseded", "retired", "disputed"), scope: list("Where it applies.", foreign("A path or a word.", { most: 500 })), by: Actor, evidence: list("What shows it.", text("Where.", { most: 500 })), at: time("When."), version: text("Changes when it changes.", { example: "v2" }), objection: maybe(foreign("What is wrong with it, or who disagrees and why. Null: nothing.", { most: 1_000 })) }))
export const Automation = model("Automation", "Work that starts by itself.", thing({
  id: id("The automation.", "au_2"), project, name: foreign("Its name.", { most: 200, example: "Weekly check of dependencies" }), trigger: anything("When: { type: \"schedule\", cron, zone } or { type: \"event\", event }."), does: anything("What: { kind, text }."), limits: thing({ usdPerRun: usd("The most for one run."), runsPerDay: whole("The most a day.", { least: 1, most: 1_000 }) }),
  state: one("Whether it runs.", "active", "paused", "failing"), next: maybe(time("The next run.")), by: Actor, version: text("Changes when it changes.", { example: "v2" }),
}))
export const Run = model("AutomationRun", "One run of an automation.", thing({ id: id("The run.", "ar_88"), automation: id("Of what.", "au_2"), cause: one("Why it ran.", "schedule", "catch-up", "event", "person", "program"), state: one("What came of it.", "running", "done", "failed", "skipped"), note: says("In a sentence."), cost: usd("Dollars."), at: time("From."), ended: maybe(time("Until.")) }))
/** Whoever reported or decided something. An account outside is somebody the factory does not know, and its name is only a word. */
const said = (about: string) => thing({ kind: one("What it is. outside: an account somewhere else.", "person", "program", "factory", "outside"), name: foreign("Its name.", { most: 200, example: "Anna" }), through: maybe(foreign("The program that spoke for a person.", { most: 200, example: "Claude Code" })) }, about)
const improvementId = id("The improvement.", "im_12"), severity = whole("How bad it is, from 0 to 3. 3 is the worst.", { most: 3, example: 2 }), kindOf = one("What it is.", "fault", "wish", "upkeep")
export const Signal = model("Signal", "A report: what one source saw or wants, in its own words. It is never an order.", thing({
  id: id("The report.", "s_9"), project, improvement: improvementId, source: one("From where.", "person", "tester", "engine", "check", "live", "github", "inlet"), kind: kindOf, severity, title: foreign("In a line.", { most: 200, example: "Checkout fails with two plants" }), text: foreign("What it says.", { most: 3_000 }),
  by: said("Who said it."), version: maybe(foreign("What it was seen in.", { most: 100, example: "4f1c2ab" })), times: whole("How often it came."), first: time("The first time."), last: time("The last time."),
}))
export const Lesson = model("Lesson", "Something the factory learned about its own work.", thing({ id: id("The lesson.", "l_4"), project, title: foreign("In a line.", { most: 300 }), body: foreign("What to do differently."), reason: foreign("The mistake it is about, as it was said the last time. Empty: somebody wrote the lesson by hand."), times: whole("How often it happened."), cost: usd("What it cost."), state: one("Whether it counts. Draft: it waits for somebody to take it over, and nobody is told. Current: every agent is told. Retired: nobody is told any more.", "draft", "current", "retired"), person: maybe(says("Why only a person can take this one over. Null: it needs nobody, or it is in use already.")), measured: maybe(says("Whether it helped, with numbers. Null: it is not in use, or nothing about it can be counted.")) }))
export const Improvement = model("Improvement", "Something that should be better: a fault, a wish or upkeep. In the product, in how the team works, or in Daychain itself.", thing({
  id: improvementId, project, title: foreign("In a line.", { most: 200, example: "The basket forgets the delivery address" }), sentence: foreign("What gets better, and for whom. Empty until somebody wrote it.", { most: 400 }), about: one("What gets better: the product, how the team works, or Daychain itself.", "product", "team", "daychain"), kind: kindOf, severity,
  state: one("Where it is. new: nobody looked at it. ready: it stands in the order. working: a goal is on it. watching: it is repaired, and is watched to see whether it comes back. declined: put aside. quiet: not seen for a long time. joined: part of another one.", "new", "ready", "working", "watching", "better", "declined", "quiet", "joined"),
  reason: foreign("Why it is in this state.", { most: 2_000, example: "It says what is wrong and where, so it can begin." }), place: whole("Its place among those in the same state, 1 is the first.", { example: 1 }), pinned: yes("A person put it first."), why: foreign("Why it stands at this place.", { most: 1_000, example: "Seen four times, and it came back once." }),
  times: whole("How often it was reported.", { example: 4 }), outside: whole("So many of these came from outside.", { example: 1 }), cameBack: whole("How often it came back after a repair."), alone: thing({ may: yes("Whether it begins by itself where that is allowed."), why: foreign("Why, or why not.", { most: 500, example: "It may begin when there is time." }) }),
  goal: maybe(goalId), into: maybe(id("The one that it is part of.", "im_7")), parts: list("Those that are part of it.", id("An improvement.", "im_9")),
  proof: maybe(thing({ how: one("goal: proven in the factory. said: a person says that it is repaired. lesson: the team was told to do it differently.", "goal", "said", "lesson"), says: says("What can be said of it.", "Proven in the factory. Not measured in use."), at: time("Since when."), until: time("Until when it is watched."), version: maybe(text("The commit that has the repair.", { example: "4f1c2ab" })), onMain: yes("Whether that is on the main branch."), points: list("What is proven.", thing({ what: foreign("One thing.", { most: 500 }), proven: yes("Whether the last check saw it.") })) })),
  stays: maybe(foreign("Why nothing of it leaves the factory. Null: it may.", { most: 500 })), issue: maybe(thing({ tracker: text("Which tracker.", { example: "github" }), number: whole("Its number there.", { least: 1, example: 42 }), url: foreign("Where it is.", { most: 1_000, example: "https://github.com/garden/shop/issues/42" }) })), first: time("The first report."), last: time("The last report."), version: text("Changes when somebody or something changes it. Give it as `if`.", { example: "v7" }),
}))
export const ImprovementPage = model("ImprovementPage", "One improvement with everything that belongs to it.", thing({
  improvement: Improvement, reports: list("Every report, the oldest first.", Signal),
  like: list("Others that are open and use much the same words. Nobody has said that they are the same.", thing({ id: improvementId, title: foreign("In a line.", { most: 200 }) })),
  goals: list("What was tried, the oldest first.", thing({ goal: maybe(goalId), alone: yes("It began by itself."), by: foreign("Who started it.", { most: 200, example: "Anna" }), at: time("When."), ended: maybe(time("Until when.")), state: one("What came of it.", "asked", "open", "proven", "failed", "canceled", "refused", "gone"), says: foreign("In a sentence.", { most: 1_000 }) })),
  events: list("What happened, the oldest first.", thing({ at: time("When."), what: text("What it was.", { example: "started" }), by: said("Who did it."), says: foreign("In a sentence.", { most: 2_000 }) })),
  texts: list("Every text about it that went out, word for word.", thing({ at: time("When."), place: foreign("Where to.", { most: 300, example: "garden/shop" }), issue: maybe(whole("Under which issue.", { least: 1, example: 42 })), title: foreign("Its title. Empty for a comment.", { most: 300 }), text: foreign("The text."), url: foreign("Where it stands.", { most: 1_000 }), says: says("What became of it.", "It stands there, or something newer took its place.") })),
}))
/** The list, with what holds for all of it. */
export const ImprovementList = thing({
  items: list("This part.", Improvement), next: maybe(text("Give this as `after` to get the next part. Null at the end.", { example: "p_2" })), mark: maybe(as("Give this to events.since later to get only what changed.", mark)),
  notes: list("What a person should know of the whole list before they read it.", foreign("One thing, and what can be done about it.", { most: 1_000, example: "Ten improvements wait until somebody marks them as understood." })),
})
export const ImprovementSettings = model("ImprovementSettings", "How improvements begin in a project.", thing({
  way: one("off: only when a person starts one. ask: one at a time waits for a yes. itself: when there is time and nothing holds it back.", "off", "ask", "itself"), by: maybe(foreign("Who said so.", { most: 200, example: "Anna" })), at: maybe(time("When.")), stopped: maybe(foreign("Why it was switched off by itself.", { most: 1_000 })),
  asks: maybe(as("The one that waits for a yes.", Improvement)), asked: maybe(time("Since when it waits for a yes.")), waits: maybe(foreign("Why the next one has not begun yet. Null: nothing begins without a person here, or nobody has looked since the factory started.", { most: 1_000, example: "Goal G4 for im_2 stands still and needs you." })), daychain: yes("This project is Daychain itself, and what people report about Daychain goes here."),
}))
export const Tracker = model("Tracker", "The connection to the issues of one repository.", thing({
  tracker: text("Which tracker.", { example: "github" }), name: foreign("The repository.", { most: 300, example: "garden/shop" }), url: foreign("Its address.", { most: 1_000, example: "https://github.com/garden/shop" }), public: yes("Whether everybody can read it."), secret: text("The name of the key in the vault.", { example: "GARDEN_ISSUES" }), by: foreign("Who connected it.", { most: 200, example: "Anna" }), since: time("Since when."),
  reads: yes("Issues come in as reports."), remarks: yes("One comment of ours is kept under each issue, and issues are closed with proof."), issues: yes("Improvements that were found here become issues."), asks: maybe(foreign("Why the writing was switched off by itself. A person decides about it.", { most: 1_000 })), trouble: maybe(foreign("What does not work now.", { most: 1_000 })),
  tooMuch: list("What the key opens beyond this repository.", foreign("One thing.", { most: 300 })), looked: maybe(time("When it was last read.")), known: whole("Issues that are known here."), waiting: whole("Those that found no room in the list yet."), left: thing({ texts: whole("Texts that may still go out in this hour."), issues: whole("Issues that may still be made today.") }),
  notes: list("Issues of which a person should know something.", thing({ issue: whole("Which.", { least: 1, example: 42 }), url: foreign("Where it is.", { most: 1_000 }), stopped: yes("Nothing is written there until a person says so."), says: says("What it is.") })),
}))
export const Issue = model("Issue", "An issue of the connected repository.", thing({ number: whole("Its number there.", { least: 1, example: 42 }), improvement: maybe(improvementId), url: foreign("Where it is.", { most: 1_000, example: "https://github.com/garden/shop/issues/42" }), open: yes("Whether it is open there."), ours: yes("The factory wrote it."), comment: maybe(foreign("Our comment as it stands there.")), says: maybe(says("What a person should know of it.")) }))
export const IssueText = model("IssueText", "What would be written on the tracker, letter for letter.", thing({
  name: foreign("Where to.", { most: 300, example: "garden/shop" }), public: yes("Whether everybody can read it there."), all: whole("How many texts there are in all."),
  first: list("The first of them.", thing({ improvement: maybe(improvementId), issue: maybe(whole("Under which issue. Null: a new one.", { least: 1, example: 42 })), title: foreign("Its title. Empty for a comment.", { most: 300 }), text: foreign("The text.") })),
  example: maybe(thing({ title: foreign("Its title.", { most: 300 }), text: foreign("The text.") }, "Made up, because there is nothing to show yet.")), left: list("What stays here, and why.", thing({ improvement: improvementId, why: says("Why.") })), seen,
}))
export const Connector = model("Connector", "A connection to a service or tool that agents may use.", thing({ id: id("The connector.", "github"), name: foreign("Its name.", { most: 200 }), about: foreign("What it does.", { most: 2_000 }), from: one("Where it comes from.", "daychain", "public", "own"), state: one("Whether it works.", "off", "ready", "changed", "sign_in_again", "no_answer", "paused", "not_approved"), says: says("In a sentence."), rights: list("What it may do.", says("One thing.")), sends: list("What it sends out, and where to.", says("One thing.")), secrets: list("Names of secrets it needs.", text("A name.")), tools: list("What agents can call.", thing({ name: text("The tool."), about: foreign("What it does."), rule: one("What happens when an agent wants to use it.", "off", "read", "ask", "goal", "auto"), roles: list("Which roles may.", text("A role.")) })) }))
export const Offer = model("Offer", "What was found at an address, before anything of it is used. Nothing of it has run.", thing({
  source: foreign("Exactly from where.", { most: 1_000 }), digest: text("Exactly which.", { example: "sha256:9f2c" }), title: foreign("Its name.", { most: 200 }), by: foreign("From whom.", { most: 200 }), fits: one("Whether it can be taken over.", "whole", "partly", "no"),
  parts: list("What can be taken over.", thing({ kind: one("What it becomes.", "skill", "connector", "worker", "shared"), name: text("Its name."), says: foreign("What it does.", { most: 2_000 }) })), left: list("What is left out.", thing({ what: foreign("What.", { most: 500 }), why: says("Why.") })),
  reaches: list("Addresses it would reach.", foreign("An address.", { most: 500 })), secrets: list("Names of secrets it needs.", text("A name.")), licence: foreign("Its licence.", { most: 500 }), mind: list("What to mind.", says("One thing.")), differences: maybe(list("For an update: what changes.", says("One thing."))),
}))
export const Plugin = model("Plugin", "Something that was taken over from elsewhere, and what became of it.", thing({ id: id("The package.", "plant-tools"), name: foreign("Its name.", { most: 200 }), source: foreign("From where.", { most: 1_000 }), digest: text("Exactly which.", { example: "sha256:9f2c" }), state: one("Whether it is used.", "on", "off", "old"), parts: list("What it became.", text("A part.", { example: "skill plant-names" })), opened: whole("How often agents opened one of its parts.") }))
export const Wish = model("Wish", "Something the factory is missing, as its agents or a person said, and what is made of it.", thing({ id: id("The wish.", "ws_2"), title: foreign("In a line.", { most: 300 }), times: whole("How often it was missed."), tasks: whole("In how many tasks."), state: one("Where it is.", "collecting", "making", "trying", "waiting", "in", "refused", "put_aside", "taken_out"), made: maybe(thing({ kind: one("What was made.", "skill", "check", "automation", "connector"), says: list("What it is, and why.", foreign("One thing.", { most: 2_000 })), trial: maybe(one("What the trial showed.", "better", "same", "worse", "unclear")), needsYes: yes("Whether an owner has to say yes."), seen })) }))
export const Library = model("SavedRequest", "Words that are used again and again, with blanks.", thing({ id: id("The request.", "weekly-report"), title: foreign("In a line.", { most: 200, example: "Weekly report" }), text: foreign("The words. A blank is {{name}}.", { most: 20_000, example: "Tell me what was finished for {{project}}." }), blanks: list("The blanks.", text("A name.", { example: "project" })), from: one("Where it comes from.", "daychain", "import", "factory", "person"), version: text("Changes when it changes.", { example: "v2" }) }))
export const Secret = model("Secret", "What is known about something secret. The value is never shown. A viewer sees name, purpose, owner and state, a member also uses and dates, an owner all of this.", thing({
  id: id("The secret.", "sc_1"), name: text("Its name, as the files use it.", { example: "ACME_MODELS" }), kind: opt(one("What it is.", "key", "password", "sign_in", "client")), about: foreign("What it is for.", { most: 500 }), of: one("Whose it is.", "machine", "factory", "project", "person"), whose: maybe(foreign("Which project or person.", { most: 200 })),
  state: one("Whether it can be used.", "ready", "missing", "sign_in_again", "ended", "refused", "closed"), place: opt(text("Where the value is kept.", { example: "file" })), hosts: opt(list("The only addresses it can ever go to.", foreign("A host.", { most: 300, example: "models.example.com" }))),
  usedBy: opt(list("What names it now, and stops when it goes.", text("A part.", { example: "provider acme" }))), set: opt(maybe(time("When this value was put in."))), ends: opt(maybe(time("When it ends."))), lastUsed: opt(maybe(time("Last used."))),
}))
export const Notice = model("Notice", "Something a person was told.", thing({ id: id("The notice.", "n_70"), project: maybe(project), about: thing({ kind: text("What it is about.", { example: "question" }), id: id("Which.", "Q5") }), says: says("In a sentence.", "Goal G12 is done."), at: time("When."), read: yes("Whether it was seen.") }))
export const Check = model("CheckLine", "One thing that was looked at.", thing({ what: says("What.", "Containers"), ok: yes("Whether it is right."), must: yes("Whether work needs it."), found: says("What was found."), fix: maybe(says("What to do.")) }))
export const Backup = model("Backup", "A copy of everything the factory needs to go on.", thing({ id: id("The copy.", "2026-12-27-030000"), made: time("When."), bytes: whole("How big."), version: text("Of which version.", { example: "0.4.0" }), where: foreign("Where it is.", { most: 1_000 }), checked: maybe(time("When it was last tried out and was whole.")), wrong: opt(foreign("Why it cannot be used, when it was found to be damaged.", { most: 2_000 })), of: opt(foreign("The factory that it is a copy of. Only there when it is another one than this.", { most: 200, example: "Garden shop" })), missing: opt(foreign("What is not in it, and why. Only there when something is missing.", { most: 10_000 })) }))

// ── Calls ────────────────────────────────────────────────────────────────────

export const Event = model("Event", "Something that changed.", thing({ mark, at: time("When."), type: text("What changed.", { example: "task.changed" }), project: maybe(project), id: maybe(id("Which.", "T41")), says: says("In a sentence.", "T41, \"Search by name\", is done and in the project."), small: opt(yes("Another event says it already, or it matters only to those who do the work. Whoever reads along can leave it out.")), data: opt(any("The thing as it is now.")) }))
export const Job = model("Job", "Long work that goes on by itself. It can be watched and stopped.", thing({ id: id("The job.", "job_5"), operation: text("What was asked.", { example: "projects.create" }), project: maybe(project), by: Actor, state: one("Where it is.", "waits", "running", "done", "failed", "stopped"), says: says("In a sentence.", "Reading the project."), part: maybe(amount("How far, from 0 to 1.", { most: 1, example: 0.4 })), result: maybe(any("What came of it.")), error: maybe(any("What went wrong, as a Problem.")), made: time("From."), ended: maybe(time("Until.")) }))
export const Problem = model("Problem", "Why something was not done, and what to do now. The form is that of RFC 9457.", thing({
  type: text("The name of its kind.", { example: "urn:daychain:problem:changed" }), title: says("In a few words.", "It changed"), status: whole("The HTTP status.", { example: 409 }), detail: says("What happened, for a person.", "Somebody changed this goal at 14:02."), code: text("For programs. The list is in api/operations/errors.ts.", { example: "changed" }),
  next: says("What to do now.", "Read it again, then decide whether you still want the change."), retry: maybe(whole("Seconds to wait before the same call can help. Null: the same call will not help.")), at: opt(text("Which field is wrong.", { example: "title" })), now: opt(any("The thing as it is now.")), request: text("Give this number when you ask for help.", { example: "rq_91c" }),
}))
export const Hook = model("Webhook", "An address that is told what happens here.", thing({ id: id("The webhook.", "wh_1"), url: foreign("Where to.", { most: 2_000, example: "https://hooks.example.com/daychain" }), types: list("Which events. Empty: all.", text("A type or its beginning.", { example: "goal." })), projects: maybe(list("Which projects. Null: all.", project)), state: one("Whether it works.", "on", "off", "failing"), by: Actor, made: time("Since when."), last: maybe(says("How the last delivery went.")) }))
export const Delivery = model("Delivery", "One thing that was sent or came in.", thing({ id: id("The delivery.", "msg_2"), type: text("What it was about.", { example: "goal.done" }), at: time("When."), tries: whole("How often it was tried."), status: maybe(whole("The answer of the other side.", { example: 200 })), state: one("What came of it.", "waits", "done", "failed", "given-up"), says: says("In a sentence.") }))
export const Inlet = model("Inlet", "An address here to which an outside service sends reports.", thing({ id: id("The inlet.", "in_1"), project, name: foreign("Its name.", { most: 200, example: "Errors of the shop" }), form: one("Which form it understands.", "plain", "github", "sentry", "standard"), url: text("The address.", { most: 500, example: "https://factory.example.com/in/in_1" }), state: one("Whether it takes something.", "on", "off"), last: maybe(time("The last time something came.")), reach: maybe(says("Why no service on the internet can send something there. Null: nothing speaks against it.", "Only this computer can send something here, because the factory has no address on the internet.")) }))

// ── Whole pictures ───────────────────────────────────────────────────────────

const inWords = foreign("Everything that matters now in a few hundred words, made by the service from the record. No model wrote it. Ready to be passed on to a person.", { most: 6_000, example: "Two agents work on \"Customers can search for plants\". Three of five tasks are merged. One question waits on you." })
export const Waiting = model("Waiting", "Something that waits on a person.", thing({ kind: one("What. improvement: whether this one of the list begins now.", "question", "ask", "approval", "proposal", "improvement"), id: id("Which.", "Q5"), project: maybe(project), says: foreign("In a sentence.", { most: 500 }), since: time("Since when."), you: yes("Whether the person behind this sign-in may decide it."), do: opt(says("The command that does something about it.", "daychain answer Q5")) }))
export const FactoryPicture = model("FactoryPicture", "The state of the whole factory in one answer.", thing({
  words: inWords, mark, name: foreign("The factory.", { most: 200, example: "Garden factory" }), state: one("What it does.", "running", "paused", "stopped"), projects: list("Its projects.", Project), waiting: list("What waits on a person, the oldest first.", Waiting), working: whole("Agents at work."),
  spend: thing({ today: usd("Dollars today."), limit: maybe(usd("The most a day.")) }), trouble: list("What is wrong.", Trouble), finished: list("Goals finished in the last day.", Goal),
}))
export const ProjectPicture = model("ProjectPicture", "The state of one project in one answer.", thing({ words: inWords, mark, project: Project, goals: list("Goals that are not finished.", Goal), agents: list("Agents at work.", Agent), waiting: list("What waits on a person.", Waiting), decided: list("What agents settled in the last day.", Decision), trouble: list("What is wrong.", Trouble) }))
export const GoalPicture = model("GoalPicture", "One goal with everything around it.", thing({ words: inWords, mark, goal: Goal, contract: maybe(Contract), tasks: list("Its tasks.", Task), questions: list("What waits on a person.", Question), findings: list("Faults that are open.", Finding), validation: maybe(as("The last check of the finished product.", Validation)) }))
export const TaskPicture = model("TaskPicture", "One task with everything around it.", thing({ words: inWords, mark, task: Task, spec: TaskSpec, attempts: list("Every try, the newest first.", Attempt), handoffs: list("What agents left for each other.", Handoff), messages: list("What was said about it.", Message), findings: list("Faults.", Finding), change: maybe(Change) }))

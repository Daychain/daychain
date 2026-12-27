// The map of all settings: one entry for each, with the words that people read,
// where it is kept, who may change it and what the change does. The command, the
// app, the interface for outside agents and docs are made from this list, so none
// of them has words or rules of its own. Data and its types, and one function that
// finds the entry of a key. extend/test/settings.test.ts holds it against the
// resolver, so a setting that is missing here or is wrong here fails a test.
//
// Where a value comes from is not here: Resolution.settings of factory/ says it for
// each value, with the file, the line and what it replaced.

import type { ProtectionKey, Value } from "../factory/src/contract"

// ── Types ────────────────────────────────────────────────────────────────────

export type Page = "money" | "models" | "team" | "protection" | "project" | "tools" | "keys" | "automations" | "alerts" | "people" | "machine" | "look" | "organization"

/** In this order in the app. "organization" is shown only when this machine requires an import. */
export const pages: Record<Page, { title: string; says: string }> = {
  money: { title: "Money", says: "What the factory may spend, and how long it keeps trying." },
  models: { title: "Models", says: "Which models do the work, which ones judge it, and where they come from." },
  team: { title: "Team", says: "Who works here, what they are told and what they know." },
  protection: { title: "Protection", says: "What you decide yourself, and what no agent may touch." },
  project: { title: "Project", says: "Where the code is, how it is tested and the computer it runs in." },
  tools: { title: "Tools", says: "Other services that agents may look things up in or change." },
  keys: { title: "Keys", says: "Passwords and keys. You see that they are there, never what they are." },
  automations: { title: "Automations", says: "Work that starts by itself." },
  alerts: { title: "Alerts", says: "What you are told, and where." },
  people: { title: "People", says: "Who may come in, and what each of them may do." },
  machine: { title: "This machine", says: "The service on this computer. It is the same for every factory here." },
  look: { title: "Look", says: "Only for you, on this device." },
  organization: { title: "Organization", says: "What your organization has fixed. It can be read here and not changed." },
}

/** What it can hold, which is also the field that the app shows. `none` is what an empty value means, in words; left out, it cannot be empty. */
export type Holds =
  | { is: "dollars" | "minutes" | "days" | "megabytes" | "percent" | "number"; least: number; most?: number; none?: string }
  | { is: "choice"; options: Record<string, string> }
  | { is: "switch" }
  | { is: "text"; long?: true; none?: string }
  | { is: "color" | "picture" | "address" | "model" | "folder" | "command"; none?: string }
  | { is: "list"; of: "path" | "host" | "name" | "command" | "model" | "word"; none: string }
  /** Has a screen of its own, because one field is not enough. `screen` says which. */
  | { is: "screen"; screen: string }

/**
 * Where it is written.
 * - factory: factory.yaml, or settings/<name>.yaml of a shared source. `at` is the path in it.
 * - repository: an entry of `repositories`. runner, worker, blueprint, skill: their own files.
 * - lock: daychain.lock.json. Only the command writes it.
 * - policy, models, places, choices: files in the state folder of this machine. The last one holds what the owner set with one click.
 * - service: config.json of the service. record: its database.
 * - vault: see vault/contract.ts. device: only in this app or terminal.
 * - program: fixed in Daychain.
 */
export type Lives = { in: "factory" | "repository" | "runner" | "worker" | "blueprint" | "skill" | "lock" | "policy" | "models" | "places" | "choices" | "service" | "record" | "vault" | "device" | "program"; at: string }

/** owner and member: of the factory. machine: whoever owns this computer or server. self: each person for themselves. nobody: it is only shown. */
export type Who = "owner" | "member" | "machine" | "self" | "nobody"

export type Setting = {
  /** As in Setting.key of factory/src/contract.ts. Parts in <> stand for a name. <project> is "owner/name". */
  key: string
  page: Page
  title: string
  /** What it is, in one plain sentence. */
  says: string
  /** What happens when it is changed. */
  does: string
  holds: Holds
  /** What counts when nobody says anything. Null: nothing is set. */
  standard: Value
  lives: Lives
  who: Who
  /** A weaker value waits for the owner's yes under this protection. Several: which one depends on the worker, the step or the list. Null: it never asks. */
  guard: ProtectionKey | readonly ProtectionKey[] | null
  /** True: the owner can set it with one click, without a change of files (choose() of factory/). */
  quick?: true
  /**
   * - followed: it works.
   * - partly: it works, with the limit that `but` names.
   * - read: it is read and checked, and nothing follows it yet.
   * - new: it does not exist yet. docs/extend.md says who builds it.
   */
  state: "followed" | "partly" | "read" | "new"
  but?: string
  /** When a change counts. */
  from: "now" | "next session" | "next task" | "restart" | "after your yes"
  /** More words to find it by, as people would say it. */
  words: string
}

// ── The map ──────────────────────────────────────────────────────────────────

const yours = { ask: "Ask me", auto: "Go on without asking" }

export const settings: readonly Setting[] = [
  // ── Money ──
  {
    key: "budgets.dayUsd", page: "money", title: "Spending per day", says: "The most that models may cost in one day.",
    does: "When it is reached, nothing new starts until midnight.", holds: { is: "dollars", least: 0 }, standard: 20,
    lives: { in: "factory", at: "x-daychain.budgets.dayUsd" }, who: "owner", guard: "budgets.dayUsd", quick: true, state: "followed", from: "now", words: "budget limit cap cost price daily money",
  },
  {
    key: "budgets.dayMinutes", page: "money", title: "Time per day for models without a price", says: "How many minutes a day models may work when nobody knows what they cost.",
    does: "When it is reached, these models stop until midnight. Others go on.", holds: { is: "minutes", least: 0, most: 100_000, none: "No limit" }, standard: 480,
    lives: { in: "factory", at: "x-daychain.budgets.dayMinutes" }, who: "owner", guard: "budgets.dayMinutes", state: "followed", from: "next session", words: "budget limit subscription local free unpriced time",
  },
  {
    key: "budgets.goalUsd", page: "money", title: "Spending per goal", says: "What a goal may cost when you give it no budget of its own.",
    does: "New goals start with this amount.", holds: { is: "dollars", least: 0 }, standard: 10,
    lives: { in: "factory", at: "x-daychain.budgets.goalUsd" }, who: "owner", guard: null, state: "followed", from: "next task", words: "budget limit cost request feature",
  },
  {
    key: "budgets.taskUsd", page: "money", title: "Spending per task", says: "What one task may cost, with all its tries.",
    does: "A task that reaches it stops and waits for you.", holds: { is: "dollars", least: 0 }, standard: 2,
    lives: { in: "factory", at: "x-daychain.budgets.taskUsd" }, who: "owner", guard: null, state: "followed", from: "next session", words: "budget limit cost",
  },
  {
    key: "budgets.extendUsd", page: "money", title: "Spending on improving itself", says: "What the factory may spend in a day on making and trying new skills for itself. It is part of the spending per day.",
    does: "At 0 it only collects what is missing and makes nothing by itself.", holds: { is: "dollars", least: 0 }, standard: 2,
    lives: { in: "factory", at: "x-daychain.budgets.extendUsd" }, who: "owner", guard: "budgets.extendUsd", quick: true, state: "followed", from: "now", words: "budget learn skills toolmaker self",
  },
  {
    key: "budgets.attemptMinutes", page: "money", title: "Time per try", says: "How long an agent may work on one try.",
    does: "After this the session is ended, and what is there is kept for the next one.", holds: { is: "minutes", least: 1 }, standard: 30,
    lives: { in: "factory", at: "x-daychain.budgets.attemptMinutes" }, who: "owner", guard: null, state: "followed", from: "next session", words: "timeout limit duration session",
  },
  {
    key: "budgets.attemptTurns", page: "money", title: "Steps per try", says: "How many times an agent may go back and forth with its tools in one try.",
    does: "After this the session is ended.", holds: { is: "number", least: 1 }, standard: 80,
    lives: { in: "factory", at: "x-daychain.budgets.attemptTurns" }, who: "owner", guard: null, state: "followed", from: "next session", words: "turns limit session",
  },
  {
    key: "limits.slots", page: "money", title: "Agents at the same time", says: "How many agents may work side by side.",
    does: "More is faster, spends faster and needs more memory.", holds: { is: "number", least: 1, most: 64 }, standard: 2,
    lives: { in: "factory", at: "x-daychain.limits.slots" }, who: "owner", guard: null, state: "followed", from: "now", words: "parallel concurrency slots workers speed",
  },
  {
    key: "limits.attemptsPerModel", page: "money", title: "Tries per model", says: "How often a model may try the same task before a stronger one takes over.",
    does: "Fewer tries reach the stronger and more expensive model sooner.", holds: { is: "number", least: 1 }, standard: 3,
    lives: { in: "factory", at: "x-daychain.limits.attemptsPerModel" }, who: "owner", guard: null, state: "followed", from: "next task", words: "retry attempts",
  },
  {
    key: "limits.fixRounds", page: "money", title: "Rounds of repairs", says: "How often the factory repairs the same fault that was found after the work was finished.",
    does: "After this it looks for another way.", holds: { is: "number", least: 0 }, standard: 3,
    lives: { in: "factory", at: "x-daychain.limits.fixRounds" }, who: "owner", guard: null, state: "followed", from: "next task", words: "retry fix repair bug",
  },
  {
    key: "limits.rescueRounds", page: "money", title: "Other ways to try", says: "How often a fresh agent looks for another way when a task is stuck.",
    does: "After this the task waits for you.", holds: { is: "number", least: 0 }, standard: 2,
    lives: { in: "factory", at: "x-daychain.limits.rescueRounds" }, who: "owner", guard: null, state: "followed", from: "next task", words: "retry rescue stuck",
  },

  // ── Models ──
  {
    key: "workers/<worker>/model", page: "models", title: "Model of this worker", says: "The model this agent starts with.",
    does: "Its next session uses the new model. Work that is running is finished with the old one.", holds: { is: "model" }, standard: null,
    lives: { in: "worker", at: "model" }, who: "owner", guard: ["harnesses", "judges.models", "providers"], state: "followed", from: "next session", words: "llm ai claude gpt sonnet opus codex deepseek qwen program",
  },
  {
    key: "workers/<worker>/ladder", page: "models", title: "Stronger models for hard work", says: "Models that take over when the first one does not manage, the next one first.",
    does: "Without any, the first model keeps the work until it is stuck.", holds: { is: "list", of: "model", none: "No others" }, standard: [],
    lives: { in: "worker", at: "x-daychain.ladder" }, who: "owner", guard: ["harnesses", "judges.models", "providers"], state: "followed", from: "next task", words: "fallback escalation stronger",
  },
  {
    key: "judges", page: "models", title: "Who judges the work", says: "Whether the model that did the work may also judge it.",
    does: "With the same model, mistakes are overlooked more easily.", holds: { is: "choice", options: { "other-model": "Always another model", "same-model": "The same model is fine, in a fresh start" } }, standard: "other-model",
    lives: { in: "factory", at: "x-daychain.judges" }, who: "owner", guard: "judges", state: "followed", from: "next session", words: "review reviewer signer independent check",
  },
  {
    key: "providers.<name>", page: "models", title: "Model service", says: "An address that serves models, and the name of the key it needs.",
    does: "Your source code is sent there as soon as an agent uses one of its models.", holds: { is: "screen", screen: "model services" }, standard: null,
    lives: { in: "factory", at: "x-daychain.providers.<name>" }, who: "owner", guard: "providers", state: "followed", from: "after your yes", words: "provider api openai anthropic ollama gateway endpoint url",
  },
  {
    key: "models.<model>", page: "models", title: "Facts about a model", says: "How much a model can take in, and what it costs, when its service does not say so.",
    does: "With a price, the spending limits hold for it. Without one, its time is limited.", holds: { is: "screen", screen: "model facts" }, standard: null,
    lives: { in: "factory", at: "x-daychain.models.<model>" }, who: "owner", guard: "prices", state: "followed", from: "after your yes", words: "price cost context tokens size",
  },
  {
    key: "machine.models.<name>", page: "models", title: "What a short name means here", says: "The model that a name such as \"sonnet\" stands for on this machine.",
    does: "Every factory here that uses the name gets the new model.", holds: { is: "model" }, standard: null,
    lives: { in: "models", at: "names.<name>" }, who: "machine", guard: "harnesses", state: "partly", but: "The function is there, the command for it is not.", from: "after your yes", words: "alias name model",
  },
  {
    key: "routing.threshold", page: "models", title: "When a cheaper model is good enough", says: "How sure the factory must be that a cheaper model will manage, from 0 to 1.",
    does: "Higher means stronger models sooner, at a higher cost.", holds: { is: "number", least: 0, most: 1 }, standard: 0.7,
    lives: { in: "factory", at: "x-daychain.routing.threshold" }, who: "owner", guard: null, state: "followed", from: "next session", words: "router cheap quality",
  },
  {
    key: "routing.minSamples", page: "models", title: "Work seen before it believes its numbers", says: "How many tasks of a model it needs to have seen before it goes by the results.",
    does: "Until then it goes by what is known about the model in general.", holds: { is: "number", least: 0 }, standard: 20,
    lives: { in: "factory", at: "x-daychain.routing.minSamples" }, who: "owner", guard: null, state: "followed", from: "next session", words: "router measure statistics",
  },
  {
    key: "routing.explore", page: "models", title: "How often another model gets a chance", says: "The share of tasks in which it tries a model it knows little about, from 0 to 1.",
    does: "At 0 it never tries anything new and learns nothing about other models.", holds: { is: "number", least: 0, most: 1 }, standard: 0.1,
    lives: { in: "factory", at: "x-daychain.routing.explore" }, who: "owner", guard: null, state: "followed", from: "next session", words: "router explore try",
  },
  {
    key: "service.orchestrator", page: "models", title: "Model that you talk to", says: "The model behind the chat with the factory.",
    does: "New messages are answered by the new one.", holds: { is: "model", none: "No chat" }, standard: { provider: "claude", model: "sonnet" },
    lives: { in: "service", at: "orchestrator" }, who: "machine", guard: null, state: "partly", but: "It is set for the whole machine. It should be the foreman of each factory.", from: "restart", words: "chat orchestrator foreman assistant",
  },

  // ── Team ──
  {
    key: "name", page: "team", title: "Name of the factory", says: "What the factory is called, everywhere.",
    does: "Only the name changes.", holds: { is: "text" }, standard: null,
    lives: { in: "factory", at: "name" }, who: "owner", guard: null, state: "followed", from: "now", words: "title rename",
  },
  {
    key: "description", page: "team", title: "What this factory is for", says: "One sentence about it, for people.",
    does: "Only the text changes.", holds: { is: "text", none: "Nothing is written" }, standard: null,
    lives: { in: "factory", at: "description" }, who: "owner", guard: null, state: "followed", from: "now", words: "about purpose",
  },
  {
    key: "manner", page: "team", title: "How the team speaks", says: "One or two sentences on tone and language.",
    does: "Agents write to you in this way.", holds: { is: "text", long: true, none: "As they are" }, standard: null,
    lives: { in: "factory", at: "x-daychain.manner" }, who: "owner", guard: "judging", state: "followed", from: "after your yes", words: "language tone voice english style",
  },
  {
    key: "language", page: "team", title: "Language of the team", says: "What agents write to each other in, for example de or pt-BR.",
    does: "Agents that start from then on write in it. You are always answered in your own language.", holds: { is: "text", none: "The language of your first wish" }, standard: null,
    lives: { in: "factory", at: "x-daychain.language" }, who: "owner", guard: null, state: "partly", but: "Not every message between agents goes by it yet.", from: "next session", words: "language english german dutch chinese translate speak write locale",
  },
  {
    key: "talk.between", page: "team", title: "Agents talk with each other", says: "Whether agents ask each other while they work.",
    does: "Off, they write to each other only when work is sent back.", holds: { is: "switch" }, standard: true,
    lives: { in: "factory", at: "x-daychain.talk.between" }, who: "owner", guard: null, state: "partly", but: "Not every talk between agents goes by it yet.", from: "next session", words: "talk chat colleagues messages",
  },
  {
    key: "talk.names", page: "team", title: "Names or roles", says: "Whether you see agents by a first name or by what they do.",
    does: "Only the names change.", holds: { is: "choice", options: { people: "First names", roles: "What they do" } }, standard: "people",
    lives: { in: "factory", at: "x-daychain.talk.names" }, who: "owner", guard: null, state: "partly", but: "Messages go by it. Other places still show first names.", from: "next session", words: "names people roles colleagues",
  },
  {
    key: "talk.voices", page: "team", title: "A voice of their own", says: "Whether each agent sounds a little different.",
    does: "Off, everybody speaks plainly.", holds: { is: "switch" }, standard: true,
    lives: { in: "factory", at: "x-daychain.talk.voices" }, who: "owner", guard: null, state: "partly", but: "Not every message goes by it yet.", from: "next session", words: "voice character tone personality",
  },
  {
    key: "talk.model", page: "models", title: "Model for talking", says: "One model for all that agents say to you and to each other.",
    does: "Without one, each talks with the model it works with. It has to come from where another agent has its own.", holds: { is: "model", none: "Each with its own" }, standard: null,
    lives: { in: "factory", at: "x-daychain.talk.model" }, who: "owner", guard: null, state: "partly", but: "Not every message goes by it yet.", from: "next session", words: "talk chat answer cheap model",
  },
  {
    key: "talk.usdPerDay", page: "money", title: "Talking per day", says: "The most that talking with agents may cost in one day. It is part of the spending per day.",
    does: "When it is reached, agents answer again the next day.", holds: { is: "dollars", least: 0 }, standard: 1,
    lives: { in: "factory", at: "x-daychain.talk.usdPerDay" }, who: "owner", guard: null, state: "partly", but: "Talks between agents are not all counted yet.", from: "now", words: "talk chat budget limit messages cost",
  },
  {
    key: "talk.usdForQuin", page: "money", title: "Talking with the Orchestrator per day", says: "The most that the Orchestrator's answers may cost in one day. It is part of the spending per day.",
    does: "When it is reached, it answers again the next day.", holds: { is: "dollars", least: 0 }, standard: 2,
    lives: { in: "factory", at: "x-daychain.talk.usdForQuin" }, who: "owner", guard: null, state: "partly", but: "The older chat has a limit of its own.", from: "now", words: "orchestrator quin chat budget limit cost",
  },
  {
    key: "workers/<worker>/voices", page: "team", title: "How they sound", says: "A line on the character of each agent in this place, by first name.",
    does: "Only how they write changes. Whoever judges the work never gets one.", holds: { is: "screen", screen: "voices" }, standard: null,
    lives: { in: "worker", at: "x-daychain.voices" }, who: "owner", guard: null, state: "partly", but: "Not every message goes by it yet.", from: "next session", words: "voice character tone personality",
  },
  {
    key: "workers/<worker>/names", page: "team", title: "Names", says: "The first names of the agents in this place.",
    does: "Agents that start from then on have these names.", holds: { is: "list", of: "name", none: "Daychain chooses" }, standard: [],
    lives: { in: "worker", at: "x-daychain.names" }, who: "owner", guard: null, state: "partly", but: "Messages go by them. Other places still show names from a list of Daychain's own.", from: "next session", words: "agent name people",
  },
  {
    key: "workers/<worker>/instructions", page: "team", title: "What this worker is told", says: "The text an agent begins with. Yours is added to what Daychain tells it.",
    does: "Its next session begins with the new text. For those who judge the work it needs your yes.", holds: { is: "text", long: true }, standard: null,
    lives: { in: "worker", at: "" }, who: "owner", guard: "judging", state: "partly", but: "Those who try the finished product and those who look around first have words of their own.", from: "after your yes", words: "prompt system instructions role agents.md",
  },
  {
    key: "workers/<worker>/runner", page: "team", title: "Computer of this worker", says: "The kind of computer this agent works in.",
    does: "Those who write and those who try the product share one, so it has to be the same for all of them.", holds: { is: "text" }, standard: null,
    lives: { in: "worker", at: "runner" }, who: "nobody", guard: "computer.image", state: "followed", from: "after your yes", words: "runner container sandbox",
  },
  {
    key: "workerDefaults.model", page: "models", title: "Model for everybody", says: "The model of every worker that has none of its own.",
    does: "All workers without a model of their own change with it.", holds: { is: "model" }, standard: null,
    lives: { in: "factory", at: "workerDefaults.model" }, who: "owner", guard: ["harnesses", "judges.models", "providers"], state: "followed", from: "next session", words: "default all workers llm ai claude gpt sonnet opus codex deepseek qwen",
  },
  {
    key: "workerDefaults.runner", page: "project", title: "Computer for every project", says: "The computer of every project that has none of its own.",
    does: "Its system, its checks and what prepares it all change together.", holds: { is: "text" }, standard: null,
    lives: { in: "factory", at: "workerDefaults.runner" }, who: "owner", guard: ["computer.image", "computer.setup", "computer.checks", "computer.gate", "computer.services", "computer.env", "computer.workdir"], state: "followed", from: "after your yes", words: "default computer container docker node python rust",
  },
  {
    key: "workers/<worker>/spawnableBy", page: "team", title: "Who may ask for this worker", says: "Other workers that may call this one in.",
    does: "Nothing yet. Daychain itself decides who is asked next.", holds: { is: "list", of: "name", none: "Nobody" }, standard: [],
    lives: { in: "worker", at: "spawnableBy" }, who: "owner", guard: null, state: "read", from: "after your yes", words: "delegate subagent spawn call",
  },
  {
    key: "workers/<worker>/requiredRepos", page: "team", title: "Projects this worker needs", says: "The projects that have to be there before this worker can begin.",
    does: "Nothing yet. Each project has a team of its own.", holds: { is: "list", of: "name", none: "Only the one it works in" }, standard: [],
    lives: { in: "worker", at: "requiredRepos" }, who: "owner", guard: null, state: "read", from: "after your yes", words: "repositories several projects",
  },
  {
    key: "workers/<worker>/ownRunner", page: "team", title: "A computer for somebody who only reads", says: "A computer named by a worker that needs none.",
    does: "Nothing. Only those who write or try the product work in a computer.", holds: { is: "text", none: "None" }, standard: null,
    lives: { in: "worker", at: "runner" }, who: "nobody", guard: null, state: "read", from: "after your yes", words: "runner container image judge",
  },
  {
    key: "blueprint/<stage>/worker", page: "team", title: "Who does this step", says: "The worker that carries out this step of the work.",
    does: "The step is done by the other worker from the next task on.", holds: { is: "text" }, standard: null,
    lives: { in: "blueprint", at: "stages.<stage>.worker" }, who: "owner", guard: "blueprint", state: "followed", from: "after your yes", words: "workflow stage step process staffing",
  },
  {
    key: "blueprint/<stage>/prompt", page: "team", title: "What is said at this step", says: "Words for whoever does this step, beside what they are told anyway.",
    does: "Nothing yet. Daychain uses its own words at each step.", holds: { is: "text", long: true, none: "Nothing more" }, standard: null,
    lives: { in: "blueprint", at: "stages.<stage>.prompt" }, who: "owner", guard: "blueprint", state: "read", from: "after your yes", words: "workflow stage step prompt text",
  },
  {
    key: "blueprint/<stage>/gates/<gate>", page: "protection", title: "Decision at this step", says: "Where the work stops and waits for a person. You choose under Protection whether it does.",
    does: "Without it the work goes on by itself.", holds: { is: "screen", screen: "steps of the work" }, standard: null,
    lives: { in: "blueprint", at: "stages.<stage>.gates.<gate>" }, who: "nobody", guard: ["gates", "blueprint"], state: "partly", but: "The question comes at this step, in Daychain's own words and every time.", from: "after your yes", words: "workflow gate approval stop",
  },
  {
    key: "skills/<skill>", page: "team", title: "Skill", says: "Knowledge that an agent opens when its work asks for it. This line is what it goes by.",
    does: "Agents see the new line in their list from their next session on.", holds: { is: "text" }, standard: null,
    lives: { in: "skill", at: "description" }, who: "owner", guard: "judging", state: "partly", but: "Those who try the finished product and those who look around first get none.", from: "next session", words: "skill knowledge howto description",
  },
  {
    key: "skills/<skill>/on", page: "team", title: "Use this skill", says: "Whether agents are offered this skill.",
    does: "Switched off, its text stays and nobody is offered it.", holds: { is: "switch" }, standard: true,
    lives: { in: "factory", at: "x-daychain.skills.off" }, who: "owner", guard: "judging", state: "followed", from: "next session", words: "skill knowledge howto instructions",
  },
  {
    key: "skills/<skill>/roles", page: "team", title: "Who gets this skill", says: "The workers that are offered this skill.",
    does: "Giving it to one who judges the work needs your yes.", holds: { is: "list", of: "name", none: "Those who make things. Not those who judge." }, standard: [],
    lives: { in: "skill", at: "metadata.roles" }, who: "owner", guard: "judging", state: "partly", but: "Those who try the finished product and those who look around first get none.", from: "next session", words: "skill roles knowledge",
  },

  // ── Protection ──
  {
    key: "autonomy.plan", page: "protection", title: "What \"done\" means", says: "Whether you agree first on what a goal should do when it is finished.",
    does: "Without asking, the factory decides itself what you meant.", holds: { is: "choice", options: yours }, standard: "ask",
    lives: { in: "blueprint", at: "stages.agree.gates" }, who: "owner", guard: "autonomy.plan", quick: true, state: "followed", from: "now", words: "approve plan agree confirm",
  },
  {
    key: "autonomy.change", page: "protection", title: "Each change", says: "Whether you see every change before it goes on.",
    does: "Asking stops the work at each change until you have looked.", holds: { is: "choice", options: yours }, standard: "auto",
    lives: { in: "choices", at: "autonomy.change" }, who: "owner", guard: "autonomy.change", quick: true, state: "followed", from: "now", words: "approve review diff confirm",
  },
  {
    key: "autonomy.merge", page: "protection", title: "Finished work", says: "Whether you see finished work before it goes into the branch of the factory.",
    does: "Asking stops finished work until you have said yes.", holds: { is: "choice", options: yours }, standard: "auto",
    lives: { in: "blueprint", at: "stages.land.gates" }, who: "owner", guard: "autonomy.merge", quick: true, state: "followed", from: "now", words: "approve merge confirm land",
  },
  {
    key: "autonomy.publish", page: "protection", title: "Going live", says: "Whether something may reach other people without you.",
    does: "This cannot be changed. You always decide it yourself.", holds: { is: "choice", options: { ask: "Always ask me" } }, standard: "ask",
    lives: { in: "program", at: "" }, who: "nobody", guard: null, state: "followed", from: "now", words: "publish release deploy live",
  },
  {
    key: "autonomy.intake", page: "protection", title: "Reports from outside", says: "Whether you decide that a report from outside becomes work.",
    does: "Without asking, text by strangers can start work.", holds: { is: "choice", options: yours }, standard: "ask",
    lives: { in: "factory", at: "x-daychain.autonomy.intake" }, who: "owner", guard: "autonomy.intake", quick: true, state: "followed", from: "now", words: "issues tickets bugs inbox intake",
  },
  {
    key: "autonomy.lesson", page: "protection", title: "What it learns", says: "Whether you confirm a lesson before it is used in later work.",
    does: "Asking puts each lesson in front of you first.", holds: { is: "choice", options: yours }, standard: "auto",
    lives: { in: "factory", at: "x-daychain.autonomy.lesson" }, who: "owner", guard: "autonomy.lesson", quick: true, state: "followed", from: "now", words: "memory lesson learn knowledge",
  },
  {
    key: "autonomy.extend", page: "protection", title: "What it makes for itself", says: "Whether you confirm a new skill or check that the factory made and tried.",
    does: "Without asking, those that reach nothing new and weaken nothing go in by themselves. You can take each one back. New access always asks you.", holds: { is: "choice", options: yours }, standard: "auto",
    lives: { in: "factory", at: "x-daychain.autonomy.extend" }, who: "owner", guard: "autonomy.extend", quick: true, state: "followed", from: "now", words: "self improve skill toolmaker extend",
  },
  {
    key: "limits.scopeGrowth", page: "protection", title: "How much a goal may grow", says: "How many more tasks than planned a goal may get before you are asked. 0.5 is half as many again.",
    does: "A higher number means you are asked later.", holds: { is: "number", least: 0 }, standard: 0.5,
    lives: { in: "factory", at: "x-daychain.limits.scopeGrowth" }, who: "owner", guard: "limits.scopeGrowth", state: "followed", from: "now", words: "scope growth creep tasks",
  },
  {
    key: "limits.diffLines", page: "protection", title: "Largest change at once", says: "How many lines one task may change.",
    does: "A larger change is sent back to be made smaller, because mistakes hide in it.", holds: { is: "number", least: 1 }, standard: 800,
    lives: { in: "factory", at: "x-daychain.limits.diffLines" }, who: "owner", guard: "limits.diffLines", state: "followed", from: "next task", words: "diff size lines big",
  },
  {
    key: "branch", page: "protection", title: "Branch for finished work", says: "Where the factory puts work that passed. It is not your main branch.",
    does: "Finished work goes there from then on.", holds: { is: "text" }, standard: "agents",
    lives: { in: "factory", at: "x-daychain.branch" }, who: "owner", guard: "branch", state: "followed", from: "after your yes", words: "git branch merge main",
  },
  {
    key: "paths.locked", page: "protection", title: "Files nobody may change", says: "Files that no agent may touch. Those of the factory itself always belong to them.",
    does: "A task that needs one of them is sent back.", holds: { is: "list", of: "path", none: "Only those of the factory itself" }, standard: [],
    lives: { in: "factory", at: "x-daychain.paths.locked" }, who: "owner", guard: "paths.locked", state: "followed", from: "next task", words: "protect readonly forbidden files folder",
  },
  {
    key: "paths.sensitive", page: "protection", title: "Files that need a second judge", says: "Files where a mistake is expensive, such as sign-in and payment.",
    does: "A change to one of them is judged twice, by two agents.", holds: { is: "list", of: "path", none: "None" }, standard: ["**/{auth,login,payment,payments,billing,migrations}/**"],
    lives: { in: "factory", at: "x-daychain.paths.sensitive" }, who: "owner", guard: "paths.sensitive", state: "followed", from: "next task", words: "security important signer payment login",
  },
  {
    key: "paths.promises", page: "protection", title: "Files with promises to customers", says: "Files such as prices and terms. Only you decide what they say.",
    does: "Each change to one of them waits for you.", holds: { is: "list", of: "path", none: "None" }, standard: [],
    lives: { in: "factory", at: "x-daychain.paths.promises" }, who: "owner", guard: "paths.promises", state: "followed", from: "next task", words: "price legal terms customers contract",
  },
  {
    key: "paths.untested", page: "protection", title: "Files that need no test", says: "Files where a change is fine without a test, such as texts.",
    does: "Everything else needs a test before the work begins.", holds: { is: "list", of: "path", none: "Everything needs a test" }, standard: ["**/*.md"],
    lives: { in: "factory", at: "x-daychain.paths.untested" }, who: "owner", guard: "paths.untested", state: "followed", from: "after your yes", words: "test docs markdown",
  },
  {
    key: "paths.shared", page: "protection", title: "Files that several may change at once", says: "Files such as lists, where changes of several agents go together well.",
    does: "Tasks that change them no longer wait for each other.", holds: { is: "list", of: "path", none: "None" }, standard: [],
    lives: { in: "factory", at: "x-daychain.paths.shared" }, who: "owner", guard: null, state: "followed", from: "next task", words: "conflict parallel changelog",
  },
  {
    key: "private.terms", page: "protection", title: "Words that must not leave", says: "Names of customers, products or people that nobody outside should read.",
    does: "A message, a public change or a call to another service that has one of them is held back.", holds: { is: "list", of: "word", none: "None" }, standard: [],
    lives: { in: "record", at: "private_terms" }, who: "owner", guard: null, state: "partly", but: "Calls to connected services are held back. Messages and public changes are not yet.", from: "now", words: "secret private confidential leak name",
  },
  {
    key: "sources", page: "protection", title: "Shared parts and their versions", says: "Where parts of this factory come from, and the exact version of each.",
    does: "A new version is shown to you with what is different, and counts after your yes.", holds: { is: "screen", screen: "shared parts" }, standard: null,
    lives: { in: "lock", at: "sources" }, who: "owner", guard: "sources", state: "followed", from: "after your yes", words: "import update version lock plugin",
  },

  // ── Project ──
  {
    key: "repositories", page: "project", title: "Projects", says: "The projects this factory works on.",
    does: "Agents read and change every project in this list.", holds: { is: "screen", screen: "projects" }, standard: [],
    lives: { in: "factory", at: "repositories" }, who: "owner", guard: "repositories", state: "partly", but: "A project that should wait until there is work is started like the others.", from: "after your yes", words: "repository repo git project code",
  },
  {
    key: "places.<project>", page: "project", title: "Where it is on this machine", says: "The folder of the project on this computer.",
    does: "The factory works on the copy in that folder.", holds: { is: "folder", none: "Not known yet, so no work starts" }, standard: null,
    lives: { in: "places", at: "repositories.<project>" }, who: "machine", guard: null, state: "followed", from: "now", words: "folder path directory location",
  },
  {
    key: "<project>/branch", page: "project", title: "Branch of this project", says: "Where finished work goes in this project, when it is not the branch of the factory.",
    does: "Finished work goes there from then on.", holds: { is: "text", none: "The branch of the factory" }, standard: null,
    lives: { in: "repository", at: "x-daychain.branch" }, who: "owner", guard: "branch", state: "followed", from: "after your yes", words: "git branch",
  },
  {
    key: "<project>/paths.<list>", page: "protection", title: "Protected files of this project", says: "The lists of the factory and those of this project together.",
    does: "As for the lists of the factory.", holds: { is: "list", of: "path", none: "None" }, standard: null,
    lives: { in: "repository", at: "x-daychain.paths.<list>" }, who: "owner", guard: ["paths.locked", "paths.sensitive", "paths.promises", "paths.untested"], state: "followed", from: "next task", words: "protect files paths",
  },
  {
    key: "<project>/runner", page: "project", title: "Kind of computer", says: "The description of the computer this project is built and tested in.",
    does: "The project is tried in the other computer from then on.", holds: { is: "text" }, standard: null,
    lives: { in: "repository", at: "x-daychain.runner" }, who: "owner", guard: ["computer.image", "computer.setup", "computer.checks", "computer.gate", "computer.services", "computer.env", "computer.workdir"], state: "followed", from: "after your yes", words: "runner container sandbox environment",
  },
  {
    key: "<project>/image", page: "project", title: "System", says: "The system and language that the computer starts with, for example Node 26.",
    does: "Everything runs in the new system from then on.", holds: { is: "text" }, standard: null,
    lives: { in: "runner", at: "platform.linux.dockerImage" }, who: "owner", guard: "computer.image", state: "followed", from: "after your yes", words: "docker image node python version",
  },
  {
    key: "<project>/setup", page: "project", title: "Preparing the computer", says: "Commands that run once before the work, for example to fetch packages.",
    does: "They run at the start of each new computer.", holds: { is: "list", of: "command", none: "Nothing" }, standard: [],
    lives: { in: "runner", at: "setupCommands" }, who: "owner", guard: "computer.setup", state: "followed", from: "after your yes", words: "install npm packages setup",
  },
  {
    key: "<project>/services", page: "project", title: "Programs beside the work", says: "Programs that have to run while the product is tried, for example its own server.",
    does: "They are started in every computer in which the product is tried.", holds: { is: "screen", screen: "services" }, standard: [],
    lives: { in: "runner", at: "x-daychain.services" }, who: "owner", guard: "computer.services", state: "followed", from: "after your yes", words: "server start dev port database",
  },
  {
    key: "<project>/checks/<check>", page: "project", title: "Check", says: "A command that shows whether the work is right.",
    does: "The planner can choose it for a task. What every change has to pass is the check named under gate.", holds: { is: "command" }, standard: null,
    lives: { in: "runner", at: "x-daychain.checks.<check>" }, who: "owner", guard: "computer.checks", state: "followed", from: "after your yes", words: "test lint build ci",
  },
  {
    key: "<project>/gate", page: "project", title: "The check that decides", says: "The check that work has to pass before it goes in.",
    does: "Another check decides from then on.", holds: { is: "text" }, standard: null,
    lives: { in: "runner", at: "x-daychain.gate" }, who: "owner", guard: "computer.gate", state: "followed", from: "after your yes", words: "test gate merge ci",
  },
  {
    key: "<project>/env", page: "project", title: "Variables in the computer", says: "Names and values that programs in the computer can read. No secrets: those belong on the page Keys.",
    does: "Programs see the new values in the next computer.", holds: { is: "screen", screen: "environment" }, standard: {},
    lives: { in: "runner", at: "x-daychain.env" }, who: "owner", guard: "computer.env", state: "followed", from: "after your yes", words: "environment variables env",
  },
  {
    key: "<project>/workdir", page: "project", title: "Folder in the computer", says: "Where the project is inside the computer.",
    does: "Commands run in that folder.", holds: { is: "folder" }, standard: "/work",
    lives: { in: "runner", at: "x-daychain.workdir" }, who: "owner", guard: "computer.workdir", state: "followed", from: "after your yes", words: "directory path workdir",
  },
  {
    key: "<project>/limits.cpus", page: "project", title: "Processors", says: "How many processors the computer has.",
    does: "Tests run faster with more, and others on this machine have less.", holds: { is: "number", least: 0.25, most: 256 }, standard: null,
    lives: { in: "runner", at: "instanceShape.vcpus" }, who: "owner", guard: null, state: "followed", from: "next task", words: "cpu vcpus cores size speed",
  },
  {
    key: "<project>/limits.memoryMb", page: "project", title: "Memory", says: "How much memory the computer has.",
    does: "With too little the tests stop. With more, fewer computers fit side by side.", holds: { is: "megabytes", least: 128 }, standard: null,
    lives: { in: "runner", at: "instanceShape.memoryGb" }, who: "owner", guard: null, state: "followed", from: "next task", words: "ram memory size",
  },
  {
    key: "<project>/limits.diskMb", page: "project", title: "Disk", says: "How much the computer may write.",
    does: "When it is full, the tests stop.", holds: { is: "megabytes", least: 128 }, standard: null,
    lives: { in: "runner", at: "x-daychain.limits.diskMb" }, who: "owner", guard: null, state: "followed", from: "next task", words: "disk storage space size",
  },
  {
    key: "<project>/limits.minutes", page: "project", title: "Longest run of a command", says: "How long one command may take in the computer.",
    does: "After this it is ended and counts as failed.", holds: { is: "minutes", least: 1 }, standard: null,
    lives: { in: "runner", at: "x-daychain.limits.minutes" }, who: "owner", guard: null, state: "followed", from: "next task", words: "timeout duration slow tests",
  },
  {
    key: "<project>/limits.pids", page: "project", title: "Programs at the same time", says: "How many programs may run in the computer at once.",
    does: "Large tests need more. The limit stops one that starts itself again and again.", holds: { is: "number", least: 16 }, standard: null,
    lives: { in: "runner", at: "x-daychain.limits.pids" }, who: "owner", guard: null, state: "followed", from: "next task", words: "processes fork limit",
  },
  {
    key: "networkPolicy", page: "project", title: "Addresses that can be reached", says: "Names on the internet that programs in the computer may reach. Everything else is closed.",
    does: "Source code could be sent to an address that is open.", holds: { is: "list", of: "host", none: "Closed" }, standard: {},
    lives: { in: "factory", at: "networkPolicy.allowedHosts" }, who: "owner", guard: "computer.hosts", state: "followed", from: "after your yes", words: "internet network hosts firewall npm registry",
  },
  {
    key: "<project>/hosts", page: "project", title: "Addresses for this project", says: "What this project can really reach, after all rules.",
    does: "It follows from the network rule of the factory and its workers.", holds: { is: "list", of: "host", none: "Closed" }, standard: [],
    lives: { in: "factory", at: "networkPolicy.allowedHosts" }, who: "owner", guard: "computer.hosts", state: "followed", from: "after your yes", words: "internet network hosts",
  },
  {
    key: "secrets", page: "keys", title: "Keys this factory may name", says: "Names of keys that its files may use. A name here gives nobody the key yet.",
    does: "A worker or a tool still has to be given it.", holds: { is: "list", of: "name", none: "None" }, standard: [],
    lives: { in: "factory", at: "secrets" }, who: "owner", guard: null, state: "followed", from: "after your yes", words: "secret key token env",
  },
  {
    key: "<project>/secrets", page: "keys", title: "Keys for the running product", says: "Keys that the product gets while it is tried. The product and the agent that tries it can read them.",
    does: "Give it keys for a test account, never those of your customers.", holds: { is: "list", of: "name", none: "None" }, standard: [],
    lives: { in: "factory", at: "workerDefaults.secrets" }, who: "owner", guard: "computer.secrets", state: "followed", from: "after your yes", words: "secret key token test stripe",
  },
  {
    key: "<project>/publishing", page: "project", title: "How work reaches the main branch", says: "Whether the factory opens a request there, and who puts it in.",
    does: "Where putting it in also makes it live, you always decide, whatever stands here.", holds: { is: "choice", options: { draft: "It opens a draft and stops", approval: "It puts it in after my yes", auto: "It puts it in when everything is green" } }, standard: "draft",
    lives: { in: "repository", at: "x-daychain.publishing" }, who: "owner", guard: "publishing", state: "read", but: "Work cannot be sent to the main branch from here yet. It stays in the branch of the factory, and you put it in yourself.", from: "after your yes", words: "pull request github merge main release",
  },
  {
    key: "integrations", page: "project", title: "Integrations of the spec", says: "What a file asks for under the spec's own word \"integrations\".",
    does: "Nothing yet. Tools do this work here.", holds: { is: "screen", screen: "tools" }, standard: [],
    lives: { in: "factory", at: "integrations" }, who: "owner", guard: null, state: "read", from: "after your yes", words: "github linear slack integration",
  },
  {
    key: "cloudProviders", page: "project", title: "Cloud accounts of the spec", says: "What a file asks for under the spec's own word \"cloudProviders\".",
    does: "Nothing. Daychain works on your own machine.", holds: { is: "screen", screen: "tools" }, standard: null,
    lives: { in: "factory", at: "cloudProviders" }, who: "owner", guard: null, state: "read", from: "after your yes", words: "aws gcp cloud",
  },
  {
    key: "scorerDefaults", page: "team", title: "What all scorers have in common", says: "The model for scorers, which give points to finished work.",
    does: "Nothing yet. Scorers do not run.", holds: { is: "model", none: "Nothing is set" }, standard: null,
    lives: { in: "factory", at: "scorerDefaults" }, who: "owner", guard: null, state: "read", from: "after your yes", words: "score quality benchmark",
  },
  {
    key: "hooks", page: "project", title: "Hooks", says: "Programs that a file wants to run at certain moments.",
    does: "Daychain does not run them. A worker that has any is refused.", holds: { is: "screen", screen: "not used" }, standard: [],
    lives: { in: "factory", at: "hooks" }, who: "nobody", guard: null, state: "read", but: "The engine blocks commands and paths itself.", from: "after your yes", words: "hook script plugin",
  },

  // ── Tools ──
  {
    key: "mcpServers", page: "tools", title: "Connected services", says: "Services that agents may use, such as an issue list or a monitor.",
    does: "Each one is set up on its own, and does nothing before your yes.", holds: { is: "screen", screen: "connected services" }, standard: null,
    lives: { in: "factory", at: "mcpServers" }, who: "owner", guard: "connectors", state: "partly", but: "Services that were connected here work. An entry without x-daychain is only read.", from: "after your yes", words: "mcp connector connect app plugin linear github sentry",
  },
  {
    key: "workerDefaults.mcpServers", page: "tools", title: "Services for all workers", says: "Services named under what all workers have in common.",
    does: "Nothing. Connect a service for the whole factory and say who may use it.", holds: { is: "screen", screen: "connected services" }, standard: null,
    lives: { in: "factory", at: "workerDefaults.mcpServers" }, who: "nobody", guard: null, state: "read", from: "after your yes", words: "mcp connector default",
  },
  {
    key: "workers/<worker>/mcpServers", page: "tools", title: "Services of one worker", says: "Services that only this worker names.",
    does: "Nothing. Connect a service for the whole factory and say who may use it.", holds: { is: "screen", screen: "connected services" }, standard: null,
    lives: { in: "worker", at: "mcpServers" }, who: "nobody", guard: null, state: "read", from: "after your yes", words: "mcp connector worker",
  },
  {
    key: "connectors/<connector>/on", page: "tools", title: "Use this service", says: "Whether agents can use it at the moment.",
    does: "Switched off, everything stays set up and no call goes out.", holds: { is: "switch" }, standard: true,
    lives: { in: "record", at: "connector_paused" }, who: "member", guard: null, state: "followed", from: "now", words: "pause stop disable connector",
  },
  {
    key: "connectors/<connector>/tools", page: "tools", title: "What agents may do there", says: "For each thing the service offers: off, look only, ask me each time, or ask once for a goal.",
    does: "Looking is free. What changes something outside asks you, with the exact content. What reaches people or costs money asks every time.", holds: { is: "screen", screen: "tools of a service" }, standard: {},
    lives: { in: "factory", at: "mcpServers.<connector>.x-daychain.tools" }, who: "owner", guard: "connectors", state: "followed", from: "after your yes", words: "tools permission read write allow approve",
  },
  {
    key: "connectors/<connector>/roles", page: "tools", title: "Who may use it", says: "The agents that can find this service. Each thing it offers can be given to fewer of them.",
    does: "Those who judge the work do not get it by themselves, because its answers could sway them.", holds: { is: "list", of: "name", none: "Nobody" }, standard: ["explorer", "planner", "coder", "senior", "rescuer"],
    lives: { in: "factory", at: "mcpServers.<connector>.x-daychain.roles" }, who: "owner", guard: "connectors", state: "followed", from: "after your yes", words: "roles agents permission",
  },
  {
    key: "connectors/<connector>/key", page: "tools", title: "Key for this service", says: "The name of the key it uses, and whether everybody uses the same or each person their own.",
    does: "The key is added on the way out. No agent and no model ever has it.", holds: { is: "screen", screen: "keys" }, standard: null,
    lives: { in: "factory", at: "mcpServers.<connector>.x-daychain.key" }, who: "owner", guard: "connectors", state: "followed", from: "after your yes", words: "sign in login token oauth key",
  },
  {
    key: "connectors/<connector>/hosts", page: "tools", title: "Addresses of this service", says: "Where it may send something. Its key goes nowhere else.",
    does: "Another address needs your yes.", holds: { is: "list", of: "host", none: "Only its own address" }, standard: [],
    lives: { in: "factory", at: "mcpServers.<connector>.x-daychain.hosts" }, who: "owner", guard: "connectors", state: "followed", from: "after your yes", words: "network hosts address url",
  },
  {
    key: "connectors/<connector>/limits.callsPerSession", page: "tools", title: "Calls per session", says: "How often one agent may call it while it works on one try.",
    does: "After this the agent goes on without it.", holds: { is: "number", least: 1 }, standard: 30,
    lives: { in: "factory", at: "mcpServers.<connector>.x-daychain.limits.callsPerSession" }, who: "owner", guard: null, state: "followed", from: "next session", words: "limit rate calls",
  },
  {
    key: "connectors/<connector>/limits.callsPerDay", page: "tools", title: "Calls per day", says: "How often the whole factory may call it in a day.",
    does: "Set it lower when the service allows few calls.", holds: { is: "number", least: 1 }, standard: 500,
    lives: { in: "factory", at: "mcpServers.<connector>.x-daychain.limits.callsPerDay" }, who: "owner", guard: null, state: "followed", from: "now", words: "limit rate calls quota",
  },
  {
    key: "connectors/<connector>/limits.seconds", page: "tools", title: "Longest wait for an answer", says: "How many seconds an answer may take.",
    does: "After this the call is ended, and the agent is told.", holds: { is: "number", least: 1, most: 600 }, standard: 60,
    lives: { in: "factory", at: "mcpServers.<connector>.x-daychain.limits.seconds" }, who: "owner", guard: null, state: "followed", from: "next session", words: "timeout wait",
  },
  {
    key: "connectors/<connector>/limits.resultBytes", page: "tools", title: "Longest answer", says: "How much of an answer an agent reads at once, in bytes.",
    does: "The rest is kept and can be read in parts. Long answers cost money and hide what matters.", holds: { is: "number", least: 1024, most: 65_536 }, standard: 32_768,
    lives: { in: "factory", at: "mcpServers.<connector>.x-daychain.limits.resultBytes" }, who: "owner", guard: null, state: "followed", from: "next session", words: "size tokens context",
  },
  {
    key: "connectors/<connector>/limits.dayUsd", page: "tools", title: "Spending at this service per day", says: "What calls may cost in a day, for a service that takes money for each call.",
    does: "At 0, calls that cost money are not made.", holds: { is: "dollars", least: 0 }, standard: 0,
    lives: { in: "factory", at: "mcpServers.<connector>.x-daychain.limits.dayUsd" }, who: "owner", guard: "connectors", state: "followed", from: "after your yes", words: "cost money budget search",
  },
  {
    key: "lists.<list>", page: "tools", title: "Search this public list", says: "Whether you can search a public list of tools and skills from here.",
    does: "Nobody at Daychain has looked at what is in it. Nothing is added by searching.", holds: { is: "switch" }, standard: false,
    lives: { in: "record", at: "lists" }, who: "owner", guard: null, state: "followed", from: "now", words: "registry marketplace store plugins deepseek harness dsh search",
  },

  // ── Keys ──
  {
    key: "keys/<key>", page: "keys", title: "Key", says: "What it is for, where it may go, who uses it and when it was used last. Never its value.",
    does: "You can put in a new value, end it, or take it away. What would stop is shown first.", holds: { is: "screen", screen: "keys" }, standard: null,
    lives: { in: "vault", at: "" }, who: "owner", guard: null, state: "followed", from: "now", words: "secret password token api key vault credential sign in",
  },
  {
    key: "vault.place", page: "keys", title: "Where keys are kept", says: "How the file with the keys is locked on this machine.",
    does: "It follows from how Daychain was installed.", holds: { is: "choice", options: { keychain: "In the Keychain of this Mac", systemd: "By systemd on this server", private_file: "In a private file, without further protection" } }, standard: null,
    lives: { in: "program", at: "" }, who: "nobody", guard: null, state: "followed", from: "restart", words: "vault keychain encryption security",
  },
  {
    key: "vault.inside", page: "keys", title: "Addresses in your own network", says: "Names in your own network to which a key may be sent, for example your own monitor.",
    does: "Without it, keys go only to public addresses.", holds: { is: "list", of: "host", none: "None" }, standard: [],
    lives: { in: "service", at: "inside" }, who: "machine", guard: null, state: "followed", from: "restart", words: "private network internal self hosted grafana",
  },

  // ── Automations ──
  {
    key: "automations/<automation>/on", page: "automations", title: "Run by itself", says: "Whether this work starts at its time or event.",
    does: "It never switches itself on, also when a file or an agent brought it.", holds: { is: "switch" }, standard: false,
    lives: { in: "record", at: "automations" }, who: "owner", guard: null, state: "partly", but: "The loop is there. It is not yet connected to the files.", from: "now", words: "schedule cron nightly trigger event",
  },
  {
    key: "automations/<automation>/limits.usdPerRun", page: "automations", title: "Spending per run", says: "What one run may cost.",
    does: "A run that reaches it stops.", holds: { is: "dollars", least: 0 }, standard: null,
    lives: { in: "factory", at: "automations/<automation>/automation.md: x-daychain.limits.usdPerRun" }, who: "owner", guard: null, state: "read", but: "No automation is started from the files yet.", from: "now", words: "budget cost limit",
  },
  {
    key: "automations/<automation>/limits.runsPerDay", page: "automations", title: "Runs per day", says: "How often it may start in a day.",
    does: "Further events wait until the next day.", holds: { is: "number", least: 0 }, standard: null,
    lives: { in: "factory", at: "automations/<automation>/automation.md: x-daychain.limits.runsPerDay" }, who: "owner", guard: null, state: "read", but: "No automation is started from the files yet.", from: "now", words: "limit often",
  },
  {
    key: "improvements.way", page: "automations", title: "How improvements begin", says: "Whether the factory repairs and improves things without being told to.",
    does: "By itself it takes one at a time, at most three a day, and only what it understood and what touches no rule.", holds: { is: "choice", options: { off: "Only when I start one", ask: "Ask me", itself: "Start when there is time" } }, standard: "off",
    lives: { in: "record", at: "improvements" }, who: "owner", guard: null, state: "followed", from: "now", words: "better repair fix faults bugs reports self improve",
  },
  {
    key: "improvements.daychain", page: "automations", title: "This project is Daychain itself", says: "Whether reports about Daychain go to this project, whichever project they were written in.",
    does: "Without such a project they stay where they were written.", holds: { is: "switch" }, standard: false,
    lives: { in: "record", at: "improvements" }, who: "owner", guard: null, state: "followed", from: "now", words: "report daychain bug home",
  },
  {
    key: "issues", page: "project", title: "Issues on GitHub", says: "The place there whose issues belong to this project, its key, and three switches: read them, keep one remark under each, and write new ones.",
    does: "Nothing is read or written before you switch it on. You see every text before the first one goes out.", holds: { is: "screen", screen: "issues" }, standard: null,
    lives: { in: "record", at: "issues" }, who: "owner", guard: null, state: "partly", but: "Connecting needs a key in the vault, and there is no command yet that puts one in.", from: "now", words: "github issues tracker sync linear",
  },

  // ── Alerts ──
  {
    key: "alerts.about", page: "alerts", title: "What you are told about", says: "Decisions that wait for you, finished goals, a service that needs a new sign-in, and a limit that comes near.",
    does: "Everything stays in the inbox, also what you are not told about.", holds: { is: "list", of: "word", none: "Nothing" }, standard: ["decisions", "finished", "sign_in", "limits"],
    lives: { in: "record", at: "alerts" }, who: "self", guard: null, state: "new", from: "now", words: "notification notify push message mail",
  },
  {
    key: "alerts.spendAt", page: "alerts", title: "Warn before the limit", says: "At which part of the spending per day you are told.",
    does: "You hear about it while there is still something left.", holds: { is: "percent", least: 1, most: 100, none: "No warning" }, standard: 80,
    lives: { in: "record", at: "alerts" }, who: "self", guard: null, state: "new", from: "now", words: "warning budget money limit",
  },

  // ── People ──
  {
    key: "people/<person>/role", page: "people", title: "What this person may do", says: "Owners decide everything. Members give work and answer some questions. Viewers only look.",
    does: "It counts on all their devices at once.", holds: { is: "choice", options: { owner: "Owner", member: "Member", viewer: "Viewer" } }, standard: "viewer",
    lives: { in: "record", at: "tokens" }, who: "owner", guard: null, state: "partly", but: "Today a role belongs to a device and not to a person.", from: "now", words: "user role permission rights team invite",
  },
  {
    key: "people/<person>/devices", page: "people", title: "Devices", says: "The computers, phones and outside agents that are signed in for this person.",
    does: "Taking one away signs it out at once.", holds: { is: "screen", screen: "devices" }, standard: [],
    lives: { in: "record", at: "tokens" }, who: "owner", guard: null, state: "followed", from: "now", words: "device phone sign out pair token agent",
  },
  {
    key: "people.decide", page: "people", title: "Who decides what", says: "Which decisions belong to an owner and which ones a member may take.",
    does: "Fixed in this version.", holds: { is: "screen", screen: "decisions" }, standard: null,
    lives: { in: "program", at: "" }, who: "nobody", guard: null, state: "followed", from: "now", words: "approve decision rights",
  },

  // ── This machine ──
  {
    key: "machine.home", page: "machine", title: "Folder of the service", says: "Where Daychain keeps its record, its copies and the locked file with the keys.",
    does: "Set with DAYCHAIN_HOME before the service starts. Nothing is moved by itself.", holds: { is: "folder" }, standard: "~/.local/state/daychain/control",
    lives: { in: "program", at: "DAYCHAIN_HOME" }, who: "machine", guard: null, state: "followed", from: "restart", words: "state data directory storage",
  },
  {
    key: "service.name", page: "machine", title: "Name of this service", says: "What people see when they choose between several.",
    does: "Everybody who is connected sees the new name.", holds: { is: "text" }, standard: "Daychain",
    lives: { in: "service", at: "name" }, who: "machine", guard: null, state: "followed", from: "now", words: "name title server",
  },
  {
    key: "service.address", page: "machine", title: "Address from outside", says: "The address under which other devices reach this service.",
    does: "Links in messages and sign-ins on other devices use it.", holds: { is: "address", none: "Only this computer" }, standard: null,
    lives: { in: "service", at: "address" }, who: "machine", guard: null, state: "followed", from: "now", words: "url domain https phone outside link",
  },
  {
    key: "service.port", page: "machine", title: "Port", says: "The number under which the app reaches the service on this machine.",
    does: "Apps that are signed in have to be told the new one.", holds: { is: "number", least: 1, most: 65_535, none: "No port, only the app on this machine" }, standard: 4180,
    lives: { in: "service", at: "port" }, who: "machine", guard: null, state: "followed", from: "restart", words: "network port address",
  },
  {
    key: "service.bind", page: "machine", title: "Who can reach the service", says: "The address it listens on. 127.0.0.1 means only this computer.",
    does: "Any other address lets others on your network knock at the door.", holds: { is: "text" }, standard: "127.0.0.1",
    lives: { in: "service", at: "bind" }, who: "machine", guard: null, state: "followed", from: "restart", words: "network listen remote lan",
  },
  {
    key: "service.hosts", page: "machine", title: "Names of the service", says: "Other names under which it may be reached.",
    does: "A request under a name that is not here is refused.", holds: { is: "list", of: "host", none: "Only this computer" }, standard: [],
    lives: { in: "service", at: "hosts" }, who: "machine", guard: null, state: "followed", from: "now", words: "domain host tailscale name",
  },
  {
    key: "service.door", page: "machine", title: "Private way in for the app", says: "A file through which programs on this machine talk to the service without a port.",
    does: "The app and the commands look for it there.", holds: { is: "folder", none: "None" }, standard: null,
    lives: { in: "service", at: "door" }, who: "machine", guard: null, state: "followed", from: "restart", words: "socket private local app",
  },
  {
    key: "service.admin", page: "machine", title: "Way in for whoever runs the server", says: "A file through which only the administrator of a server talks to the service.",
    does: "Setup on a server writes it. A computer of your own needs none.", holds: { is: "folder", none: "None" }, standard: null,
    lives: { in: "service", at: "admin" }, who: "machine", guard: null, state: "followed", from: "restart", words: "socket administrator root server",
  },
  {
    key: "service.localSignIn", page: "machine", title: "The app here is signed in by itself", says: "Whether the app on this computer opens without a sign-in.",
    does: "Switched off, it asks for a sign-in like every other device.", holds: { is: "switch" }, standard: true,
    lives: { in: "service", at: "localSignIn" }, who: "machine", guard: null, state: "followed", from: "now", words: "login password desktop owner",
  },
  {
    key: "service.demo", page: "machine", title: "Show the example", says: "A made-up project to look around in.",
    does: "It appears beside your own projects. Nothing in it is real.", holds: { is: "switch" }, standard: false,
    lives: { in: "service", at: "demo" }, who: "machine", guard: null, state: "followed", from: "now", words: "example demo sample try",
  },
  {
    key: "service.workstreams", page: "machine", title: "Factories on this machine", says: "The factories this service shows.",
    does: "Taking one out hides it. Nothing of it is removed.", holds: { is: "screen", screen: "factories" }, standard: null,
    lives: { in: "service", at: "workstreams" }, who: "machine", guard: null, state: "followed", from: "restart", words: "factory list engine",
  },
  {
    key: "service.app", page: "machine", title: "Folder of the web app", says: "Another copy of the app than the one that came along.",
    does: "Only useful for people who work on Daychain itself.", holds: { is: "folder", none: "The one that came along" }, standard: null,
    lives: { in: "service", at: "app" }, who: "machine", guard: null, state: "followed", from: "restart", words: "app development",
  },
  {
    key: "service.zone", page: "machine", title: "Time zone", says: "When a day begins and ends for the spending per day.",
    does: "Midnight is then midnight where you live.", holds: { is: "text", none: "That of the machine" }, standard: null,
    lives: { in: "service", at: "zone" }, who: "machine", guard: null, state: "followed", from: "now", words: "timezone midnight clock",
  },
  {
    key: "service.computersMb", page: "machine", title: "Memory for the computers of agents", says: "How much memory all of them may use together.",
    does: "With too little, tasks wait for each other. With too much, the machine becomes slow.", holds: { is: "megabytes", least: 512, none: "Four tenths of what Docker has" }, standard: null,
    lives: { in: "service", at: "computersMb" }, who: "machine", guard: null, state: "followed", from: "now", words: "memory ram docker containers",
  },
  {
    key: "service.copiesKept", page: "machine", title: "How long copies of everything stay", says: "For so many days the newest copy of each day stays. Every copy of the last three days stays as well.",
    does: "Older copies go when a new one is whole.", holds: { is: "days", least: 1, most: 1_000 }, standard: 14,
    lives: { in: "service", at: "copiesKept" }, who: "machine", guard: null, state: "followed", from: "now", words: "backup restore copy safety",
  },
  {
    key: "service.copiesIn", page: "machine", title: "Folder for copies of everything", says: "Where the copies of the factory go. On the same disk they are lost together with it.",
    does: "The next copy goes there. Those that are there already stay where they are.", holds: { is: "folder", none: "Beside its data, on the same disk" }, standard: null,
    lives: { in: "service", at: "copiesIn" }, who: "machine", guard: null, state: "followed", from: "now", words: "backup disk folder safety",
  },
  {
    key: "machine.keep", page: "machine", title: "How long details are kept", says: "How long the full text of each session stays. Results, costs and decisions always stay.",
    does: "Older sessions can no longer be read word for word.", holds: { is: "days", least: 7, none: "For ever" }, standard: 90,
    lives: { in: "service", at: "keep.days" }, who: "machine", guard: null, state: "new", from: "now", words: "retention history delete privacy logs",
  },
  {
    key: "service.updatesFrom", page: "machine", title: "Where newer versions of Daychain are listed", says: "The address at which it looks for a newer version.",
    does: "It only tells you. Nothing is installed without you.", holds: { is: "address", none: "It does not look" }, standard: null,
    lives: { in: "service", at: "updatesFrom" }, who: "machine", guard: null, state: "followed", from: "now", words: "update upgrade version",
  },
  {
    key: "policy.ceilings.dayUsd", page: "machine", title: "Highest spending per day here", says: "No factory on this machine can spend more in a day, whatever it says itself.",
    does: "Higher values are cut without a question.", holds: { is: "dollars", least: 0, none: "No ceiling" }, standard: null,
    lives: { in: "policy", at: "ceilings.dayUsd" }, who: "machine", guard: null, state: "partly", but: "An owner who raises the limit of a project while it runs gets past it.", from: "now", words: "ceiling cap maximum budget",
  },
  {
    key: "policy.ceilings.slots", page: "machine", title: "Most agents at once here", says: "No factory on this machine can have more agents at the same time.",
    does: "Higher values are cut without a question.", holds: { is: "number", least: 1, none: "No ceiling" }, standard: null,
    lives: { in: "policy", at: "ceilings.slots" }, who: "machine", guard: null, state: "followed", from: "now", words: "ceiling parallel maximum",
  },
  {
    key: "policy.ceilings.memoryGb", page: "machine", title: "Largest memory of one computer here", says: "No computer of an agent on this machine gets more memory.",
    does: "Higher values are cut without a question.", holds: { is: "number", least: 0, none: "No ceiling" }, standard: null,
    lives: { in: "policy", at: "ceilings.memoryGb" }, who: "machine", guard: null, state: "followed", from: "next task", words: "ceiling memory ram",
  },
  {
    key: "policy.ceilings.vcpus", page: "machine", title: "Most processors of one computer here", says: "No computer of an agent on this machine gets more processors.",
    does: "Higher values are cut without a question.", holds: { is: "number", least: 0, none: "No ceiling" }, standard: null,
    lives: { in: "policy", at: "ceilings.vcpus" }, who: "machine", guard: null, state: "followed", from: "next task", words: "ceiling cpu processor",
  },

  // ── Look ──
  {
    key: "look.theme", page: "look", title: "Light or dark", says: "The colors of the app.",
    does: "Only on this device.", holds: { is: "choice", options: { system: "Like the system", light: "Light", dark: "Dark" } }, standard: "system",
    lives: { in: "device", at: "theme" }, who: "self", guard: null, state: "followed", from: "now", words: "theme dark mode color",
  },
  {
    key: "look.levels", page: "look", title: "Show what does not work yet", says: "Whether settings are shown that are read and not followed yet.",
    does: "They are marked as such.", holds: { is: "switch" }, standard: false,
    lives: { in: "device", at: "unfollowed" }, who: "self", guard: null, state: "new", from: "now", words: "advanced hidden all settings",
  },
  {
    key: "brand", page: "look", title: "Name, sign and color", says: "How the factory looks to everybody who opens it.",
    does: "It changes for all people. Questions about safety always look the same.", holds: { is: "screen", screen: "brand" }, standard: null,
    lives: { in: "factory", at: "x-daychain.brand" }, who: "owner", guard: null, state: "read", from: "now", words: "logo color brand",
  },
  {
    key: "panels", page: "look", title: "Own panels", says: "Lists and numbers of your own on the first page, made from a fixed set of questions.",
    does: "They only show something.", holds: { is: "screen", screen: "panels" }, standard: [],
    lives: { in: "factory", at: "x-daychain.panels" }, who: "owner", guard: null, state: "read", from: "now", words: "dashboard widget overview",
  },

  // ── Organization ──
  {
    key: "policy.required", page: "organization", title: "Shared parts that every factory must use", says: "The import without which no factory starts on this machine.",
    does: "Only whoever manages this machine can change it.", holds: { is: "screen", screen: "shared parts" }, standard: null,
    lives: { in: "policy", at: "required" }, who: "machine", guard: null, state: "followed", from: "now", words: "policy required company",
  },
  {
    key: "enforced.keep", page: "organization", title: "Fixed protections", says: "Protections that no factory may weaken, not even with a yes of its owner.",
    does: "The value of the organization is the limit.", holds: { is: "list", of: "name", none: "None" }, standard: [],
    lives: { in: "factory", at: "x-daychain.enforced.keep" }, who: "nobody", guard: null, state: "followed", from: "now", words: "policy enforced company locked",
  },
  {
    key: "enforced.harnesses", page: "organization", title: "Programs that may run models", says: "The only programs a factory may use.",
    does: "A factory with another one does not start.", holds: { is: "list", of: "name", none: "Not limited" }, standard: null,
    lives: { in: "factory", at: "x-daychain.enforced.harnesses" }, who: "nobody", guard: null, state: "followed", from: "now", words: "policy allowed claude codex",
  },
  {
    key: "enforced.providers", page: "organization", title: "Model services that may be used", says: "The only model services a factory may use.",
    does: "A factory with another one does not start.", holds: { is: "list", of: "name", none: "Not limited" }, standard: null,
    lives: { in: "factory", at: "x-daychain.enforced.providers" }, who: "nobody", guard: null, state: "followed", from: "now", words: "policy allowed provider",
  },
  {
    key: "enforced.hosts", page: "organization", title: "Addresses that may be opened", says: "The only addresses a factory may open.",
    does: "A factory with another one does not start.", holds: { is: "list", of: "host", none: "Not limited" }, standard: null,
    lives: { in: "factory", at: "x-daychain.enforced.hosts" }, who: "nobody", guard: null, state: "followed", from: "now", words: "policy allowed network",
  },
  {
    key: "enforced.connectors", page: "organization", title: "Services that may be connected", says: "The only addresses that a connected service may be at or reach.",
    does: "A factory that connects to another one does not start.", holds: { is: "list", of: "name", none: "Not limited" }, standard: null,
    lives: { in: "factory", at: "x-daychain.enforced.connectors" }, who: "nobody", guard: null, state: "followed", from: "now", words: "policy allowed tools mcp",
  },
  {
    key: "enforced.sources", page: "organization", title: "Where shared parts may come from", says: "The only places that shared parts may come from. Those of Daychain itself are always allowed.",
    does: "A factory with parts from elsewhere does not start.", holds: { is: "list", of: "name", none: "Not limited" }, standard: null,
    lives: { in: "factory", at: "x-daychain.enforced.sources" }, who: "nobody", guard: null, state: "followed", from: "now", words: "policy allowed imports plugins skills",
  },
  {
    key: "enforced.images", page: "organization", title: "Where computers may come from", says: "The only registries from which the system of a computer may be taken.",
    does: "A factory with a computer from elsewhere does not start. It counts for the programs of connected services too.", holds: { is: "list", of: "host", none: "Not limited" }, standard: null,
    lives: { in: "factory", at: "x-daychain.enforced.images" }, who: "nobody", guard: null, state: "followed", from: "now", words: "policy docker registry",
  },
]

// ── Finding the entry of a key ───────────────────────────────────────────────

const NAMES: Record<string, string> = { project: "(?:[^/:]+:)?[^/]+/[^/]+", worker: "(?:@[^/]+/)?[^/]+", model: ".+", check: ".+", skill: ".+", gate: ".+" }
const shapes = settings
  .map(setting => ({ setting, plain: setting.key.replace(/<\w+>/g, "").length, shape: new RegExp(`^${setting.key.replace(/<(\w+)>|[.*+?^${}()|[\]\\]/g, (found, name?: string) => (name ? `(?<${name}>${NAMES[name] ?? "[^/]+"})` : `\\${found}`))}$`) }))
  // The one with the most fixed letters fits best: "workers/coder/runner" is a worker and not a project.
  .sort((a, b) => b.plain - a.plain)

export const guardsOf = ({ guard }: Pick<Setting, "guard">): readonly ProtectionKey[] => (guard === null ? [] : typeof guard === "string" ? [guard] : guard)
/** Whether changing it does something today. Only these are offered; the others are shown where the files have them, with the reason. */
export const works = ({ state }: Pick<Setting, "state">): boolean => state === "followed" || state === "partly"

/** The entry for a key as the resolver writes it, for example "acme/shop/checks/test". Null when the map does not know it. */
export const settingOf = (key: string): Setting | null => shapes.find(({ shape }) => shape.test(key))?.setting ?? null
/** What stands in a real key for the names in <>: { project: "acme/shop", check: "test" }. */
export const namesIn = (key: string): Record<string, string> => ({ ...shapes.map(({ shape }) => shape.exec(key)).find(Boolean)?.groups })

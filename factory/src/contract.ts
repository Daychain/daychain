// The framework's shared definitions: what a factory is once its files are put
// together, and what the owner has to approve. The files themselves are those of
// the Open Factory Spec; their form is in factory/spec and is not repeated here.
// Only what stands under "x-daychain" is described in this file. The resolver
// (factory/), the command (cli/) and later the engine, the service and the app
// build against it. Types only. docs/framework.md says why.
//
// The rule that shapes the rest: files are data. They are read once into memory,
// put together, checked, and compared with what the owner approved. Only that one
// copy is ever used. Nothing here runs code that comes from a tree or an import.

import type { ConnectorPin, ResolvedConnector } from "../../extend/contract"
import type { Checkpoint, Id, Millis, ModelFacts, ModelPick, Principal, Profile, Provider, Recipe, Role } from "../../engine/src/contract"
import type { TalkRules, Voice } from "../../engine/src/talk/types"

export type { Checkpoint, Id, Millis, ModelFacts, ModelPick, Principal, Profile, Provider, Recipe, Role, TalkRules, Voice }

/** "sha256:" and 64 hexadecimal digits. */
export type Digest = `sha256:${string}`

/** What a setting can hold. */
export type Value = string | number | boolean | null | Value[] | { [name: string]: Value }

// ── What Daychain adds to the files, under "x-daychain" ──────────────────────
// The values in `budgets`, `limits`, `routing` and `autonomy` merge one by one,
// `providers` and `models` merge by name, the lists in `paths` join, everything
// else replaces what an earlier layer says. "x-daychain" in any place that is not
// here is an error. What nobody says is what settings/standard.yaml of the box
// says, also in a factory that does not import it.

/** In factory.yaml, and in settings/<name>.yaml of a shared source. */
export type FactoryExtras = {
  /** Branch the factory merges into. */
  branch?: string
  /**
   * About the reviewer, the signer and whoever checks the agreed list; not about the tester and the user tester.
   * "other-model": never a model that worked on it. "same-model": it may be, in a fresh session. Another one is still preferred when there is one.
   */
  judges?: "other-model" | "same-model"
  budgets?: Partial<Budgets>
  limits?: Partial<Profile["limits"]>
  routing?: Partial<Profile["routing"]>
  /** What no stage covers. Everything else that a person decides is a gate in the blueprint. */
  autonomy?: Partial<Record<"intake" | "lesson" | "extend", "ask" | "auto">>
  /** For every repository. */
  paths?: Paths
  /** Where models come from, by a name of your own: small letters, digits and dashes. An entry replaces an earlier one of that name as a whole; the others stay. */
  providers?: Record<string, Provider>
  /** What is known about a model that its provider does not say. The name is written as in `model`, for example "here/qwen3-coder". */
  models?: Record<string, ModelFacts>
  skills?: Skills
  /** One or two sentences on how the team speaks, and in which language. */
  manner?: string
  /** What colleagues write to each other in: "de", "pt-BR". Left out, the language of the first wish. People are always answered in their own. */
  language?: string
  /** How much colleagues talk. The values merge one by one, and none of them makes the factory less careful, so they need no approval. */
  talk?: TalkExtras
  brand?: { /** Left out, the factory's own `name`. Shared settings can say this and not `name`. */ name?: string; /** .svg or .png, relative to the tree or to the shared source it stands in. */ logo?: string; /** "#rrggbb" */ accent?: string }
  panels?: Panel[]
  /** Counts only when this machine's policy requires the import it came with. Then nothing replaces it, also not a value in the tree. */
  enforced?: Enforced
}

export type TalkExtras = {
  /** Off: they write to each other only when work is sent back. */
  between?: Switch
  /** Whether people see "Mara" or "Coder 1". */
  names?: "people" | "roles"
  voices?: Switch
  /** One model for everybody who talks, written as in `model` of a worker. Null or left out: each with the model of its own work. */
  model?: string | null
  /** For colleagues in a day, and for the Orchestrator. Both are part of budgets.dayUsd. */
  usdPerDay?: number
  usdForQuin?: number
}
/** YAML has two ways to say it. */
export type Switch = boolean | "on" | "off"
export type VoiceExtras = { /** One or two sentences: "You are quick and practical." */ is: string; /** Two sentences that this one would say. */ sounds?: string[]; /** A longer character in a file beside the worker, for example voices/mara.md. */ more?: string }

/** In an entry of `repositories`. */
export type RepositoryExtras = {
  /** Its computer. The spec has a runner per worker only. Left out, `workerDefaults.runner` counts. */
  runner?: string
  branch?: string
  /** Joined with those of the factory. */
  paths?: Paths
  publishing?: Publishing
}

/** In runners/<name>.yaml. */
export type RunnerExtras = {
  /** Commands as lists of words, never through a shell. */
  checks?: Recipe["checks"]
  /** The check that a merge has to pass. Left out, the only check, or the one called "test". Without any of these the runner is refused. */
  gate?: string
  services?: Partial<Recipe["services"][number]>[]
  workdir?: string
  env?: Recipe["env"]
  /** Besides `instanceShape`. */
  limits?: Partial<Pick<Recipe["limits"], "pids" | "minutes" | "diskMb">>
}

/** In workers/<name>/worker.md. */
export type WorkerExtras = {
  /** First names in seat order. No name is used twice in a factory. */
  names?: string[]
  /** How each of them sounds, by first name. "others" is for everybody of this worker without a voice. They merge by name. No judge at work ever gets one, so they need no approval. */
  voices?: Record<string, VoiceExtras>
  /** Stronger models for work that was refused or is hard, the next one first. The worker's own `model` or `harness` is where it starts. */
  ladder?: (string | HarnessChoice)[]
}

/** In a stage of a blueprint: the step of the engine that carries it out. docs/open-factory-spec.md, section 4, says which blueprints run. */
export type StageExtras = { step?: Step }
/** In automations/<name>/automation.md. Left out, whoever switches it on says it. */
export type AutomationExtras = { limits?: { usdPerRun: number; runsPerDay: number } }

export type Step = "understand" | "agree" | "plan" | "test" | "build" | "take_over" | "check" | "review" | "sign" | "land" | "rescue" | "try" | "report"

export type Budgets = Profile["budgets"] & {
  /** For a goal that names no budget of its own. */
  goalUsd: number
  /** What the factory may spend in a day on what it makes for itself. A part of `dayUsd`, and not on top of it. */
  extendUsd: number
}

/** How finished work reaches the main branch: a request that waits for somebody, one that goes in after the owner's yes, or one that goes in when everything is green. */
export type Publishing = "draft" | "approval" | "auto"

export type Skills = {
  /** Nobody is offered these, and their text stays where it is. By its name, or as "@alias/name" for the one of that import alone. A later layer replaces the list. */
  off?: string[]
  /** Who is offered one, in the place of those whom it names itself: "@daychain/handing-over": [coder]. This way a skill of a shared part can be given to others without a copy of it. */
  roles?: Record<string, string[]>
}

/** Globs, relative to a repository. */
export type Paths = Partial<Profile["paths"]> & {
  /** A change that stays inside these needs no test first. */
  untested?: string[]
  /** Takes an entry of an earlier layer out of whichever list it is in. */
  off?: string[]
}

/** The spec's own `harness`, with the provider it lacks. */
export type HarnessChoice = { type: string; model: string; reasoningLevel?: string | null; "x-daychain"?: { provider?: string } }

/** What an organization does not let its factories weaken, not even with their owner's approval. */
export type Enforced = {
  /** For these the import's own value is the limit. */
  keep?: ProtectionKey[]
  /** The only ones that may be used. Left out means that it does not say. */
  harnesses?: string[]
  providers?: string[]
  hosts?: string[]
  /** Exact names of the hosts that a connector may reach. */
  connectors?: string[]
  /** Where shared parts may come from: "github.com:acme", or one repository of it. The box is always allowed. */
  sources?: string[]
  /** Registries that the system of a computer and the program of a connector may come from: "docker.io", or "ghcr.io/acme". */
  images?: string[]
}

/** A question from a fixed list, shown with the app's own components as plain text. */
export type Panel = {
  name: string
  title: string
  ask: "goals" | "tasks" | "agents" | "changes" | "decisions" | "spend"
  /** Keeps the records whose field has this value, for example { status: "in_review" }. */
  where?: Record<string, string>
  show: "list" | "board" | "table" | "number" | "chart"
}

// ── Layers ───────────────────────────────────────────────────────────────────

/** From first to last. A later layer wins. The factory in the box is an import like any other; "daychain" is what the program itself takes when nobody says anything. */
export type Layer = "daychain" | "import" | "factory" | "machine"

/** Where a value was set. */
export type Origin = {
  layer: Layer
  /** Alias of the import, for the layer "import". */
  alias: string | null
  /** Relative to the tree, to the shared-source directory, or to the state folder. Null for a value of the program, and for what the owner set in the app. */
  file: string | null
  /** From 1. Null when it is not known. */
  line: number | null
  /** Set when the owner chose the value in the app. The layer is then "machine". */
  chosen: { by: Principal; at: Millis } | null
}

/** One line of `config:show`. */
export type Setting = {
  /** For example "budgets.dayUsd", "workers/coder/model", "workers/reviewer/instructions", "blueprint/agree/gates/your_yes" or "acme/shop/checks/test". */
  key: string
  /** The project it is about. Its id is the first part of `key`. Null for the whole factory. */
  project: string | null
  value: Value
  origin: Origin
  /** Values of earlier layers that this one replaced, the nearest first. */
  under: { value: Value; origin: Origin }[]
  /** False when it is read and checked but the running factory does not follow it yet. */
  followed: boolean
  /** True when it is part of something that waits for the owner's yes. */
  waits: boolean
}

// ── Beside the files of the spec ─────────────────────────────────────────────

/** `daychain.lock.json`, next to factory.yaml. Written by the command, never by hand. A tree from somewhere else has none: then every import has to be locked with updateImports() before it can be resolved. */
export type Lock = {
  version: 1
  /** The Daychain this factory was last set up or upgraded with. An older one refuses to start it. */
  daychain: string
  /** Every shared source, also those that a shared source names itself. */
  sources: LockedSource[]
  ejected: Ejected[]
  /** What each connector offered when it was tried. Left out when there is none. */
  connectors?: ConnectorPin[]
}

export type LockedSource = {
  /** Null when another shared source names it. */
  alias: string | null
  /** In one spelling, whatever the import wrote, a mapping included: host, owner, repository, for example "github.com:acme/shared-components". Without a host it is that of the factory's only forge, or else github.com. */
  source: string
  /** The directory in it, "" for the whole repository. */
  path: string
  /** What the import asks for: a branch, a tag or a commit. Null for the default branch. */
  ref: string | null
  /** What it was then. Nothing moves until someone updates. Null for the factory in the box, which comes with the program, and for a local folder without git. */
  commit: string | null
  /** Over the names and contents of all files in the directory. */
  digest: Digest
}

/** A part of an import that was copied into the tree to change it. The state folder keeps the original by its digest, so an upgrade can show what changed in it. */
export type Ejected = { /** For example "workers/@daychain/reviewer/worker.md". */ file: string; /** As in LockedSource. */ source: string; from: Digest; original: Digest }

/** `policy.yaml` in the state folder. Written by the owner of the machine or by the organization's device management. It covers every factory here. When it cannot be read, no new work starts. */
export type Policy = {
  version: 1
  /** A factory that does not import this, in one of these versions, does not start. What it asks for counts as approved. */
  required: { source: string; path: string; digests: Digest[] } | null
  /** Values above these are cut, without a question. */
  ceilings: Partial<{ dayUsd: number; slots: number; memoryGb: number; vcpus: number }>
}

/** `places.yaml` in the state folder: where each repository is on this machine, by the `id` of its ResolvedProject. Not used for a tree inside its project. */
export type Places = { version: 1; repositories: Record<string, string> }

/** `models.yaml` in the state folder: where the models come from that a factory only calls by name. */
export type MachineModels = { version: 1; providers: Record<string, Provider>; names: Record<string, ModelChoice> }

/** The things the app can set directly. Everything else it changes is a change of files. Publishing is not one of them: that is always a person's decision. */
export type ChoiceKey = "budgets.dayUsd" | "budgets.extendUsd" | "autonomy.extend" | `autonomy.${Exclude<Checkpoint, "publish">}`
/** The person made this choice, so it needs no second approval, until an earlier layer becomes stricter than `floor`. An enforced rule or a ceiling that comes later cuts it. */
export type Choice = { key: ChoiceKey; value: number | "ask" | "auto"; floor: Value; by: Principal; at: Millis }

// ── The factory as it is ─────────────────────────────────────────────────────

export type ResolvedFactory = {
  /** Over everything below. The engine records it with each attempt. */
  digest: Digest
  /** Version of Daychain that put it together. */
  daychain: string
  name: string
  description: string
  /** "inside" is `.daychain/` in its one project. "separate" is a repository of its own. */
  tree: "inside" | "separate"
  /** One for each entry of `repositories`, except the one that holds a separate tree. Each gets an engine of its own. */
  projects: ResolvedProject[]
  /** Every effective worker, those of imports included. Exactly one is the foreman. */
  workers: ResolvedWorker[]
  blueprint: ResolvedBlueprint
  /** What each role of the engine is told, and by which worker. Roles without a stage of their own take the worker of the box. */
  crew: Record<Role, Seat>
  /** When there is one model for everything and only Daychain itself says "other-model", this is "same-model", and it waits for the owner's yes like any weaker value. When a person or an organization wrote "other-model", the factory is refused and the problem names the worker that needs another model. */
  judges: "other-model" | "same-model"
  budgets: Pick<Budgets, "goalUsd" | "dayMinutes" | "extendUsd">
  skills: { /** Names that nobody is offered. */ off: string[] }
  /** What the owner decides that is not about one project. The rest is in each profile. */
  autonomy: { /** Whether a skill or check that the factory made and tried goes in by itself. What reaches something new always asks. */ extend: "ask" | "auto" }
  providers: Record<string, Provider & { origin: Origin }>
  models: Record<string, ModelFacts>
  manner: string
  /** Null when nobody said one. */
  language: string | null
  talk: TalkRules
  brand: { name: string; logo: { type: "image/svg+xml" | "image/png"; base64: string } | null; accent: string | null }
  panels: Panel[]
  /** Services outside that agents may use, and exactly what they may do there. */
  connectors: ResolvedConnector[]
  /** Read and checked, so that people see them. None of it runs yet. */
  shown: { automations: Shown[]; webhooks: Shown[]; scorers: Shown[]; benchmarks: Shown[]; integrations: string[]; mcpServers: string[] }
  sources: LockedSource[]
}

export type ResolvedProject = {
  /** "owner/name", with the forge in front when the factory has more than one. */
  id: string
  /** Null when nobody has said where it is on this machine. Then no engine starts for it. */
  path: string | null
  /** The spec's own word: its engine is only started when there is work for it. */
  deferred: boolean
  /** The runner its computer comes from. */
  runner: string
  /** What the engine is started with, passed by its own parseProfile() and validateRecipe(). Every value is filled in, so the engine's own defaults never apply. `repo` is "" while `path` is null. */
  profile: Profile
  untested: string[]
  /** Read and protected. The engine has no way to a forge yet, so finished work stays in the factory's branch. */
  publishing: Publishing
}

export type ResolvedWorker = {
  /** "coder", or "@daychain/coder" for one that comes from an import. */
  name: string
  role: "foreman" | "triage" | "spec" | "implement" | "review" | "verify" | "custom"
  description: string
  /** Where it starts, then its ladder. */
  picks: SourcedPick[]
  names: string[]
  /** By first name, and "others". The longer text is in it, not its file. */
  voices: Record<string, Voice>
  /** The whole text, slots filled in. */
  instructions: string
  /** Every file that has a part in the text, the first layer first. */
  origins: Origin[]
}

/** The engine's own pick, and the provider that serves it. Null is the program's own sign-in. An empty `effort` or `model` leaves the choice to the harness. */
export type SourcedPick = ModelPick & { provider: string | null }

export type Seat = { worker: string; instructions: string; skills: Skill[] }

export type Skill = {
  name: string
  description: string
  body: string
  /** Other files in its folder, by path inside it. */
  files: { path: string; text: string }[]
  origin: Origin
}

/** Roles whose word decides whether work is good. What they are told is protected. */
export type JudgeRole = Extract<Role, "tester" | "reviewer" | "signer" | "user_tester">

export type ResolvedBlueprint = {
  /** Null when the factory has none. Then Daychain works by the one in the box, with the workers of the box. With workers of its own such a factory is refused, because they would be left out. */
  from: Origin | null
  stages: ResolvedStage[]
  /** Names of the stages work can begin with. */
  start: Edge[]
}
export type ResolvedStage = {
  name: string
  label: string
  /** Stages it is nested in, the outermost first. */
  within: string[]
  worker: string
  step: Step | null
  inputs: string
  outputs: string
  prompt: string
  gates: { name: string; when: string | null; prompt: string; outputs: string; origin: Origin }[]
  to: Edge[]
}
/** `when` is null for a transition without a condition. */
export type Edge = { stage: string; when: string | null }

export type Shown = { name: string; description: string; digest: Digest; origin: Origin }

// ── Protections ──────────────────────────────────────────────────────────────

/**
 * What makes a value stricter.
 * - lower: a smaller number. No limit at all is the weakest.
 * - ask: "ask" is stricter than "auto". Of the ways to the main branch "draft" is the strictest, then "approval".
 * - other: "other-model" is stricter than "same-model".
 * - more: a list with more entries. Taking one out is weaker.
 * - fewer: a list with fewer entries. Adding one is weaker.
 * - kept: named entries. Adding one is fine; changing or removing one asks.
 * - any: there is no order, so every difference asks.
 */
export type Direction = "lower" | "ask" | "other" | "more" | "fewer" | "kept" | "any"

/** Every protection that a file can touch. A key that is not here can be changed without a question. */
export type Directions = {
  /** Source, commit and digest of each. */
  sources: "any"
  /** Each by its whole address, for example "github.com:acme/todo", and the folder the factory is in when that belongs to none of them: `{ folder: address or null }`. So a yes does not stay behind for another project that takes the place of this one. */
  repositories: "fewer"
  branch: "any"
  /** Stages with their texts, transitions and who staffs them. The gates of the steps `agree` and `land` are under "autonomy" and "gates". */
  blueprint: "any"
  /** The gates of the steps `agree` and `land` by "stage/gate": when they ask, what they show and which answers they know. */
  gates: "kept"
  judges: "other"
  /** For each JudgeRole its models: where it starts, then its ladder. */
  "judges.models": "any"
  /** For each JudgeRole its instructions, the manner and the skills it gets. */
  judging: "any"
  "budgets.dayUsd": "lower"
  "budgets.dayMinutes": "lower"
  "budgets.extendUsd": "lower"
  "limits.diffLines": "lower"
  "limits.scopeGrowth": "lower"
  "autonomy.intake": "ask"
  "autonomy.plan": "ask"
  "autonomy.change": "ask"
  "autonomy.merge": "ask"
  "autonomy.lesson": "ask"
  "autonomy.extend": "ask"
  /** What stands below is for each repository, except harnesses, providers and prices. */
  "paths.locked": "more"
  "paths.sensitive": "more"
  "paths.promises": "more"
  "paths.untested": "fewer"
  /** Model programs and providers in use by any worker: they decide who receives the source code. */
  harnesses: "fewer"
  /** Each as its name, `url`, the name of its key and `local`. The same name with another address is another entry. */
  providers: "fewer"
  /** What files say a model costs. The limit of a day counts with it, so a price of zero would take that limit away. */
  prices: "any"
  "computer.gate": "any"
  "computer.checks": "kept"
  "computer.image": "any"
  "computer.workdir": "any"
  "computer.setup": "any"
  "computer.services": "any"
  "computer.env": "any"
  "computer.secrets": "fewer"
  "computer.hosts": "fewer"
  /** Only where it is not "draft": a request that waits for a person needs no yes. */
  publishing: "ask"
  /** What allowed() in extend/src/connect/pin.ts makes of the connectors: each address, key, tool and role is an entry of its own. */
  connectors: "fewer"
}
export type ProtectionKey = keyof Directions

export type Protection<D extends Direction = Direction> = {
  stricter: D
  /** Fixed words for the approval screen, for example "What it may spend in a day". Never taken from a brand, a team, an import or a model. */
  label: string
  /** What can happen when it is weaker, in one sentence. */
  risk: string
}
/** The resolver has one constant of this type, so none can be forgotten or turned around. */
export type Protections = { readonly [K in ProtectionKey]: Protection<Directions[K]> }

// ── Approval ─────────────────────────────────────────────────────────────────

/**
 * One difference that waits for the owner. It is raised when
 * - the value is weaker than the approved one, or different where there is no order;
 * - or it is weaker than its floor, and the floor has become stricter since the approval.
 * With no approval yet, every protected value is listed. What a required import
 * asks for, and the owner's own choices in the app, are not asked about. Neither is
 * something that this Daychain protects and an earlier one did not, as long as it is
 * what the factory worked with already.
 */
export type Ask = {
  key: ProtectionKey
  /** The repository it is about, or null for the whole factory. */
  project: string | null
  why: "first" | "weaker" | "changed"
  /** The approved value. Null when there is none. */
  before: Value
  after: Value
  /** The difference in Daychain's own words, one line each. Text from files is quoted, with unusual characters made visible. */
  says: string[]
  origin: Origin
  /** False when the engine does not follow any of it yet. */
  followed: boolean
}

/** `floor` is the strictest value of the layers below the one that won. */
export type ApprovedValue = { key: ProtectionKey; project: string | null; value: Value; floor: Value }

/** Kept in the state folder. A factory has at most one; an older one never counts again. */
export type Approval = {
  /** Made by this machine. Never read from the tree, so an approval cannot be copied to another one. */
  factory: Id
  /** Over `values`, `sources` and `daychain`. */
  digest: Digest
  /** All protected values, not only the weaker ones. */
  values: ApprovedValue[]
  sources: LockedSource[]
  daychain: string
  by: Principal
  at: Millis
  via: "terminal" | "app"
}

// ── Results ──────────────────────────────────────────────────────────────────

export type Problem = {
  /**
   * - error: the files break the spec or cannot be read.
   * - refused: the spec allows it, but Daychain would have to do something else than it says, so no work starts. Only when something uses that part; otherwise it is shown.
   * - shown: read and checked, not followed yet. Work goes on without it.
   * - warning: worth knowing.
   */
  level: "error" | "refused" | "shown" | "warning"
  /** As in Origin. Null when it is not about one file. */
  file: string | null
  line: number | null
  /** Names the part, for example "hooks" or "the runner of the worker reviewer". */
  what: string
  fix: string
  /** Section of the Open Factory Spec it comes from, for example "5.3". Null when it is Daychain's own rule. */
  spec: string | null
}

export type Resolution = {
  /**
   * - ready: the files are approved and in force.
   * - waiting: they are fine, but something in them waits for the owner.
   * - refused: they are valid, but Daychain cannot run them as they are.
   * - broken: they cannot be used.
   * Except when ready, work goes on with `inForce`, or does not start when that is null.
   */
  state: "ready" | "waiting" | "refused" | "broken"
  /** `id` is null until the machine has met the factory: at the first apply() or approve(). */
  factory: { id: Id | null; tree: string }
  /** What the files say now. Null when state is "broken". */
  asked: ResolvedFactory | null
  /** What the factory works with: the last approved one as a whole, never a mix. */
  inForce: ResolvedFactory | null
  /** Of `asked`, sorted by key. Empty when that is null. */
  settings: Setting[]
  asks: Ask[]
  /** Give this to approve(). Null unless state is "waiting". */
  toApprove: Digest | null
  approval: Approval | null
  problems: Problem[]
}

/** For what a person can put right. Anything else is thrown. */
export type Result<T> = { ok: true; value: T } | { ok: false; problems: Problem[] }

// ── What the command may call ────────────────────────────────────────────────

export type Where = {
  /** Absolute path of the folder with factory.yaml, for example ".../todo/.daychain". For setUp() it does not exist yet. */
  tree: string
  /** Absolute path of the state folder, DAYCHAIN_HOME. */
  home: string
}

/** What the person can say better than the files do. `start` needs `port`. */
export type Said = { check?: string; start?: string; port?: number; image?: string }

/** What a look at a repository shows. Nothing in it is run. */
export type Found = {
  /** It already has a `.daychain/`. */
  factory: boolean
  /** "local" and the name of the folder when the repository has no address of its own yet. */
  repository: { owner: string; name: string; codeForge: string | null }
  /** A sentence from the README. Text from the repository: show it to the person before it is used. */
  about: string | null
  /** For people: "Node with pnpm". Null when nothing is known. */
  made: string | null
  /** The file the recipe was worked out from, for example "package.json". */
  from: string | null
  recipe: Recipe | null
  /** "test" when there is one, otherwise "build". Null when neither was found. */
  gate: string | null
  /** What was assumed or not found, in plain sentences. */
  notes: string[]
}

/** One model of one source, as a person picks or types it. `provider` is null for a program's own sign-in. */
export type ModelChoice = { harness: string; provider: string | null; model: string; effort: string }

export type Preset = "careful" | "balanced" | "hands-off"

export type Answers = {
  name: string
  about: string
  preset: Preset
  dayUsd: number
  /** Does the work. Any model, also one nobody has heard of. */
  maker: ModelChoice
  /** Judges the work. Null when it is the same model; the person was told in plain words that this is a weaker check, and approve() asks for the yes. */
  judge: ModelChoice | null
  /** Those that `maker` and `judge` name and that are typed in here. */
  providers: Record<string, Provider>
  /** A project to begin from, for `new`. Null for a repository that exists. */
  starter: "web" | "api" | "cli" | null
}

/** A change to files that has not been made yet. The command shows it, then calls apply(). */
export type Change = {
  files: FileChange[]
  /** What it does, in plain sentences. */
  says: string[]
}
export type FileChange = {
  /** Relative to the repository the tree is in. */
  path: string
  /** Null removes the file. */
  content: string | Uint8Array | null
  /** The file as it was when the change was worked out. Null when there was none. */
  before: Digest | null
}

/** A change, tried out on a copy in memory. One that would break something is refused instead. */
export type Tried = {
  change: Change
  /** What the settings of the factory say differently afterwards. */
  differences: { key: string; says: string[] }[]
  /** What agents are told differently: every line of the words of each worker, and of each skill that somebody gets. See told.ts. */
  told: { key: string; says: string[] }[]
  /** What the owner would be asked because of this change, and was not asked before it. */
  asks: Ask[]
  /** What is wrong with the factory afterwards, also what was wrong before. */
  problems: Problem[]
}

/** Words that people use again and again, with blanks. They stand in requests/<id>.md, with a title above them. Nothing is done with them by itself. */
export type SavedRequest = {
  id: string
  title: string
  /** A blank is written {{name}}. */
  text: string
  blanks: string[]
  /** Changes when the title or the text does. */
  version: string
}

/** What the files of the factory said at one moment, as this machine kept it. */
export type Earlier = {
  id: Digest
  at: Millis
  /** What the change to it did, in plain sentences. */
  says: string[]
  /** Nothing was wrong with it and nothing waited for a yes. */
  counted: boolean
  /** The files say this now. */
  now: boolean
}

/** What somebody says about a new part who never writes a file. */
export type Described = {
  /** What it is for, in a sentence. Of a skill, agents read only this until they open it, so it says when it helps. */
  about?: string
  /** What a worker is told, or what a skill says to do. */
  says?: string
  /** Of a worker: the model it begins with, then the stronger ones. */
  models?: ModelChoice[]
  /** Of a skill: who gets it. Left out: everybody who makes things. */
  roles?: string[]
}

/** What another meaning of a model's name does to one factory. */
export type Naming = {
  /** Who gets other models, whoever judges first. */
  roles: { role: Role; judges: boolean; before: ModelChoice[]; after: ModelChoice[] }[]
  /** What an owner is asked there because of it. Until the yes everything there goes on as it was. */
  asks: Ask[]
  /** Why that factory could not work with it. */
  problems: Problem[]
}

export type Upgrade = {
  from: string
  to: string
  /** What is different in this factory, compared with the approved one. */
  differences: { key: string; says: string[] }[]
  /** Copied files whose original is different in this version, and what is different in it. The copy in the tree stays as it is. */
  ejected: { file: string; says: string[] }[]
  /** Moves the import of the box and the lock file to this version. */
  change: Change
}

/**
 * Everything the command may use. factory/src/index.ts exports one function or
 * constant for each member, under the same name.
 *
 * Only apply() writes to the repository. Only apply(), approve(), withdraw(),
 * choose(), place() and name() write to the state folder; addImport() and
 * updateImports() keep the copy they fetched there, by its digest. Only these two
 * use the network, and for the factory in the box nothing does.
 */
export interface FactoryModule {
  /** Of this Daychain, for example "1.2.0". */
  readonly version: string
  /** Version of the Open Factory Spec it reads: "0.2.0". */
  readonly spec: string
  readonly protections: Protections
  /** The copy of packs/daychain that the program carries. An import is taken for it by its source, path, ref and digest, never by its alias. apply() also keeps it in the state folder, so that a newer program can still run a factory that was not upgraded. Where that copy is missing, the problem says to upgrade. */
  readonly box: LockedSource

  /** Reads every layer once and puts them together. Faults in files are problems, never exceptions. */
  resolve(where: Where): Promise<Resolution>
  /** For `new` and `init`, before any question. The folder does not have to exist yet. */
  look(project: string, said?: Said): Promise<Result<Found>>
  /** The files of a new factory. Refuses when there already is one. */
  setUp(where: Where, found: Found, answers: Answers): Promise<Result<Change>>

  /** With `text` as the whole file or as what somebody says about it, or else a short example that works. A worker of the box, for example "coder", gets a file that adds to it. */
  make(where: Where, part: "worker" | "skill" | "runner", name: string, text?: string | Described): Promise<Result<Change>>
  /** What edit() would write over, as it stands in the file. Null when the factory has nothing of its own under that name. */
  mine(where: Where, part: string): Promise<{ file: string; text: string } | null>
  /** Every part that the factory has of its own, also one that nobody uses yet: `kind` is "worker", "skill", "runner" and so on, `name` as edit() takes it after the folder. */
  owned(where: Where): Promise<{ kind: string; name: string; file: string; text: string }[]>
  /**
   * Writes a part of the factory's own anew, with `text` as the whole file: "workers/designer", "skills/prices", "runners/own", "blueprint", "factory",
   * or a file by its path, such as "skills/prices/examples.md". Also puts right what is broken. A part of an import is refused: make() adds to it, eject() copies it.
   */
  edit(where: Where, part: string, text: string): Promise<Result<Tried>>
  /** Takes a part of the factory's own away, with everything in its folder. The part of an import that it stood in for counts again. Refused while something still uses it. */
  remove(where: Where, part: string): Promise<Result<Tried>>
  /** The saved requests that can be read, by title. What is wrong with another one is a warning of resolve(). */
  requests(where: Where): Promise<SavedRequest[]>
  /** Saves one, new or in the place of the one with that `id`. Without an `id` it is made from the title. */
  saveRequest(where: Where, request: { id?: string; title: string; text: string }): Promise<Result<Tried & { id: string }>>
  /** The words with every blank filled in. Starts nothing. remove() takes one away: "requests/weekly-report". */
  fillRequest(where: Where, id: string, blanks: Record<string, string>): Promise<Result<string>>
  /** What the files said before, the newest first: up to 40 versions, from the first change on. Files with a mistake in them are not kept. */
  history(where: Where): Promise<Earlier[]>
  /** The files as they were at one of these moments, tried out like every other change. Null: as they last counted before now. Going back can itself be taken back. */
  back(where: Where, id: Digest | null): Promise<Result<Tried>>
  /** Copies a part of an import into the tree, whole: "workers/coder", "runners/node", "skills/handing-over" or "blueprint". Plain names of its neighbours become "<alias>/<name>", because in a tree a plain name means a part of the tree, and empty slots such as {{additional_instructions}} go. */
  eject(where: Where, part: string): Promise<Result<Change>>
  /** `source` as the spec writes it: "github.com:acme/shared-components@v2". Without `bundles` nothing is selected yet and the result says what there is. */
  addImport(where: Where, alias: string, source: { source: string; path: string; bundles: string[] }): Promise<Result<Change>>
  removeImport(where: Where, alias: string): Promise<Result<Change>>
  /** Moves the lock to what each ref points at now. All imports when `alias` is null. When this machine lacks a locked copy, it only fetches exactly that one, moves nothing, and says when the ref points at another commit now. */
  updateImports(where: Where, alias: string | null): Promise<Result<Change>>
  upgrade(where: Where): Promise<Result<Upgrade>>

  /** A change that any of these worked out, with what it makes different and what the owner is asked because of it. Refused when it would break something. */
  weigh(where: Where, change: Change): Promise<Result<Tried>>
  /** Makes the change as a whole or not at all. Refuses links, paths outside the repository, and files that changed since. */
  apply(where: Where, change: Change): Promise<Result<Resolution>>

  /**
   * Records the owner's yes to exactly what was shown. Refuses when `digest` is
   * no longer what the files ask for. The caller makes sure a person said it: at a
   * real terminal, or signed in to the app as an owner. No flag may lead here.
   */
  approve(where: Where, yes: { digest: Digest; by: Principal; via: Approval["via"] }): Promise<Result<Resolution>>
  /** Takes the approval back. No new step starts until there is another one. */
  withdraw(where: Where): Promise<void>

  /** Says where a repository is on this machine: a project of a factory in a repository of its own, or a shared source that is read from a folder instead of the network. */
  place(where: Where, repository: string, path: string): Promise<Result<Resolution>>
  /** What name() would make different in this factory. Nothing is written. */
  naming(where: Where, model: string, from: { choice: ModelChoice; provider: Provider | null } | null): Promise<Result<Naming>>
  /** Says where a model comes from that the factory only calls by name, for every factory on this machine. Null takes it back. */
  name(where: Where, model: string, from: { choice: ModelChoice; provider: Provider | null } | null): Promise<Result<Resolution>>
  /** For the service, when an owner sets a limit or a checkpoint in the app. A null value takes the choice back. */
  choose(where: Where, choice: { key: ChoiceKey; value: Choice["value"] | null; by: Principal }): Promise<Result<Resolution>>
}

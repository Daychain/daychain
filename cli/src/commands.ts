// The commands of this folder: this computer, and the files of the factory you are in. Those that work with a running factory are made from the
// catalogue; all.ts puts the two together. What a command does is loaded when it is called, so that a small one answers at once.

import type { Called, Context, Outcome } from "./context"

export type Option = { /** What it takes, for example "<name>". Left out, it takes nothing. */ takes?: string; many?: true; about: string }
export type Command = {
  name: string
  /** A second name for daily use: `daychain goal` for `daychain goals:create`. */
  short?: string
  takes: string
  about: string
  more?: string
  options?: Record<string, Option>
  examples?: string[]
  /** It works with a factory that runs, which --at names. All others work on this computer and on files. */
  running?: true
  run(context: Called): Promise<Outcome>
}

/** With what reads and writes the files of a factory. All other commands do without it. */
const files = (run: (context: Context) => Promise<Outcome>) => async (called: Called): Promise<Outcome> => run({ ...called, factory: await import("../../factory/src/index") })

/** Every question of the setup, as an option. */
const answers: Record<string, Option> = {
  about: { takes: "<text>", about: "What you are building, in a sentence" },
  model: { takes: "<from>/<model>", about: "Does the work: claude-code/sonnet, codex (its usual model), ollama/<model>, or <provider>/<model>" },
  judge: { takes: "<from>/<model>", about: 'Judges the work, or "same" for the same model, which is a weaker check' },
  provider: { takes: "<name=address>", many: true, about: 'Another service: "acme=https://models.acme.example/v1,key=ACME_MODELS". Also takes speaks=anthropic and local' },
  preset: { takes: "<name>", about: "How much it does on its own: careful, balanced or hands-off" },
  day: { takes: "<dollars>", about: "What it may spend in a day" },
  check: { takes: "<command>", about: "How the project is tested, when that is not found by itself" },
  start: { takes: "<command>", about: "How the product starts. Needs --port" },
  port: { takes: "<number>", about: "Where the product answers" },
  image: { takes: "<image>", about: "The container image to work in" },
}

/** In the order in which `list` shows them. */
export const commands: Command[] = [
  { name: "new", takes: "<name>", about: "Make a new project with a factory", options: { starter: { takes: "<name>", about: "What to begin from: web (a small website), api, cli, or none for an empty project" }, ...answers }, examples: ["daychain new todo", 'daychain new "Garden shop" --yes --model ollama/qwen3-coder:30b --judge same'], run: files(async c => (await import("./setup")).create(c)) },
  { name: "init", takes: "", about: "Add a factory to the project you are in", more: "It reads the project without running it, asks at most five things, shows every file and writes them together.", options: { name: { takes: "<name>", about: "What the factory is called" }, ...answers }, examples: ["daychain init", 'daychain init --yes --model codex/<model> --judge claude-code/opus --check "npm test"'], run: files(async c => (await import("./setup")).init(c)) },
  { name: "doctor", takes: "", about: "Check this machine: git, containers, model programs and sign-ins", more: "It starts the programs it finds with --version and asks them whether you are signed in. It never opens their sign-ins itself.", examples: ["daychain doctor", "daychain doctor --json"], run: files(async c => (await import("./doctor")).doctor(c)) },
  { name: "check", takes: "[folder]", about: "Check every file of a factory, also one that Daychain did not make", examples: ["daychain check", "daychain check ../another-factory"], run: files(async c => (await import("./inspect")).check(c)) },
  { name: "config:show", takes: "[setting]", about: "Show the factory as it is, and where every value comes from", examples: ["daychain config:show", "daychain config:show budgets", "daychain config:show workers/coder"], run: files(async c => (await import("./inspect")).show(c)) },
  { name: "trust", takes: "", about: "See what waits for the owner's yes, and give it", more: "The yes is typed by hand. No option gives it.", options: { all: { about: "Show every line, also those that Daychain made" }, withdraw: { about: "Take your yes back. No new step starts then" } }, examples: ["daychain trust", "daychain trust --all"], run: files(async c => (await import("./trust")).trust(c)) },
  { name: "make:worker", takes: "<name>", about: "Make a worker, or add to one of the box, such as coder", examples: ["daychain make:worker designer", "daychain make:worker reviewer"], run: files(async c => (await import("./parts")).make("worker")(c)) },
  { name: "make:skill", takes: "<name>", about: "Make a skill that workers can look up", examples: ["daychain make:skill brand-voice"], run: files(async c => (await import("./parts")).make("skill")(c)) },
  { name: "make:runner", takes: "<name>", about: "Make a computer: image, setup, checks and services", examples: ["daychain make:runner api"], run: files(async c => (await import("./parts")).make("runner")(c)) },
  { name: "eject", takes: "<part>", about: "Copy one part of an import into this factory, to replace it", examples: ["daychain eject workers/reviewer", "daychain eject blueprint"], run: files(async c => (await import("./parts")).eject(c)) },
  { name: "import:add", takes: "<name> <source>", about: "Take over shared parts from a git repository", options: { path: { takes: "<folder>", about: "Where they are in that repository" }, bundle: { takes: "<name>", many: true, about: "Which bundle to take. Can be given more than once" } }, examples: ["daychain import:add acme acme/shared-components@v2 --bundle standard"], run: files(async c => (await import("./parts")).addImport(c)) },
  { name: "import:remove", takes: "<name>", about: "Remove an import", examples: ["daychain import:remove acme"], run: files(async c => (await import("./parts")).removeImport(c)) },
  { name: "import:update", takes: "[name]", about: "Move one import, or all, to what their branch or tag holds now", examples: ["daychain import:update", "daychain import:update acme"], run: files(async c => (await import("./parts")).updateImports(c)) },
  { name: "place", takes: "<repository> <folder>", about: "Say where a repository is on this machine, for a factory that looks after several", examples: ["daychain place acme/shop ../shop"], run: files(async c => (await import("./parts")).putAt(c)) },
  { name: "upgrade", takes: "", about: "Move this factory to this version of Daychain, and see what changes", examples: ["daychain upgrade", "daychain upgrade --yes"], run: files(async c => (await import("./parts")).upgrade(c)) },
  { name: "guide", takes: "", about: "Tell a coding agent how to change this factory", examples: ["daychain guide"], run: files(async c => (await import("./guide")).guide(c)) },
  { name: "path:add", takes: "", about: "Make daychain known in every terminal", more: "It puts a link to this program into a folder in which your terminals look for commands. When there is none of your own, it makes ~/.local/bin and adds one line to the settings of your shell. It shows all of it first and asks.", examples: ["daychain path:add", "/Applications/Daychain.app/Contents/Resources/bin/daychain path:add"], run: async c => (await import("./path")).addPath(c) },
  { name: "path:remove", takes: "", about: "Take the link and the line of path:add away again", examples: ["daychain path:remove"], run: async c => (await import("./path")).removePath(c) },
  { name: "licences", takes: "", about: "The licences of what is in this program, its own and those of others", examples: ["daychain licences"], run: async c => (await import("./licences")).show(c) },
  { name: "completion", takes: "<shell>", about: "Let your shell complete commands, options and names", more: "The first line of what it prints says where to put it. It takes bash, zsh and fish.", examples: ["daychain completion zsh"], run: async c => (await import("./completion")).completion(c) },
]

/** For all commands. */
export const shared: Record<string, Option & { short?: string }> = {
  yes: { short: "y", about: "Ask nothing: take the recommended answers and write the files. It never gives the owner's yes" },
  json: { about: "Print one JSON object and ask nothing. Files are only written together with --yes" },
  factory: { takes: "<folder>", about: "The factory to work on, when it is not the nearest one" },
  plain: { about: "Questions as plain lines, for a screen reader. Also on with DAYCHAIN_PLAIN=1" },
  "no-color": { about: "No colours. Also on with NO_COLOR=1" },
  help: { short: "h", about: "Help for a command" },
}
/** The same for one command: without the folder where a running factory is meant, and without what the command says better itself. */
export const sharedFor = ({ running, options = {} }: Pick<Command, "running" | "options">): typeof shared => Object.fromEntries(Object.entries(shared).filter(([name]) => !Object.hasOwn(options, name) && !(running && name === "factory")))

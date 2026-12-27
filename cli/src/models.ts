// Where models can come from on this machine. Programs and local models are found
// by looking at the names of files. Nothing is started, asked over the network or
// signed in to, and no sign-in is read. What is found is only offered: a person
// can name any other model.

import { readdirSync, statSync } from "node:fs"
import { isAbsolute, join } from "node:path"
import { looksSecret } from "../../engine/src/computer/secrets"
import type { ModelChoice, Provider } from "../../factory/src/contract"
import { ADDRESS } from "../../factory/src/extras"
import { modelName } from "../../factory/src/guard"
import { searchPath as outside } from "../../factory/src/site"

/** Model programs the engine can drive, by the name the spec gives them. `models` are names that always mean the newest of their kind, so they do not go out of date. */
export const programs = [
  { id: "claude-code", name: "Claude Code", command: "claude", models: ["sonnet", "opus", "haiku"], signIn: ["auth", "status"] },
  { id: "codex", name: "Codex", command: "codex", models: [], signIn: ["login", "status"] },
] as const satisfies { id: string; name: string; command: string; models: string[]; signIn: string[] }[]
/** Talks to every provider, so a model of a provider runs in this one. */
export const reach = { id: "pi", name: "Pi", command: "pi" }

/** Servers for models on the machine itself, each at the address it takes by itself. */
const servers = {
  ollama: { name: "Ollama", command: "ollama", provider: { speaks: "openai", url: "http://localhost:11434/v1", local: true } },
  lmstudio: { name: "LM Studio", command: "lms", provider: { speaks: "openai", url: "http://localhost:1234/v1", local: true } },
} satisfies Record<string, { name: string; command: string; provider: Provider }>
/** The addresses that programs for local models take by themselves. */
export const usualAddresses: string[] = Object.values(servers).map(server => server.provider.url)

type Env = Record<string, string | undefined>
export type Around = {
  env: Env
  home: string
  platform: NodeJS.Platform
  /** Programs in here belong to the project and are never taken for one of the machine. */
  project: string | null
}

/** Folders in which programs are usually put, also when a shell has not been told about them. */
const usual = (home: string, platform: NodeJS.Platform): string[] => [
  join(home, ".local/bin"), join(home, "bin"), join(home, ".bun/bin"), join(home, ".npm-global/bin"), join(home, ".volta/bin"), join(home, ".cargo/bin"), join(home, ".local/share/mise/shims"), join(home, ".asdf/shims"),
  join(home, ".lmstudio/bin"), ...names(join(home, ".nvm/versions/node")).map(version => join(home, ".nvm/versions/node", version, "bin")),
  ...(platform === "darwin" ? ["/opt/homebrew/bin", "/Applications/Ollama.app/Contents/Resources", "/Applications/Docker.app/Contents/Resources/bin"] : ["/home/linuxbrew/.linuxbrew/bin", "/snap/bin"]), "/usr/local/bin", "/usr/bin",
]
const names = (folder: string): string[] => { try { return readdirSync(folder).sort() } catch { return [] } }

/** The folders to look for programs in, written as a PATH. */
export const searchPath = ({ env, home, platform, project }: Around): string => outside([env["PATH"] ?? "", ...usual(home, platform)].join(":"), project)
export const findProgram = (command: string, around: Around): string | null => Bun.which(command, { PATH: searchPath(around), cwd: "/" })
/** Where a model program is. The engine starts the one that the environment names, so only that one counts then, also when another one is there. */
export const programAt = ({ id, command }: (typeof programs)[number], around: Around): string | null => findProgram(around.env[id === "codex" ? "DAYCHAIN_CODEX" : "DAYCHAIN_CLAUDE"] || command, around)

/** Whether somebody is signed in is not asked here. doctor does that. */
const signedIn = "needs your own sign-in"

/** One thing a person can choose. When `model` is null, its name still has to be typed. */
export type Offer = { label: string; hint: string; harness: string; provider: string | null; model: string | null; from: Provider | null }

export function findModels(around: Around): Offer[] {
  const own = programs.filter(program => programAt(program, around)).flatMap((program): Offer[] => {
    const offer = { harness: program.id, provider: null, from: null }
    return program.models.length ? program.models.map(model => ({ ...offer, label: `${program.name}, ${model}`, hint: signedIn, model })) : [{ ...offer, label: `${program.name}, its usual model`, hint: signedIn, model: "" }, { ...offer, label: `${program.name}, a model you name`, hint: signedIn, model: null }]
  })
  const local = Object.entries(servers).filter(([, server]) => findProgram(server.command, around)).flatMap(([id, server]): Offer[] => {
    const offer = { harness: reach.id, provider: id, from: server.provider }, models = id === "ollama" ? ollamaModels(around) : []
    return models.length ? models.map(model => ({ ...offer, label: model, hint: `${server.name}, on this machine`, model })) : [{ ...offer, label: `${server.name}, a model you name`, hint: "on this machine", model: null }]
  })
  return [...own, ...local]
}

/** Ollama keeps one small file per model, so a list of files is a list of models. */
function ollamaModels({ env, home }: Around): string[] {
  for (const root of [env["OLLAMA_MODELS"], join(home, ".ollama/models"), "/usr/share/ollama/.ollama/models"]) {
    if (!root || !isAbsolute(root)) continue
    const found = [...tags(join(root, "manifests"), 5)].map(path => {
      const [host = "", ...rest] = path.split("/"), tag = rest.pop(), name = rest.join("/")
      return `${host === "registry.ollama.ai" ? name.replace(/^library\//, "") : `${host}/${name}`}:${tag}`
    })
    if (found.length) return found.filter(model => plainModel(model) === null && !/embed|bge-|minilm/i.test(model)).sort()
  }
  return []
}
function* tags(folder: string, depth: number): Generator<string> {
  for (const name of names(folder)) {
    const path = join(folder, name)
    if (statSync(path, { throwIfNoEntry: false })?.isFile()) { if (!name.startsWith(".")) yield name }
    else if (depth > 0) for (const below of tags(path, depth - 1)) yield `${name}/${below}`
  }
}

/** What is wrong with the name of a model, or null. Any other name is fine, known or not. The engine has the same rule. */
export const plainModel = (name: string): string | null =>
  name === "" ? "Type the name of a model, as its provider writes it."
    : name.length > 200 ? "The name of a model has at most 200 characters."
    : /\s/.test(name) ? "The name of a model has no spaces in it."
    : /^[A-Za-z0-9@_~][\w.:/@+~=,()[\]-]*$/.test(name) ? null : "The name of a model starts with a letter, a digit or one of @ _ ~, and has nothing in it but letters, digits and . : / @ + ~ = , ( ) [ ] _ -"
export const plainKey = (name: string): string | null =>
  looksSecret(name) ? "That looks like the key itself. Write only its name, for example ACME_MODELS. The key never goes in a file." : /^([A-Za-z_][A-Za-z0-9_]{0,127})?$/.test(name) ? null : "The name of a key has only letters, digits and _ in it, for example ACME_MODELS."

export function plainAddress(text: string): string | null {
  const url = URL.canParse(text) ? new URL(text) : null
  if (!url || !/^https?:\/\//.test(text)) return "Type an address that starts with https:// or http://, for example https://models.acme.example/v1."
  return url.username || url.password || url.search || url.hash ? "Leave out names, passwords and anything after ? or #. The key is asked for separately."
    // Another alphabet has letters that look the same and lead somewhere else.
    : new RegExp(ADDRESS).test(text) ? null : `Write it in plain letters, so that nobody takes it for another address: ${url.href}`
}

/** The one to begin with: a model with a name, because the price of a usual model is not known before it works. */
export const firstOf = (offers: Offer[]): Offer | undefined => offers.find(offer => offer.model) ?? offers.find(offer => offer.model !== null)

/** What an address says about itself. Everything can be changed afterwards. */
export function guess(address: string): { name: string; speaks: Provider["speaks"]; local: boolean } {
  const { hostname, pathname } = new URL(address), local = /^(localhost|127\..*|\[::1\]|.*\.local|.*\.localhost|10\..*|192\.168\..*)$/.test(hostname)
  const parts = hostname.split("."), name = local ? "here" : (parts.at(-2) ?? parts[0]!).replace(/[^a-z0-9-]/g, "-")
  return { name, speaks: /anthropic/.test(hostname + pathname) ? "anthropic" : "openai", local }
}

/** `--provider "acme=https://models.acme.example/v1,key=ACME_MODELS,speaks=anthropic"` */
export function readProvider(text: string): { name: string; provider: Provider } | string {
  const [, name, address, more = ""] = /^([^=,]+)=([^,]+)(?:,(.*))?$/.exec(text) ?? []
  const example = 'Write it like this: --provider "acme=https://models.acme.example/v1,key=ACME_MODELS".'
  if (!name || !address) return `--provider ${JSON.stringify(text)} has no name and address. ${example}`
  if (!/^[a-z0-9][a-z0-9-]*$/.test(name) || name === reach.id || programs.some(program => program.id === name)) return `A provider cannot be called ${JSON.stringify(name)}. Use small letters, digits and dashes, and not the name of a model program.`
  const wrong = plainAddress(address)
  if (wrong) return `--provider ${name}: ${wrong}`
  const { speaks, local } = guess(address), provider: Provider = { speaks, url: address, ...(local ? { local } : {}) }
  for (const word of more.split(",").filter(Boolean)) {
    const [key, value] = word.split("=") as [string, string?]
    if (key === "key" && value && !plainKey(value)) provider.key = value
    else if (key === "key" && value) return `--provider ${name}: ${plainKey(value)}`
    else if (key === "speaks" && (value === "openai" || value === "anthropic")) provider.speaks = value
    else if (key === "local" && value === undefined) provider.local = true
    else return `--provider ${name}: "${word}" is not understood. After the address it takes key=NAME, speaks=openai, speaks=anthropic and local.`
  }
  return { name, provider }
}

/** `--model claude-code/sonnet`, `--model acme/house-coder`, `--model codex` for the usual model of a program, or the bare name of a local model. The part before the first "/" says where it comes from. */
export function readModel(flag: string, text: string, offers: Offer[], providers: Record<string, Provider>): { choice: ModelChoice; provider: Provider | null } | string {
  const cut = text.indexOf("/"), from = cut < 0 ? "" : text.slice(0, cut), model = cut < 0 ? text : text.slice(cut + 1)
  const program = programs.find(item => item.id === from), server = Object.hasOwn(servers, from) ? servers[from as keyof typeof servers].provider : undefined, provider = Object.hasOwn(providers, from) ? providers[from]! : server
  const usual = programs.find(item => item.id === text)
  if (usual) return { choice: { harness: usual.id, provider: null, model: "", effort: "" }, provider: null }
  const wrong = plainModel(model)
  if ((program || provider) && wrong) return `--${flag}: ${wrong}`
  if (program) return { choice: { harness: program.id, provider: null, model, effort: "" }, provider: null }
  if (provider) return { choice: { harness: reach.id, provider: from, model, effort: "" }, provider }
  const known = offers.find(offer => offer.model === text)
  if (known) return { choice: choiceOf(known, text), provider: known.from }
  return `--${flag} ${JSON.stringify(text)} does not say where the model comes from. Write ${[...programs.map(item => item.id), ...Object.keys(servers), ...Object.keys(providers)].filter((name, index, all) => all.indexOf(name) === index).map(name => `${name}/<model>`).join(", ")}, or add its address with --provider "name=https://…".`
}
export const choiceOf = (offer: Offer, model: string): ModelChoice => ({ harness: offer.harness, provider: offer.provider, model, effort: "" })

/** For people. */
export function nameOf({ harness, provider, model }: ModelChoice): string {
  return provider ? `${model} from ${Object.hasOwn(servers, provider) ? servers[provider as keyof typeof servers].name : provider}` : model ? `${programs.find(program => program.id === harness)?.name ?? harness}, ${model}` : modelName({ harness, model })
}
export const sameModel = (a: ModelChoice, b: ModelChoice): boolean => a.harness === b.harness && a.provider === b.provider && a.model === b.model

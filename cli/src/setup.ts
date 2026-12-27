// `new` and `init`: look first, ask at most five things, show every file, write
// them together, and end with the owner's yes.

import { existsSync, mkdirSync, readdirSync, rmSync } from "node:fs"
import { basename, dirname, join, relative, resolve } from "node:path"
import type { Answers, Change, Found, ModelChoice, Preset, Provider, Resolution, Said, Where } from "../../factory/src/contract"
import { lineOf, money, quoted } from "../../factory/src/text"
import { back, type Choice, createQuestions, type Questions, Stopped } from "./ask"
import { afterwards, agree, apply, onlyShown } from "./change"
import { around, type Context, type Outcome, rootOf, stateFolder, text, valueOf } from "./context"
import { factoryNotes } from "./guide"
import { choiceOf, findModels, findProgram, firstOf, guess, nameOf, type Offer, plainAddress, plainKey, plainModel, programs, reach, readModel, readProvider, sameModel } from "./models"
import { kindOf, listFiles, showProblems } from "./show"
import { bold, dim } from "./terminal"
import { ask as askForYes } from "./trust"
import { codes, Trouble, usage } from "./trouble"

const presets: Record<Preset, { label: string; hint: string }> = {
  careful: { label: "Careful", hint: "it also asks before each finished change goes in" },
  balanced: { label: "Balanced", hint: "it asks what \"done\" means, then works on its own" },
  "hands-off": { label: "Hands-off", hint: "it only asks about law, promises, data and going live" },
}
const presetNames = Object.keys(presets) as Preset[]

const starters = [{ name: "web", is: "a small website" }, { name: "api", is: "a small service for other programs" }, { name: "cli", is: "a small command" }] as const satisfies { name: NonNullable<Answers["starter"]>; is: string }[]

/** What is known before anybody is asked. A missing answer is asked for, or gets the recommended one. */
type Known = { about?: string; maker?: ModelChoice; judge?: ModelChoice | "same"; preset?: Preset; day?: number; providers: Record<string, Provider> }

export async function init(context: Context): Promise<Outcome> {
  const { terminal, cwd, home } = context, root = rootOf(cwd) ?? cwd
  if (root === home || dirname(root) === root) throw usage(`${root} is not a project.`, "Go to the folder of your project and run daychain init there, or make a new one with daychain new <name>.")
  const given = readOptions(context, root), found = await look(context, root, given)
  if (found.factory && existsSync(join(root, ".daychain/factory.yaml"))) throw new Trouble(`${basename(root)} already has a factory, in .daychain.`, "Look at it with daychain check, or see everything it does with daychain config:show.")
  if (found.factory) throw new Trouble(`${basename(root)} has a folder .daychain without a factory.yaml, probably from an older Daychain.`, "Move that folder somewhere else, run daychain init again, and take over what you still want by hand.")

  gitIn(context, root)
  if (root !== cwd) terminal.say(`Daychain looks after the whole repository, which is ${root}.`)
  showFound(context, basename(root), found)
  if (!existsSync(join(root, ".git"))) terminal.say("This folder is not a git repository yet. It becomes one, because the factory keeps work apart with git.")
  return setUp(context, root, found, given, text(context, "name") ?? basename(root), null)
}

export async function create(context: Context): Promise<Outcome> {
  const { cwd, args, terminal } = context, name = args[0]?.trim()
  if (!name) throw usage("The project has no name yet.", 'Write it after the command, for example daychain new todo, or daychain new "Garden shop".')
  const slug = basename(name).normalize("NFKD").toLowerCase().replace(/[^\p{L}\p{N}._]+/gu, "-").replace(/^[-.]+|[-.]+$/g, "")
  if (!slug) throw usage(`No folder can be called ${JSON.stringify(name)}.`, "Use a name with at least one letter or digit in it.")
  const root = resolve(cwd, dirname(name), slug)
  if (existsSync(root) && readdirSync(root).length) throw new Trouble(`There already is a folder ${root} with something in it.`, "Choose another name, or go into that folder and run daychain init.")
  const chosen = text(context, "starter") ?? "web", starter = chosen === "none" ? null : starters.find(item => item.name === chosen)
  if (starter === undefined) throw usage(`There is no starter ${JSON.stringify(chosen)}.`, `Use one of: ${starters.map(item => item.name).join(", ")}, or none for an empty project.`)

  const given = readOptions(context, root), found = await look(context, root, given)
  gitIn(context, root)
  terminal.say(`${bold(slug)} will be a new folder in ${dirname(root)}${starter ? `, with ${starter.is} to begin from` : ""}.`)
  if (text(context, "starter") === undefined) terminal.say(dim(`To begin from something else, add --starter ${starters.map(item => item.name).filter(name => name !== chosen).join(", ")} or none.`))
  return setUp(context, root, found, given, basename(name), starter?.name ?? null)
}

const look = async ({ factory }: Context, root: string, { said }: Given): Promise<Found> => valueOf(await factory.look(root, said), "The project could not be read.")

/** All options are read before anything is shown, so a mistake in one is the only thing on the screen. */
type Given = { said: Said; offers: Offer[]; known: Known }
function readOptions(context: Context, root: string): Given {
  const said = saidIn(context), offers = findModels(around(context, root))
  return { said, offers, known: knownFrom(context, offers) }
}

function saidIn(context: Context): Said {
  const check = text(context, "check"), start = text(context, "start"), port = text(context, "port"), image = text(context, "image"), at = port === undefined ? null : Number(port)
  if (at !== null && !(Number.isInteger(at) && at > 0 && at < 65_536)) throw usage(`${port} is not a port.`, "A port is a whole number from 1 to 65535, for example --port 3000.")
  if (start !== undefined && at === null) throw usage("--start also needs the port on which the product answers.", 'Add it, for example --start "npm run dev" --port 5173.')
  return { ...(check ? { check } : {}), ...(start ? { start } : {}), ...(at ? { port: at } : {}), ...(image ? { image } : {}) }
}

function showFound({ terminal }: Context, name: string, { made, recipe, notes }: Found): void {
  const row = (label: string, value: string): void => terminal.say(`${dim(label.padEnd(8))}${value}`)
  terminal.say(`${bold(name)}${made ? `  ${made}` : ""}`)
  for (const [check, command] of Object.entries(recipe?.checks ?? {})) row(check === "test" ? "Tests" : check === "typecheck" ? "Types" : `${check[0]!.toUpperCase()}${check.slice(1)}`, lineOf(command))
  for (const service of recipe?.services ?? []) row("Starts", `${lineOf(service.command)}, on port ${service.port}`)
  for (const note of notes) terminal.say(note)
  terminal.say(dim("Only files were read. Nothing was run, and nothing is written yet."))
}

async function setUp(context: Context, root: string, found: Found, { offers, known }: Given, name: string, starter: Answers["starter"]): Promise<Outcome> {
  const { factory, terminal, flags } = context, where: Where = { tree: join(root, ".daychain"), home: stateFolder(context.env) }
  const interactive = terminal.interactive && !flags.yes && !flags.json
  const plan = async (answers: Answers): Promise<Change> => withNotes(valueOf(await factory.setUp(where, found, answers), "The files of the factory could not be worked out."))
  const about = found.about ?? name

  if (!interactive) {
    const maker = known.maker ?? recommended(offers), judge = known.judge ?? otherModel(offers, maker)
    const answers: Answers = { name, about: known.about ?? about, preset: known.preset ?? "balanced", dayUsd: known.day ?? 20, maker, judge: judge === "same" ? null : judge, providers: { ...known.providers, ...used(known.providers, offers, maker, judge) }, starter }
    const change = await plan(answers), data = { found, answers, files: change.files.map(file => ({ path: file.path, is: kindOf(file) })) }
    terminal.say()
    terminal.say(answers.about === name ? "Nothing says what this project is. Say it with --about." : `This is how the factory describes the project: ${JSON.stringify(answers.about)}`)
    for (const line of [...change.says, "", ...listFiles(terminal, change)]) terminal.say(line)
    if (!flags.yes) {
      if (flags.json) return { ...onlyShown, data: { written: false, ...data } }
      throw new Trouble("Nothing was written, because nobody is here to answer.", `These are the recommended answers. Run the same command with --yes to take them, or give your own: daychain help ${starter === null ? "init" : "new"} lists them.`, codes.needsYes)
    }
    const resolution = await write(context, root, where, change)
    terminal.say()
    terminal.say("The factory is written.")
    afterwards(context, resolution, true)
    terminal.say()
    next(context, root, keysOf(resolution))
    return { data: { written: true, ...data, state: resolution.state, waiting: resolution.asks, problems: resolution.problems } }
  }

  if (!terminal.look.plain) terminal.say()
  const questions = createQuestions(terminal)
  let written = false
  try {
    const answers = await wizard(context, questions, { name, about, offers, known, starter }, plan, where)
    const change = await plan(answers), resolution = await write(context, root, where, change)
    written = true
    questions.keep()
    questions.print(() => {
      terminal.say("The factory is written.")
      if (resolution.state !== "waiting") afterwards(context, resolution, true)
      else if (resolution.problems.length) { terminal.say(); showProblems(terminal, resolution.problems) }
    })
    const approved = resolution.state === "waiting" && await askForYes(context, questions, where, resolution)
    questions.print(() => next(context, root, keysOf(resolution)))
    return { data: { written: true, state: approved ? "ready" : resolution.state } }
  } catch (error) {
    if (error instanceof Stopped && written) throw new Stopped("Stopped. The files are written, and your yes is still open: daychain trust.")
    throw error
  } finally { questions.close() }
}

const keysOf = ({ asked }: Resolution): string[] => [...new Set(Object.values(asked?.providers ?? {}).flatMap(({ key }) => (key ? [key] : [])))]
function next({ terminal, cwd }: Context, root: string, keys: string[]): void {
  terminal.say(`${root === cwd ? "" : `Go into it with cd ${quoted(relative(cwd, root))}. `}daychain config:show prints everything this factory does.`)
  terminal.say(`Start working with daychain up, and then add this project: ${addCommand(root)}`)
  // Only a factory that runs has a vault. Until then this is all that can be said of a key.
  for (const key of keys) terminal.say(`Then put the value of ${key} in, which nobody is shown and which stands in no file: daychain key:add ${key}`)
  terminal.say("Agents can use other apps and tools too. None is switched on: daychain connectors:list shows which need no key and no sign-in.")
}

/** The factory of this computer reads the folder from then on, which is why it is a step of its own and asks. */
const addCommand = (root: string): string => `daychain projects:create --name ${quoted(basename(root))} --from repository --repository ${quoted(root)}`

/** Adds the page that teaches a coding agent how to change this factory. */
const withNotes = (change: Change): Change => (change.files.some(file => file.path === ".daychain/AGENTS.md") ? change : { ...change, files: [...change.files, { path: ".daychain/AGENTS.md", content: factoryNotes, before: null }] })

/** The git that makes the repository, or null when there is one. Known before the first question, so that no answer is lost. */
function gitIn(context: Context, root: string): string | null {
  if (existsSync(join(root, ".git"))) return null
  const git = findProgram("git", around(context, root))
  if (!git) throw new Trouble("Git is not installed, and the factory needs it to keep work apart.", process.platform === "darwin" ? "Install it with xcode-select --install, then run this command again." : "Install the package git, then run this command again.")
  const { success, stdout, stderr } = Bun.spawnSync([git, "--version"], { cwd: "/", env: context.env, stdout: "pipe", stderr: "pipe" })
  if (!success) throw new Trouble(`Git is installed and does not start. It says: ${`${stderr}${stdout}`.trim().split("\n")[0]!.slice(0, 300) || "nothing"}`, "Do what it says, or install it again. Then run this command again.")
  return git
}

/** A new folder and a new git repository go again when the files cannot be written. */
async function write(context: Context, root: string, where: Where, change: Change): Promise<Resolution> {
  const fresh = !existsSync(root), git = gitIn(context, root)
  mkdirSync(root, { recursive: true })
  try {
    if (git) {
      const run = Bun.spawnSync([git, "init", "--quiet", "--initial-branch=main", root], { cwd: root, stdout: "ignore", stderr: "pipe", env: { ...context.env, GIT_DIR: undefined, GIT_WORK_TREE: undefined } })
      if (!run.success) throw new Trouble(`Git could not make a repository in ${root}: ${run.stderr.toString().trim()}`, "Put that right and run this command again. Nothing was written.")
    }
    return await apply(context, where, change)
  } catch (error) {
    if (git) rmSync(join(root, ".git"), { recursive: true, force: true })
    if (fresh) rmSync(root, { recursive: true, force: true })
    throw error
  }
}

// ── Answers given as options ─────────────────────────────────────────────────

function knownFrom(context: Context, offers: Offer[]): Known {
  const known: Known = { providers: {} }, { options } = context
  for (const line of (options["provider"] as string[] | undefined) ?? []) {
    const read = readProvider(line)
    if (typeof read === "string") throw usage(read, "Nothing was written. Correct the option and run the command again.")
    known.providers[read.name] = read.provider
  }
  const model = (flag: "model" | "judge"): ModelChoice | undefined => {
    const given = text(context, flag)
    if (given === undefined) return undefined
    const read = readModel(flag, given, offers, known.providers)
    if (typeof read === "string") throw usage(read, "Any model will do. Nothing was written.")
    if (read.provider && read.choice.provider) known.providers[read.choice.provider] ??= read.provider
    return read.choice
  }
  const maker = model("model"), judge = text(context, "judge") === "same" ? "same" : model("judge"), about = text(context, "about"), preset = text(context, "preset"), day = text(context, "day")
  if (preset !== undefined && !presetNames.includes(preset as Preset)) throw usage(`There is no preset ${JSON.stringify(preset)}.`, `Use one of: ${presetNames.join(", ")}.`)
  if (day !== undefined && dollars(day) !== null) throw usage(`--day ${day}: ${dollars(day)}`, "For example --day 20.")
  if (maker) known.maker = maker
  if (judge) known.judge = judge
  if (about) known.about = about
  if (preset) known.preset = preset as Preset
  if (day !== undefined) known.day = amount(day)
  return known
}

const amount = (text: string): number => Number(text.replace(/^\$|\$$/g, "").replace(",", ".").trim())
const dollars = (text: string): string | null => (/^\$?\d+([.,]\d{1,2})?\$?$/.test(text.trim()) && amount(text) <= 100_000 ? null : "Type an amount in dollars, for example 20.")

function recommended(offers: Offer[]): ModelChoice {
  const offer = firstOf(offers)
  if (!offer) throw usage("No model was chosen, and none was found on this machine that has a name.", `Name one with --model, for example ${offers[0] ? `${offers[0].provider ?? offers[0].harness}/<model>` : "claude-code/sonnet"}. For any other service, add --provider "name=https://…,key=NAME" and use --model name/<model>.`)
  return choiceOf(offer, offer.model!)
}
/** Another model to judge the work. Whoever chose a service of their own did not ask to send the work elsewhere too, so then only its other models are proposed. */
function otherModel(offers: Offer[], maker: ModelChoice): ModelChoice | "same" {
  const others = offers.filter(offer => offer.model !== null && !sameModel(choiceOf(offer, offer.model), maker))
  const own = others.filter(offer => offer.provider === null && offer.model)
  const best = maker.provider !== null ? others.find(offer => offer.provider === maker.provider) : own.find(offer => offer.harness !== maker.harness) ?? own[0] ?? firstOf(others)
  return best ? choiceOf(best, best.model!) : "same"
}
/** The providers that the chosen models come from. One that was typed for an answer that is not the last one is left out. */
function used(given: Record<string, Provider>, offers: Offer[], ...choices: (ModelChoice | "same")[]): Record<string, Provider> {
  const all = { ...Object.fromEntries(offers.flatMap(offer => (offer.provider && offer.from ? [[offer.provider, offer.from]] : []))), ...given }
  return Object.fromEntries(choices.flatMap(choice => (choice !== "same" && choice.provider ? [[choice.provider, all[choice.provider]!]] : [])))
}

// ── Answers given by a person ────────────────────────────────────────────────

type Base = { name: string; about: string; offers: Offer[]; known: Known; starter: Answers["starter"] }
type Step = { title: string; known: boolean; ask(): Promise<string | typeof back> }

async function wizard(context: Context, questions: Questions, { name, about, offers, known, starter }: Base, plan: (answers: Answers) => Promise<Change>, where: Where): Promise<Answers> {
  const { terminal } = context, given: Known = { ...known, providers: { ...known.providers } }
  const first = offers.find(offer => offer.model !== null)
  const answers = (): Answers => {
    const maker = given.maker!, judge = given.judge!
    return { name, about: given.about ?? about, preset: given.preset!, dayUsd: given.day!, maker, judge: judge === "same" ? null : judge, providers: { ...known.providers, ...used(given.providers, offers, maker, judge) }, starter }
  }
  const model = async (question: ModelQuestion): Promise<ModelChoice | typeof back> => {
    const answer = await chooseModel(questions, question, given.providers)
    if (answer === back) return back
    if (answer.provider && answer.choice.provider) given.providers[answer.choice.provider] = answer.provider
    return answer.choice
  }

  const all: Step[] = [
    { title: "What it is", known: known.about !== undefined, ask: async () => {
      const answer = await questions.line({ title: "What are you building?", about: "One or two sentences, in your own words.", value: given.about ?? (about === name ? "" : about), check: said => (said ? null : "Write a few words, so that the agents know what this is.") })
      return answer === back ? back : (given.about = answer)
    } },
    { title: "Does the work", known: known.maker !== undefined, ask: async () => {
      const answer = await model({ title: "Which model does the work?", about: first ? "Any model will do. This is what was found on this machine; you can name another, and choose one per worker later." : "Nothing was found on this machine, but any model will do.", offers, ...(given.maker ? { now: given.maker } : {}) })
      if (answer === back) return back
      given.maker = answer
      return nameOf(answer)
    } },
    { title: "Judges it", known: known.judge !== undefined, ask: async () => {
      const maker = given.maker!, others = offers.filter(offer => offer.model === null || !sameModel(choiceOf(offer, offer.model), maker)), now = given.judge && given.judge !== "same" ? given.judge : otherModel(offers, maker)
      const answer = await model({ title: "Which model judges the work?", about: "Another model sees what the first one missed. The same model also works: it starts fresh and sees only the work, but it shares its own blind spots, so that is a weaker check and needs your yes.", offers: others, same: maker, ...(now === "same" ? {} : { now }) })
      if (answer === back) return back
      given.judge = sameModel(answer, maker) ? "same" : answer
      return given.judge === "same" ? "the same model, which is a weaker check" : nameOf(answer)
    } },
    { title: "Asks you", known: known.preset !== undefined, ask: async () => {
      const answer = await questions.pick({ title: "How much should the factory do on its own?", about: "It always asks you before going live, and about law, promises, data and weaker protection. The agents settle engineering among themselves.", choices: presetNames.map(value => ({ ...presets[value], value })), selected: presetNames.indexOf(given.preset ?? "balanced") })
      return answer === back ? back : presets[(given.preset = answer)].label
    } },
    { title: "In a day", known: known.day !== undefined, ask: async () => {
      const answer = await questions.line({ title: "What may it spend in a day, in dollars?", about: "Work on a subscription counts too, at the list price. A model without a known price cannot be counted in dollars. It may work 8 hours in a day instead.", value: String(given.day ?? 20), check: dollars })
      if (answer === back) return back
      given.day = amount(answer)
      return `at most ${money(given.day)}`
    } },
    { title: "", known: false, ask: async () => {
      const change = await plan(answers())
      // Above the question and not in it: in a low window the list would not fit, and nobody should agree to what they cannot see.
      questions.keep()
      questions.print(() => { for (const line of [...change.says, ...notInstalled(context, answers()), "", ...listFiles(terminal, change)]) terminal.say(line) })
      return await agree(context, questions, where, change) ? "" : back
    } },
  ]
  const steps = all.filter(step => !step.known), said: string[] = [], wide = Math.max(...steps.map(step => step.title.length))
  for (let at = 0; at < steps.length;) {
    questions.answered = said.slice(0, at).map((answer, index) => ({ title: steps[index]!.title.padEnd(wide), answer }))
    const answer = await steps[at]!.ask()
    if (answer === back) { if (at === 0) throw new Stopped(); at-- }
    else said[at++] = answer
  }
  return answers()
}

type ModelQuestion = { title: string; about: string; offers: Offer[]; /** Selected when it is in the list. */ now?: ModelChoice; /** Offers this one again, as a judge of its own work. */ same?: ModelChoice }

async function chooseModel(questions: Questions, { title, about, offers, now, same }: ModelQuestion, providers: Record<string, Provider>): Promise<{ choice: ModelChoice; provider: Provider | null } | typeof back> {
  const missing = programs.filter(program => !offers.some(offer => offer.harness === program.id) && same?.harness !== program.id).map((program): Offer => ({ label: `${program.name}, a model you name`, hint: "not found on this machine", harness: program.id, provider: null, model: null, from: null }))
  const typed = now && !offers.some(offer => offer.model !== null && sameModel(choiceOf(offer, offer.model), now)) ? [{ label: nameOf(now), hint: "your answer", harness: now.harness, provider: now.provider, model: now.model, from: null }] : []
  const list: Offer[] = [...typed, ...offers, ...missing]
  const choices: Choice<Offer | "same" | "other">[] = [
    ...list.map(offer => ({ label: offer.label, hint: offer.hint, value: offer })),
    ...(same ? [{ label: "The same model", hint: "a weaker check", value: "same" as const }] : []),
    { label: "Another service", hint: "a gateway, or any address that serves models", value: "other" },
  ]
  let selected = now ? list.findIndex(offer => offer.model === now.model && offer.harness === now.harness && offer.provider === now.provider) : same ? list.length : list.indexOf(firstOf(list)!)
  if (selected < 0) selected = 0
  for (;;) {
    const answer = await questions.pick({ title, about, choices, selected })
    if (answer === back) return back
    selected = choices.findIndex(choice => choice.value === answer)
    if (answer === "same") return { choice: same!, provider: null }
    if (answer === "other") {
      const other = await otherService(questions, providers)
      if (other !== back) return other
      continue
    }
    if (answer.model !== null) return { choice: choiceOf(answer, answer.model), provider: answer.from }
    const source = answer.label.split(",")[0]!, model = await questions.line({ title: `Which model of ${source}?`, about: `Its name, as ${source} itself writes it. It does not have to be one that Daychain knows.`, check: plainModel })
    if (model !== back) return { choice: choiceOf(answer, model), provider: answer.from }
  }
}

async function otherService(questions: Questions, known: Record<string, Provider>): Promise<{ choice: ModelChoice; provider: Provider } | typeof back> {
  let address = "", speaks: Provider["speaks"] = "openai", key = "", model = ""
  const steps = [
    async () => {
      const answer = await questions.line({ title: "At which address?", about: "For example https://models.acme.example/v1, or http://localhost:8080/v1 for a server on this machine.", value: address, check: plainAddress })
      if (answer !== back && answer !== address) { address = answer; speaks = guess(address).speaks }
      return answer
    },
    async () => {
      const answer = await questions.pick({ title: "Which language does it speak?", about: "Its documentation says with which of the two it is compatible.", choices: [{ label: "OpenAI", hint: "most services and local servers", value: "openai" as const }, { label: "Anthropic", value: "anthropic" as const }], selected: speaks === "openai" ? 0 : 1 })
      if (answer !== back) speaks = answer
      return answer
    },
    async () => {
      const answer = await questions.line({ title: "What is its key called?", about: "Only the name, for example ACME_MODELS. The key itself never goes in a file. Leave it empty when the service needs none.", value: key, check: plainKey })
      if (answer !== back) key = answer
      return answer
    },
    async () => {
      const answer = await questions.line({ title: "Which model?", about: "Its name, as the service writes it. Any name will do.", value: model, check: plainModel })
      if (answer !== back) model = answer
      return answer
    },
  ]
  for (let at = 0; at < steps.length;) {
    if (await steps[at]!() !== back) at++
    else if (at-- === 0) return back
  }
  const { name: base, local } = guess(address), provider: Provider = { speaks, url: address, ...(key ? { key } : {}), ...(local ? { local } : {}) }
  let name = base
  for (let number = 2; known[name] && !Bun.deepEquals(known[name], provider) || name === reach.id || programs.some(program => program.id === name); number++) name = `${base}-${number}`
  return { choice: { harness: reach.id, provider: name, model, effort: "" }, provider }
}

/** Said before writing, so that nobody finds out later. It does not stop anything. */
function notInstalled(context: Context, { maker, judge }: Answers): string[] {
  const needed = new Set([maker, ...(judge ? [judge] : [])].map(choice => choice.harness))
  return [...programs, reach].filter(program => needed.has(program.id) && !findProgram(program.command, around(context, null))).map(program => `${program.name} was not found on this machine${program === reach ? ". It is the program that talks to other services" : ""}. daychain doctor says how to get it.`)
}

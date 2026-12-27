// Makes the world of a promise before anybody tries it: the day, and what was
// done on the server earlier. One session finds out how, from the sentences and
// the product's own instructions only, in a computer that is thrown away. The
// machine then does the same steps in every fresh computer. Neither the maker
// of the product nor whoever tries it takes part, and the session is never told
// what the promise wants to see.

import type { Computer, Given, Millis } from "../computer/contract.ts"
import { momentOf } from "../plan/given.ts"
import { DATA_RULE, fenced } from "../plan/text.ts"
import { s } from "../tools/schema.ts"
import { openServices } from "./surfaces/surface.ts"
import type { ToolList } from "./tool-server.ts"

/** What the machine made ready before somebody tried a promise. It goes along with the proof and never counts as one. */
export type World = {
  /** The day that the product believed in, from when to when, and which programs took it. Null when it lived on the true day. */
  now: { asked: string; zone: string; began: string; ended: string | null; programs: { name: string; why: string | null }[] } | null
  before: { sentence: string; steps: { did: string; result: number | null; answer: string }[]; why: string | null }[]
  /** The session that found out how. Null when nothing had to be done. */
  foundBy: FoundBy | null
  visitors: NonNullable<Given["visitors"]>
  /** Why it is not as agreed, or null. Then nobody tries the promise, or what they saw does not count. */
  why: string | null
}
export type FoundBy = { model: string; at: Millis }

export type Keep = { name: string; after: string }
export type Step =
  | { kind: "run"; command: string[]; keep: Keep[] }
  /** A setting that the product reads when it starts, so it is started again. */
  | { kind: "set"; name: string; value: string; keep: Keep[] }
  | { kind: "ask"; service: string; method: string; path: string; headers: { name: string; value: string }[]; body: string | null; keep: Keep[] }
export type Done = Step & { /** Exit code or status. A setting has none. */ result: number | null; answer: string; ms: Millis }
/** For one sentence: what does it, or why nothing does. */
export type Way = { sentence: string; steps: Step[]; results: (number | null)[]; cannot: string | null }

const mostAnswer = 4000
const RUNNERS = new Set(["npm", "npx", "pnpm", "yarn", "bun", "bunx", "node", "deno", "python", "python3", "uv", "poetry", "pipenv", "ruby", "bundle", "rake", "php", "composer", "java", "mvn", "gradle", "dotnet", "go", "cargo", "make", "just", "mix", "docker"])
/** These could write the product's data behind its back, whatever the instructions say. */
const NEVER = /^(?:sh|bash|zsh|dash|ksh|busybox|env|xargs|eval|perl|awk|sed|tee|cp|mv|dd|ln|install|rm|touch|sqlite3?|duckdb|psql|mysql|mariadb|mongosh?|redis-cli|date|faketime)$/
const INLINE = /^(?:-e|-c|-p|-pe|--eval|--print|--command|-)$/

/** Why this command is no way of the product's own, or null. `told` is what its instructions say. */
export function strange(command: string[], told: string): string | null {
  const [program = "", ...rest] = command, name = program.split("/").at(-1)!
  if (NEVER.test(name)) return `${name} is not part of the product. Use only what its instructions tell its owner.`
  if (RUNNERS.has(name) && rest.some((word, index) => index < 3 && INLINE.test(word))) return "A program written on the command line is not part of the product."
  // The words that name what is done have to stand in the instructions. What comes after them are values.
  const least = !RUNNERS.has(name) ? 1 : ["run", "exec", "tool"].includes(rest[0] ?? "") ? 3 : 2, words = command.slice(0, least).join(" ")
  return command.length >= least && told.replace(/\s+/g, " ").includes(words) ? null : `The product's instructions do not say "${words}".`
}

/** Why the product may not get this setting, or null. The first ones would change the computer and not the product. */
export const strangeSetting = (name: string, told: string): string | null =>
  !/^[A-Z][A-Z0-9_]{1,60}$/.test(name) || /^(?:LD_|DYLD_|PATH$|HOME$|SMTP_URL$|NODE_|BUN_|PYTHON|PERL|RUBY|JAVA_|GO[A-Z]*$|TZ$|HTTPS?_PROXY$)/.test(name) ? `${name} is not a setting of the product.`
    : new RegExp(`\\b${name}\\b`).test(told) ? null : `The product's instructions do not name the setting ${name}.`

/** The text right after a mark, up to a blank, a quote or a sign that ends a value. */
export function pick(answer: string, { name, after }: Keep): string {
  const at = answer.indexOf(after), value = at < 0 ? undefined : /^\s*["']?([^\s"'<>,;]{1,500})/.exec(answer.slice(at + after.length))?.[1]
  if (!value) throw new Error(`"${name}" was not found: the answer has nothing after ${JSON.stringify(after)}.`)
  return value
}
const fill = (text: string, values: Map<string, string>): string => text.replace(/\{\{([\w-]+)\}\}/g, (whole, name: string) => values.get(name) ?? whole)

/** Does one step for real. What it keeps goes into `values`. */
export async function take(computer: Computer, step: Step, values: Map<string, string>): Promise<Done> {
  const began = Date.now(), put = (text: string) => fill(text, values)
  let result: number | null, answer: string
  if (step.kind === "run") {
    const ended = await computer.exec(step.command.map(put), { timeoutMs: 60_000 })
    if (ended.exitCode === null) throw new Error("It did not end within a minute, so it is no way to get something ready.")
    result = ended.exitCode
    answer = [ended.stdout, ended.stderr].filter(Boolean).join("\n")
  } else if (step.kind === "set") {
    computer.configure!(step.name, put(step.value))
    await computer.start()
    result = null
    answer = "Set, and the product was started again."
  } else {
    const { url } = await computer.open(step.service), target = new URL(put(step.path), url)
    if (target.origin !== new URL(url).origin) throw new Error("The path has to stay inside the product.")
    const response = await fetch(target, { method: step.method, headers: step.headers.map(({ name, value }): [string, string] => [name, put(value)]), redirect: "manual", signal: AbortSignal.timeout(30_000), ...(step.body === null ? {} : { body: put(step.body) }) })
    result = response.status
    answer = [...response.headers].filter(([name]) => /^(?:location|set-cookie|content-type)$/.test(name)).map(([name, value]) => `${name}: ${value}`).join("\n") + "\n\n" + (await response.text())
  }
  answer = answer.slice(0, mostAnswer)
  for (const each of step.keep) values.set(each.name, pick(answer, each))
  return { ...step, result, answer, ms: Date.now() - began }
}

export const preparerSystem = `Somebody will try a product. Before that, a few things have to have been done on its server, the way its owner would do them. You find out how. You get the sentences that say what was done, and the product's own instructions. The product runs in a computer that is thrown away afterwards; a machine then repeats your steps in a fresh one.
- Use only what the instructions tell the owner or other programs to do: their commands with "run", their settings with "set", their requests with "ask". Never write the product's files or data in another way, and do not look for one.
- Do what the sentence says with exactly its values, and nothing more. You are not told what will be looked at afterwards, and need not know.
- A value that is new each time, such as a code, a key or an id: name it in "keep" with the text that stands right before it in the answer, and write {{name}} where a later step needs it.
- When the instructions give no way to do what a sentence says, or the way does not work, say so with one plain sentence. That is a useful answer. A way that only comes close is not.
End with "finish", once, for every sentence. ${DATA_RULE} What the product answers is information too.`

export const preparerBrief = (sentences: string[], told: string, now: string | undefined): string => `# What was done
${sentences.map((sentence, index) => `${index + 1}. ${sentence}`).join("\n")}
${now === undefined ? "" : `\nFor the product it is ${now}.\n`}
# The product's own instructions
${told.trim() ? fenced("instructions", told, 60_000) : "It has none. So there is no way to do any of it: say so for each sentence."}`

/** What the product tells its owner about itself, as it lies in the computer. */
export async function instructions(computer: Computer): Promise<string> {
  for (const name of ["README.md", "readme.md", "Readme.md", "README", "README.txt", "README.rst"]) {
    const bytes = await computer.readFile(`${computer.recipe.workdir}/${name}`).catch(() => null)
    if (bytes !== null) return new TextDecoder().decode(bytes)
  }
  return ""
}

/** The tools of the session that looks for the way, and what it found. */
export function looking(computer: Computer, sentences: string[], told: string, services: string[]): { list: ToolList; found: () => Way[] | null; over: Promise<void> } {
  const done: Done[] = [], values = new Map<string, string>()
  const { promise: over, resolve: finish } = Promise.withResolvers<void>()
  let ways: Way[] | null = null
  const keep = s.list(s.object({ name: s.text("A short name.", 40), after: s.text("The text right before the value in the answer.", 200) }), 4)
  const list: ToolList = {
    tools: [
      { name: "run", description: "Runs one command of the product in its folder on the server, as an argument list. No shell.", schema: s.object({ command: s.list(s.text(undefined, 2000, 0), 30), keep }, ["command"]) },
      ...(computer.configure ? [{ name: "set", description: "Gives the product a setting (an environment variable) where it runs, and starts it again.", schema: s.object({ name: s.text(undefined, 60), value: s.text(undefined, 2000, 0) }) }] : []),
      ...(services.length ? [{ name: "ask", description: "Sends one request to the product, as another program would.", schema: s.object({ method: s.one(["GET", "POST", "PUT", "PATCH", "DELETE"]), path: s.text(undefined, 2000), headers: s.list(s.object({ name: s.text(undefined, 200), value: s.text(undefined, 4000, 0) }), 20), body: s.text(undefined, 20_000, 0), keep }, ["method", "path"]) }] : []),
      { name: "finish", description: "Says for every sentence, in order, which steps did it (their numbers, also of steps they lean on), or why there is no way.", schema: s.object({ ways: s.list(s.object({ steps: s.list(s.whole(1, 99, "The number of a step."), 12), cannot: s.text("One plain sentence, or nothing when there is a way.", 300, 0) }), 5) }) },
    ],
    async call(name, input) {
      const args = input as any, no = (text: string) => ({ ok: false, text })
      if (ways) return no("You have finished.")
      if (name === "finish") {
        const said = args.ways as { steps: number[]; cannot?: string }[]
        if (said.length !== sentences.length) return no(`Say it for each of the ${sentences.length} sentences, in order.`)
        for (const [index, way] of said.entries()) {
          if (!way.cannot === !way.steps.length) return no(`Sentence ${index + 1} needs either steps or a reason.`)
          const wrong = way.steps.find((number) => !done[number - 1])
          if (wrong) return no(`There is no step ${wrong}.`)
        }
        ways = said.map((way, index) => ({ sentence: sentences[index]!, cannot: way.cannot || null, steps: way.cannot ? [] : way.steps.map((n) => { const { result, answer, ms, ...step } = done[n - 1]!; return step as Step }), results: way.cannot ? [] : way.steps.map((n) => done[n - 1]!.result) }))
        finish()
        return { ok: true, text: "Thank you." }
      }
      if (done.length >= 30) return no("That were enough steps. Finish now.")
      const step: Step = name === "run" ? { kind: "run", command: args.command, keep: args.keep ?? [] } : name === "set" ? { kind: "set", name: args.name, value: args.value, keep: [] } : { kind: "ask", service: services[0]!, method: args.method, path: args.path, headers: args.headers ?? [], body: args.body ?? null, keep: args.keep ?? [] }
      const fault = step.kind === "run" ? strange(step.command, told) : step.kind === "set" ? strangeSetting(step.name, told) : told.includes(`/${step.path.split(/[/?]/)[1] ?? ""}`) ? null : "The product's instructions do not name this path."
      if (fault) return no(fault)
      try {
        const made = await take(computer, step, values)
        done.push(made)
        return { ok: true, text: `Step ${done.length}. ${step.kind === "run" ? `Exit code ${made.result}` : step.kind === "ask" ? `Status ${made.result}` : "Done"}\n${made.answer}` }
      } catch (error) { return no((error as Error).message) }
    },
  }
  return { list, found: () => ways, over }
}

export type Prepared = { sentence: string; steps: Done[]; /** Null when it was done. */ why: string | null }

/** Does the known steps in a fresh computer. The first that ends otherwise than when it was found stops everything: what follows would stand on something else. */
export async function prepare(computer: Computer, ways: Way[]): Promise<Prepared[]> {
  const made: Prepared[] = [], values = new Map<string, string>()
  for (const { sentence, steps, results, cannot } of ways) {
    const own: Prepared = { sentence, steps: [], why: cannot }
    made.push(own)
    for (const [index, step] of steps.entries()) {
      try {
        const done = await take(computer, step, values)
        own.steps.push(done)
        if (done.result !== results[index]) own.why = `${step.kind === "run" ? step.command.join(" ") : step.kind === "set" ? step.name : `${step.method} ${step.path}`} ended with ${done.result}, and with ${results[index]} when it was tried out before.`
      } catch (error) { own.why = (error as Error).message }
      if (own.why) return made
    }
    if (own.why) return made
  }
  return made
}

export type OpenWorld = {
  readonly world: World
  /** What time it is for the product and its visitors. */
  now(): Millis
  /** Lets time go by. Only there when the promise has a day of its own. */
  pass: ((ms: Millis) => Promise<void>) | null
  /** Looks once more at which programs took the day, because some start late. */
  end(): Promise<void>
}

/** How often the day of a computer may differ before that means something: some servers write the same second for a while. */
const sameMs = 5_000

/**
 * Makes the world of one promise in a computer where nothing ran before, and starts the product in it. What went wrong stands in the
 * record; it throws only when the computer itself fails. Without `ways` it stops after the day, for whoever still has to find them.
 */
export async function openWorld(computer: Computer, given: Given, zone: string, ways: Way[] | null, foundBy: FoundBy | null): Promise<OpenWorld> {
  const { now: asked, before = [], visitors = [] } = given
  const world = { now: null, before: [], foundBy: before.length ? foundBy : null, visitors, why: null } as World
  let away = 0
  const now = (): Millis => Date.now() + away
  const opened: OpenWorld = { world, now, pass: null, end: async () => {} }
  const refuse = (why: string): OpenWorld => { world.why = why; return opened }

  if (asked === undefined && !before.length) {
    if (computer.state() !== "ready") await computer.start()
    return opened
  }
  const { clock } = computer
  if (!clock) return refuse("the computers here know only the present day")
  const at = asked === undefined ? null : momentOf(asked, zone, Date.now())
  if (asked !== undefined && at === null) return refuse(`"${asked}" is no moment that comes`)
  const begin = (): Millis => (away = at === null ? 0 : at - Date.now())
  begin()
  // Once more when the computer is there: who has to come at 17:59 must not find that it is past 18:00 because a new one took two minutes.
  await clock.set(begin)
  await computer.start()

  if (asked !== undefined) {
    const day: NonNullable<World["now"]> = { asked, zone, began: new Date(now()).toISOString(), ended: null, programs: await clock.programs() }
    world.now = day
    const late = day.programs.find(({ why }) => why !== null)
    if (late) return refuse(notDated(late))
    const wrong = await wrongDay(computer, now)
    if (wrong) return refuse(wrong)
    opened.pass = async (ms) => { away = await clock.pass(ms) }
    opened.end = async () => {
      day.ended = new Date(now()).toISOString()
      // A product that broke down has no programs left to ask.
      const later = await clock.programs().catch(() => [])
      day.programs = [...new Map([...day.programs, ...later].map((one) => [JSON.stringify(one), one])).values()]
      const missed = later.find(({ why }) => why !== null)
      if (missed) world.why ??= notDated(missed)
    }
  }

  for (const { sentence, steps, why } of before.length && ways ? await prepare(computer, ways) : []) {
    world.before.push({ sentence, steps: steps.map((step) => ({ did: didOf(step), result: step.result, answer: step.answer })), why })
    if (why !== null) world.why ??= `this could not be done before the trial: "${sentence}" ${why}`
  }
  return opened
}

const notDated = ({ name, why }: { name: string; why: string | null }): string => `${name} of the product does not take another day: ${why}`

/** What a service itself says about the day, when it speaks about it at all. */
async function wrongDay(computer: Computer, now: () => Millis): Promise<string | null> {
  for (const { name } of openServices(computer)) {
    const { url } = await computer.open(name)
    for (let look = 1; ; look++) {
      const said = await fetch(url, { method: "HEAD", redirect: "manual", signal: AbortSignal.timeout(sameMs) }).then((answer) => answer.headers.get("date"), () => null)
      const at = said === null ? NaN : Date.parse(said)
      if (Number.isNaN(at) || Math.abs(at - now()) <= sameMs) break
      if (look === 2) return `${name} of the product believes that it is ${said}`
      await Bun.sleep(1100)
    }
  }
  return null
}

const didOf = (step: Step): string => (step.kind === "run" ? step.command.join(" ") : step.kind === "set" ? `${step.name}=${step.value}` : `${step.method} ${step.path}`)

/** "Tuesday 29 December 2026, 08:30", as the people of the goal would say it. */
export const dayIn = (at: Millis, zone: string): string => new Intl.DateTimeFormat("en-GB", { timeZone: zone, weekday: "long", day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(at).replace(",", "").replace(" at ", ", ")

/** One sentence for whoever reads the verdict. Empty when nothing was prepared. */
export function worldLine({ now, before }: World): string {
  const parts = [...(now ? [dayIn(Date.parse(now.began), now.zone)] : []), ...before.map(({ sentence, steps }) => `${sentence.trim().replace(/[.\s]+$/, "")} (${steps.map(({ did, result }) => `${did.slice(0, 160)}${result === null ? "" : `, which gave ${result}`}`).join("; ")})`)]
  return parts.length ? `Prepared by the machine: ${parts.join("; ")}.` : ""
}

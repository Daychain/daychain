// A service with a project whose engine talks, and with a Quin who follows a script. Everything else is real: the calls of api/, the databases, the processes.

import { readdirSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import type { Caller } from "../../../api/contract"
import { createApi } from "../../../api/src/index"
import type { Joined } from "../../../api/src/index"
import type { Input, Name, Output } from "../../../api/operations"
import type { HarnessProvider } from "../../../engine/src/contract"
import { type Actor, scriptedProvider } from "../../../engine/src/harness/scripted"
import { systemClock } from "../../../engine/src/tools/clock"
import type { ServiceOptions } from "../../src/service"
import { answers, harness, type Harness, PACE, until } from "../service.harness"

export type Told = Parameters<Joined["tell"]>[0]
export const ENGINE = [process.execPath, join(import.meta.dir, "engine.ts")]
export type Quin = (actor: Actor, asked: string) => Promise<void>
type Spec = Actor["spec"]

export type Stage = Awaited<ReturnType<typeof stage>>
export async function stage(o: { quin?: Quin; provider?: HarnessProvider; settings?: object; more?: Partial<Omit<ServiceOptions, "env">>; home?: string } = {}) {
  const told: Told[] = [], specs: Spec[] = [], script = { quin: o.quin ?? (async (actor: Actor) => actor.say("I look after that.")) }
  // By this name it takes the place of the program that the factory of the project uses for him.
  const provider: HarnessProvider = o.provider ?? { ...scriptedProvider(async actor => { specs.push(actor.spec); actor.usage({ cost: 0.01 }); await script.quin(actor, [...actor.spec.brief.matchAll(/<message from="[^"]*">\n([\s\S]*?)\n<\/message>/g)].at(-1)?.[1] ?? "") }, systemClock()), id: "claude" }
  let api: Joined | null = null
  const it: Harness = harness({
    engineCommand: ENGINE, pace: PACE, ...(o.settings ? { settings: o.settings } : {}), ...(o.home ? { home: o.home } : {}), harnesses: [provider], models: { picks: [{ harness: provider.id, model: "made-up", effort: "" }] },
    createApi: (given: Parameters<typeof createApi>[0]) => { api = createApi(given); const tell = api.tell; api.tell = event => { told.push(event); tell(event) }; return api }, ...o.more,
  })
  await it.service.up
  let shop = ""
  const door = () => it.service.engines.door(shop)!
  const play = async (what: object): Promise<{ turn: any; state: any }> => (await fetch("http://engine/play", { unix: door(), method: "POST", body: JSON.stringify(what) })).json() as Promise<any>
  /** Somebody who is here, with a sign-in, in a role. */
  function somebody(name: string, role: "viewer" | "member" | "owner" = "member"): Caller {
    const id = name.toLowerCase(), book = it.service.people.book
    if (!book.get(id)) it.service.store.sql.run("INSERT INTO person(id, name, role, added) VALUES(?,?,?,?)", id, name, role, 1_000)
    return { kind: "person", person: { id, name, role }, signIn: `s_${id}`, surface: "app" }
  }
  const programOf = (who: Caller, name = "helper"): Caller => ({ kind: "program", person: (who as Extract<Caller, { kind: "person" }>).person, program: { id: `p_${name}`, name: `${name} program`, grant: {} }, signIn: `sp_${name}`, surface: "agent", says: null }) as unknown as Caller
  const anna = somebody("Anna", "owner")
  /** Through all of api/, as a person does it in the app. */
  async function ask<N extends Name>(name: N, input: Input<N>, by: Caller = anna, key: string = crypto.randomUUID()): Promise<Output<N>> {
    // An outside agent needs a sign-in that a person made. What api/ asks of it is tried in api/test, and here it goes to the service at once.
    if (by.kind === "program") return it.call(name, input, { by })
    const answer = await api!.call(by, name, input, { key })
    if (answer.got === "job") return answer.job as unknown as Output<N>
    if (answer.got !== "data") throw Object.assign(new Error(answer.got === "problem" ? answer.problem.detail ?? answer.problem.title : `It answered ${answer.got}.`), { code: answer.got === "problem" ? answer.problem.code : answer.got, answer })
    return answer.data as Output<N>
  }
  // The real api/ keeps the long work, so the project is made through it.
  const there = it.service.projects.rows()[0]
  if (there) shop = there.id
  else {
    const job = await ask("projects.create", { name: "Garden shop", starter: "web" } as Input<"projects.create">), made = await until(async () => { const now = await ask("jobs.get", { job: job.id }); return now.ended ? now : null }, "The project")
    if (made.state !== "done") throw new Error(made.says)
    shop = (made.result as { project: string }).project
    const { digest } = await it.call("projects.setup", answers(shop))
    await it.call("approvals.give", { project: shop, seen: digest! })
  }
  await it.up(shop)
  const list = (input: Partial<Input<"messages.list">> = {}, by: Caller = anna) => ask("messages.list", { project: shop, ...input } as Input<"messages.list">, by)
  /** A message as this person sees it, once `check` is true of it. */
  const when = (id: string, check: (row: Output<"messages.get">) => unknown, what = "The message", by: Caller = anna) => until(async () => { const row = await ask("messages.get", { project: shop, message: id }, by); return check(row) ? row : null }, what, 8_000)
  const say = (to: string, text: string, more: Partial<Input<"messages.post">> = {}, by: Caller = anna, key?: string) => ask("messages.post", { project: shop, to, text, ...more } as Input<"messages.post">, by, key)
  const line = async (id: string, what: string, by: Caller = anna) => (await when(id, row => row.turns?.some(({ says }) => says === what), `"${what}"`, by)).turns!
  const bodies = async (input: Partial<Input<"messages.list">> = {}, by: Caller = anna): Promise<string[]> => (await list({ full: true, ...input }, by)).items.map(({ from, body }) => `${from.name}: ${body}`).reverse()
  return {
    it, shop, told, specs, script, play, somebody, programOf, anna, ask, list, when, line, say, bodies, get api() { return api! },
    /** What the engine was asked to do. */
    given: (kind: string): any[] => it.said(shop).flatMap(line => (line.action?.kind === kind ? [line.action] : [])),
    idle: () => it.service.stop(),
  }
}

/** Every file of a factory in which these words stand, whatever kind of file it is. */
export function filesWith(folder: string, words: string): string[] {
  const all = (at: string): string[] => readdirSync(at, { withFileTypes: true }).flatMap(one => { const path = join(at, one.name); return one.isDirectory() ? all(path) : one.isFile() ? [path] : [] })
  return all(folder).filter(path => statSync(path).size > 0 && readFileSync(path).includes(Buffer.from(words)))
}
/** The whole service in a process of its own, which kills itself at one moment, as a power cut would. test/messages/killed.ts says at which. */
export async function killed(home: string, plan: { at: string; do: unknown[] }): Promise<{ code: number | null; signal: string | null; said: string }> {
  const child = Bun.spawn([process.execPath, join(import.meta.dir, "killed.ts"), home, JSON.stringify(plan)], { stdout: "pipe", stderr: "pipe", env: { ...process.env } }), timer = setTimeout(() => child.kill("SIGKILL"), 25_000)
  const [out, err] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text()])
  await child.exited
  clearTimeout(timer)
  return { code: child.exitCode, signal: child.signalCode === null ? null : String(child.signalCode), said: `${out}${err}` }
}

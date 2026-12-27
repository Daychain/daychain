// A whole factory for work on the app: the real service with a real project, whose engine is engine.ts. It costs nothing,
// needs no network and touches no factory of somebody. When it ends, nothing is left.

import { rmSync } from "node:fs"
import { join } from "node:path"
import type { Output } from "../../../api/operations"
import { answers, harness, person, until } from "../../../server/test/service.harness"
import { doorOf } from "./engine"
import { type Facts, voice } from "./voice"

/** The people of a made-up factory. Their names are also what the mock takes as their sign-in. */
export const PEOPLE = { dev: ["Anna", "owner"], member: ["Ben", "member"], viewer: ["Vera", "viewer"] } as const
/** The engine may be silent for as long as somebody wants to see that. */
const PACE = { look: 250, pauses: [1_000, 3_000], healthy: 60_000, silent: 4_000, first: 20_000, dead: 86_400_000, stop: 8_000 }

export type Factory = Awaited<ReturnType<typeof makeFactory>>

/**
 *   goals   a shop in the middle of its work: goals in every state, a question, proof with pictures
 *   new     a project that nobody wished anything for
 */
export async function makeFactory({ name, project, port, holds }: { name: string; project: string; port: number; holds: "goals" | "new" }) {
  let id = ""
  const facts = async (): Promise<Facts> => {
    const [goals, questions] = (await Promise.all([`/projects/${id}/goals`, `/questions?project=${id}`].map(get))) as [{ items: Facts["goals"] }, { items: Facts["questions"] }]
    return { goals: goals.items, questions: questions.items }
  }
  // It takes the place of the program that the factory of the project names, so nothing is installed and nothing is asked.
  const speaks = { ...voice({ project: () => id, facts }), id: "claude" }
  const it = harness({ models: { picks: [] }, harnesses: [speaks], port, vault: false, createApi: undefined, syncEveryMs: 250, pace: PACE, version: "0.1.0", engineCommand: [process.execPath, join(import.meta.dir, "engine.ts")], settings: { name } })
  await it.service.up
  const { book } = it.service.people
  const signIns = Object.fromEntries(Object.entries(PEOPLE).map(([word, [person, role]]) => [word, book.addDevice(book.add(person, role).id, { name: `Browser of ${person}`, surface: "browser", way: "here", login: null }, null)]))
  async function get(path: string): Promise<unknown> {
    return (await fetch(`${it.service.url}/api/v1${path}`, { headers: { authorization: `Bearer ${signIns.dev!.token}` } })).json()
  }

  // A project of its own, as an owner makes one: its folder, its setup, and the yes to what stands there.
  const by = person("owner", signIns.dev!.device.person)
  const job = await it.call("projects.create", { name: project, starter: "web" }, { by })
  const end = await until(async () => {
    const now = (await get(`/jobs/${job.id}`)) as Output<"jobs.get">
    return now.ended ? now : null
  }, "The new project", 30_000)
  if (end.state !== "done") throw new Error(`The project was not made: ${end.says} ${JSON.stringify(end.error)}`)
  id = (end.result as { project: string }).project
  const { digest } = await it.call("projects.setup", answers(id), { by })
  await it.call("approvals.give", { project: id, seen: digest! }, { by })
  await until(() => it.service.engines.view(id)?.is === "up", "The engine", 30_000)

  /** Tells the engine what shall happen, and gives back its words. */
  async function tell(word: string): Promise<string> {
    const answer = await fetch("http://engine/", { unix: doorOf(it.home), method: "POST", body: JSON.stringify({ word, by: signIns.dev!.device.person }) })
    return answer.text()
  }
  const first = await tell(holds === "goals" ? "fill" : "present")

  return {
    url: it.service.url,
    id,
    first,
    tell,
    /** The real sign-in behind a word, or what was given. */
    tokenOf: (word: string): string => signIns[word]?.token ?? word,
    async stop(): Promise<void> {
      await it.service.stop()
      rmSync(it.root, { recursive: true, force: true })
    },
  }
}

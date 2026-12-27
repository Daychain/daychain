// A project with its list of improvements, a stand-in of GitHub, and the window between them, all on one clock that only the test moves.

import { gitHub } from "../../src/loop/github-hub"
import { type GitHub, type GitHubOptions, openGitHub, type Switch, type TrackerNews } from "../../src/loop/github"
import { ISSUES_A_DAY, LOOK_AFTER_MS, READ_EVERY_MS } from "../../src/loop/numbers"
import type { Improvement } from "../../src/loop"
import { KEY, standIn as hubStandIn } from "./github-stand-in"
import { setup } from "./helpers"
import { ANNA, QUIN } from "./stand-in"

export { ANNA, QUIN, KEY, ISSUES_A_DAY, LOOK_AFTER_MS, READ_EVERY_MS }
export const SECRET = "secret-of-the-hook", NOW_AND_THEN = 60_000, HOUR = 3_600_000, DAY = 24 * HOUR
const open: { stop: () => unknown }[] = []
/** For afterEach of every file that makes one: ports are few. */
export const finish = async (): Promise<void> => { for (const one of open.splice(0)) await one.stop() }

/** `patience`: so long the engine waits for an answer. Short where answers get lost on purpose, and long elsewhere, because a busy computer is slow. */
export function world({ patience = 2_000, ...o }: { file?: string; more?: Partial<GitHubOptions>; patience?: number } = {}) {
  const shop = setup({ ...(o.file ? { file: o.file } : {}) }), { clock } = shop, hub = hubStandIn({ clock: () => clock.now, slowMs: patience * 2 })
  // Commits as git names them, so that a link to a change can be made.
  const { goal } = shop.engine.factory
  shop.engine.factory.goal = async (project, id) => { const now_ = await goal(project, id); return now_ && { ...now_, revision: now_.revision && now_.revision.slice(1).padStart(40, "c") } }
  const keys = new Map([["github", KEY]]), told: TrackerNews[] = [], cleared: string[] = [], trouble: string[] = [], left: { host: string; bytes: number }[] = []
  const make = (db = shop.db, loop = shop.loop): GitHub => openGitHub({
    db, loop, now: () => clock.now, everyMs: null, pause: async ms => { clock.now += ms }, trackers: { github: gitHub({ api: hub.api, timeoutMs: patience }) },
    key: async (_project, name) => keys.get(name) ?? (() => { throw new Error("There is no such key.") })(), secrets: async () => [SECRET], person: (_tracker, account) => (account === "berta" ? { id: "berta", name: "Berta" } : null),
    tell: news => void told.push(news), clear: news => void cleared.push(news), trouble: (_project, line) => void trouble.push(line), left: one => void left.push({ host: one.host, bytes: one.bytes }), ...o.more,
  })
  const w = {
    ...shop, hub, keys, told, cleared, trouble, left, make, window: make(),
    /** A killed service that starts again on the same file. */
    restart() { shop.loop.close(); shop.db.close(); const next = shop.open(); Object.assign(w, next, { window: make(next.db, next.loop) }) },
    connect: () => w.window.connect("shop", { place: "garden/shop", key: "github" }, ANNA),
    /** Turns it on as a person does: with what the preview showed. */
    async on(...which: Switch[]) {
      for (const one of which) await w.window.turn("shop", one, true, one === "reads" ? {} : { seen: (await w.window.preview("shop", one)).seen }, ANNA)
    },
    /** Time goes on, and the service looks whether something is due. */
    async later(ms = READ_EVERY_MS, times = 1) { for (let i = 0; i < times; i++) { clock.now += ms; await w.window.tick() } },
    all: (): Improvement[] => w.loop.list({ project: "shop", limit: 500 }).items,
    one: (number: number) => w.loop.get(number)!,
    look: (number: number, sentence = "Customers can pay again.") => w.loop.look(number, { sentence }, QUIN),
    /** From understood to proven, by the factory of the test. `main`: the repair is on the main branch. */
    async repair(number: number, main: boolean) {
      shop.engine.script.main = main
      await w.loop.start(number, {}, ANNA)
      await w.loop.tick()
    },
  }
  open.push({ stop: async () => { await w.window.close(); w.loop.close(); hub.stop() } })
  return w
}
export type World = ReturnType<typeof world>

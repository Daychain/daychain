// The process that exchanges the program or the data of a factory on a computer. The service leaves its place to it: this takes over the same process, with
// the same number, so whoever started the service (the app, a terminal, `daychain up`) sees that it goes on. It does the work of linux/src with the
// service as its child, and watches over that child until it ends. When this process is killed, the child ends in good order too, and the next start of
// the service finishes or undoes what was begun: gate.ts.

import { existsSync } from "node:fs"
import { type Ask, changes, programFile, readAsks, said, writeSaid } from "../../../linux/src/asked/ask"
import { carryOut, type Outcome } from "../../../linux/src/asked/carry-out"
import { aloneAfter } from "../../../linux/src/commands/lock"
import type { Places } from "../../../linux/src/contract"
import { RELEASE_KEY } from "../../../linux/src/program/release-key"
import { handsBy } from "../../../linux/src/update/hands"
import { programOf, versionNow } from "../../../linux/src/update/programs"
import { stateHome } from "../config"
import { type Child, childOf } from "./child"
import { LEAVES } from "./line"
import { ownOf } from "./own"
import { limits, step } from "./pace"
import { computer } from "./places"
import { isWhole, itself, keepOwn, withoutPages } from "./program"

/** The next request that takes the service out of its place. */
export const nextChange = (data: string): Ask | null => readAsks(data).find(ask => changes(ask.word) && !said(data, ask.id)?.ended) ?? null

/** `args`: what followed "serve". Ends the process. */
export async function change(args: string[], version: string): Promise<never> {
  const home = stateHome(), places = computer(home), enough = new AbortController()
  /** The version that is in place: this very program, or one that an update brought. */
  const program = (): string[] => { const now = versionNow(places); return now === version || !now ? [...itself(), "serve", ...args] : [programOf(places, now), "serve", ...withoutPages(args)] }
  let child: Child | null = null, ending = false
  // Somebody wants the factory to stop. What is halfway is finished first, or it would be left halfway.
  const stop = (): void => { ending = true; enough.abort(); if (watching) void child?.stop().then(() => process.exit(0)) }
  let watching = false
  process.on("SIGTERM", stop).on("SIGINT", stop).on("SIGHUP", () => {})
  for (const out of [process.stdout, process.stderr]) out.on("error", () => {})

  for (;;) {
    const ask = nextChange(places.data)
    child ??= childOf({ home, program, before: ask && ownOf(ask).before })
    child.catches(true)
    if (ask) await exchange(ask, child, computer(home, ownOf(ask).copies), version, enough.signal)
    if (ending) { await child.stop(); process.exit(0) }
    await child.start()
    child.catches(false)
    watching = true
    const code = await child.over()
    watching = false
    if (code !== LEAVES || ending) process.exit(code)
    child = null
  }
}

async function exchange(ask: Ask, service: Child, where: Places, version: string, enough: AbortSignal): Promise<void> {
  const { data } = where, file = programFile(data, ask.id)
  const tell = (says: string, part: number | null = null, more: Partial<Parameters<typeof writeSaid>[2]> = {}): void => { console.log(`update: ${says}`); try { writeSaid(data, ask.id, { v: 1, says, part, ended: null, result: null, error: null, ...more }) } catch { /* With a full disk nobody hears it, and it goes on. */ } }
  let end: Outcome
  try {
    end = await aloneAfter(where, async () => {
      if (ask.word === "update" && isWhole()) keepOwn(where, version)
      return carryOut({
        where, service, hands: handsBy(where), handsOf: of => handsBy(where, of === version ? undefined : [programOf(where, of)]), limits, step, key: RELEASE_KEY, enough, now: Date.now, file: existsSync(file) ? file : null,
        say: text => console.log(`update: ${text}`), tell,
      }, ask)
    })
  } catch (error) { end = { error: (error as Error).message } }
  if ("error" in end) tell(end.error, null, { ended: Date.now(), error: end.error, ...(end.went ? { went: end.went } : {}) })
  else tell(end.says, 1, { ended: Date.now(), result: end.result })
}

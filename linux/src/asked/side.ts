// The requests of a server's service, as the administrator's command handles them. The folder belongs to the factory's user, so everything in it is read
// and written by a process of that user: a link there in the place of a file leads the administrator nowhere.

import { existsSync, rmSync } from "node:fs"
import { join } from "node:path"
import type { Places } from "../contract"
import { asFactory, environment, itself } from "../update/hands"
import { type Ask, asksIn, type Known, readAsk, readAsks, type Said, said, writeKnown, writeSaid } from "./ask"

/** While it is there, the server looks into the folder: linux/unit/daychain-asked@.path. */
export const NEW = "new"
export type Open = { ask: Ask; /** Somebody began it before. */ begun: boolean }
export type Side = { open(): Promise<Open[]>; say(id: string, said: Said): Promise<void>; known(known: Known): Promise<void> }

export function sideOf(where: Places, program: string[] = itself()): Side {
  async function run(word: string, given: unknown = null): Promise<string> {
    const child = Bun.spawn([...asFactory(where), ...program, "server:asks", where.data, word], { cwd: "/", env: environment(where), stdin: Buffer.from(JSON.stringify(given)), stdout: "pipe", stderr: "pipe", detached: true, timeout: 60_000 })
    const [out, wrong, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited])
    if (code) throw new Error(wrong.replace(/\p{Cc}+/gu, " ").trim().slice(0, 1_000) || "The requests of the factory could not be read.")
    return out
  }
  return {
    // What that user says is looked at once more here, because nothing in it may be believed.
    async open() { return (JSON.parse(await run("open")) as Open[]).flatMap(({ ask, begun }) => { const good = readAsk(JSON.stringify(ask)); return good ? [{ ask: good, begun: begun === true }] : [] }) },
    async say(id, said) { await run("say", { id, said }) },
    async known(known) { await run("known", known) },
  }
}

/** `server:asks <data folder> <word>`, as the factory's user. Gives the exit code. */
export async function side([data = "", word = ""]: string[]): Promise<0 | 1 | 2> {
  if (!data.startsWith("/")) return 2
  process.umask(0o077)
  try {
    if (word === "open") {
      // First this, and then the look: what comes in between is seen now or calls the server once more.
      rmSync(join(asksIn(data), NEW), { force: true })
      process.stdout.write(JSON.stringify(readAsks(data).flatMap(ask => { const now = said(data, ask.id); return now?.ended ? [] : [{ ask, begun: now !== null }] }) satisfies Open[]))
      return 0
    }
    const given = JSON.parse(await Bun.stdin.text()) as never
    if (!existsSync(asksIn(data))) return 0
    // When whoever asked does not wait any more, there is nobody to tell.
    if (word === "say") { const { id, said } = given as { id: string; said: Said }; if (readAsks(data).some(ask => ask.id === id)) writeSaid(data, id, said) }
    else if (word === "known") writeKnown(data, given)
    else return 2
    return 0
  } catch (error) {
    process.stderr.write(`${(error as Error).message}\n`)
    return 1
  }
}

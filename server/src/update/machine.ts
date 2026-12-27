// Who does what the service cannot do to itself. On a computer that is this program, started again beside it or in its place. On a server it is the
// administrator's command, which systemd starts as soon as a request lies in the folder (linux/src/asked/command.ts). For the rest of the service both
// are the same.

import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { setPriority } from "node:os"
import { basename, dirname, join } from "node:path"
import { type Ask, asksIn, dropAsk, known, readAsks, type Said, said, type Word, writeAsk } from "../../../linux/src/asked/ask"
import { NEW } from "../../../linux/src/asked/side"
import { type Copy, copiesIn, notFor } from "../../../linux/src/backup/copies"
import { places } from "../../../linux/src/contract"
import { goOn } from "../../../linux/src/update/hold"
import { COMPUTER, isOld, NO_WAY_BACK, wayBack } from "../../../linux/src/update/way-back"
import { FULL, ownOf } from "./own"
import { computer, folderOn, OF_FACTORY, prepare } from "./places"
import { isWhole, itself } from "./program"

export type CopyHere = Copy & { /** The folder that it lies in. */ in: string; /** What it is called there. Two factories that make a copy in the same second call it the same, so `id` says more for one that is not ours. */ name: string; /** This factory made it. Another one can keep its copies on the same disk. */ own: boolean }
export type Machine = {
  kind: "computer" | "server"
  /** The folder with the requests. */
  data: string
  /** What an owner reads about going on after a copy or the version of before was put back. */
  goOn: string
  /** Null when this can be done here now. Otherwise why not, for the owner. */
  cannot(word: Word): string | null
  /** The newest first, also those of other factories that lie beside ours. */
  copies(): CopyHere[]
  /** Why a copy can never be put back here, whatever is in it. Null: it can. */
  notHere(copy: CopyHere): string | null
  /** Where the next copy goes. */
  into(): string
  wayBack(): { version: string; at: number } | null
  /** Hands a request over and waits for its end, while the service goes on. */
  aside(ask: Ask, signal: AbortSignal, hear: (said: Said) => void): Promise<Said>
  /** Hands over a request that takes the service itself out of its place. */
  hand(ask: Ask): void
  /** Has the server look at the folder again. */
  look(): void
  /** What an earlier service left there and nobody waits for. */
  clear(): void
}

const LOOK_MS = 250
/** The administrator's command begins within seconds. */
const TAKEN_MS = 60_000

/** Waits until it has ended. `over`: a sentence as soon as nobody can be at it any more, and null until then. */
export async function heard(data: string, id: string, signal: AbortSignal, hear: (said: Said) => void, over: () => string | null = () => null): Promise<Said> {
  for (let last = ""; ; await Bun.sleep(LOOK_MS)) {
    const gone = over(), now = said(data, id), text = JSON.stringify(now)
    if (now && text !== last) { last = text; if (!now.ended) hear(now) }
    if (now?.ended) return now
    if (gone) return { v: 1, says: gone, part: null, ended: Date.now(), result: null, error: gone }
    signal.throwIfAborted()
  }
}

export function computerHere(o: { home: string; version: string; key: string; copies(): string | null }): Machine {
  const chosen = (): string | null => { const at = o.copies(); return at && folderOn(at, o.key) }
  const usual = computer(o.home), { data } = usual, into = (): string => chosen() ?? usual.backups
  const folders = (): string[] => {
    const at = o.copies(), others = at && existsSync(at) ? readdirSync(at).filter(name => OF_FACTORY.test(name)).map(name => join(at, name)) : []
    return [...new Set([usual.backups, ...others])]
  }
  return {
    kind: "computer", data, into, goOn: goOn(usual),
    cannot(word) {
      const at = o.copies()
      if (word === "backup" && at && !existsSync(at)) return `The folder for the copies is not there: ${at}. Connect the disk that it is on, or choose another folder.`
      if (word === "update" && !isWhole()) return "This Daychain runs from its source files and not as one program, so there is nothing to exchange. Get the newer files instead, and start it again."
      if (word === "back" && !this.wayBack()) return NO_WAY_BACK
      if (word === "back" && !isWhole()) return "This Daychain runs from its source files and not as one program, so it cannot go back by itself."
      return null
    },
    copies: () => folders().flatMap(folder => copiesIn({ backups: folder, admin: usual.admin }).map(copy => { const own = folder === usual.backups || folder === into(); return { ...copy, id: own ? copy.id : `${copy.id}.${folder.slice(-8)}`, name: copy.id, in: folder, own } })).sort((a, b) => b.made - a.made),
    notHere: copy => notFor(copy, COMPUTER, o.version),
    wayBack() { const back = existsSync(usual.admin) ? wayBack(usual) : null; return back && { version: back.from, at: back.at } },
    async aside(ask, signal, hear) {
      const copies = ownOf(ask).copies
      prepare(o.home, computer(o.home, copies), o.version)
      writeAsk(data, ask)
      const child = Bun.spawn([...itself(), "keep:copy", ask.id], { stdin: "pipe", stdout: "inherit", stderr: "inherit", env: { ...process.env, DAYCHAIN_HOME: o.home }, detached: true })
      // People and engines come first. It has the whole day.
      try { setPriority(child.pid, 10) } catch { /* Then it goes as fast as the rest. */ }
      // Nobody waits for it any more: it sees the end of its input, throws away what is halfway and ends.
      const end = (): void => { try { void child.stdin.end() } catch { /* It is gone. */ } }
      signal.addEventListener("abort", end)
      try { return await heard(data, ask.id, signal, hear, () => (child.exitCode === FULL ? "The disk of the factory's computer is full, so nothing could be done. Make room on it and try again." : child.exitCode !== null || child.signalCode !== null ? "The process that did it was ended in the middle. Nothing is half: what was not finished counts for nothing." : null)) } finally {
        signal.removeEventListener("abort", end)
        end()
        await child.exited
        dropAsk(data, ask.id)
      }
    },
    hand: ask => void writeAsk(data, ask),
    look() {},
    clear() { for (const ask of readAsks(data)) if (!ownOf(ask).job || !["restore", "update", "back"].includes(ask.word)) dropAsk(data, ask.id) },
  }
}

/** `home` is the link `live` in the data folder of the factory. */
export function serverHere(home: string, version: string): Machine {
  const data = dirname(home), short = basename(data)
  const older = `This server was set up by an older version, which does not take this from the app. Its administrator types once: sudo daychain server:install`
  const look = (): void => { mkdirSync(asksIn(data), { recursive: true, mode: 0o700 }); writeFileSync(join(asksIn(data), NEW), "", { mode: 0o600 }) }
  return {
    kind: "server", data, look, goOn: goOn(places(short)),
    hand(ask) { writeAsk(data, ask); look() },
    into: () => known(data)?.backups ?? "",
    cannot(word) {
      if (!existsSync(asksIn(data)) || !known(data)) return older
      if (word === "back" && !this.wayBack()) return NO_WAY_BACK
      return null
    },
    copies: () => { const now = known(data); return now ? now.copies.map(copy => ({ ...copy, name: copy.id, in: now.backups, own: true })) : [] },
    notHere: copy => notFor(copy, short, version),
    // The list may be an hour old, or older when nobody calls the server. What is over by then is not offered any more.
    wayBack: () => { const back = known(data)?.wayBack; return back && !isOld(back) ? back : null },
    async aside(ask, signal, hear) {
      const since = Date.now()
      this.hand(ask)
      try { return await heard(data, ask.id, signal, hear, () => (!said(data, ask.id) && Date.now() - since > TAKEN_MS ? `The server did not take the request. Its administrator sees why with: systemctl status daychain-asked@${short}` : null)) } finally { dropAsk(data, ask.id) }
    },
    clear() { for (const ask of readAsks(data)) if (!ownOf(ask).job) dropAsk(data, ask.id) },
  }
}
/** Files of a fetch that nobody ended. */
export function clearHalf(data: string): void {
  const folder = asksIn(data)
  if (!existsSync(folder)) return
  const wanted = new Set(readAsks(data).map(({ id }) => `${id}.program`))
  for (const name of readdirSync(folder)) if (name.endsWith(".program") && !wanted.has(name)) rmSync(join(folder, name), { force: true })
}

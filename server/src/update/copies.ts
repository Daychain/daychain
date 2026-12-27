// The copies of the factory, as an owner sees them: which there are and whose, when one is made without anybody asking, what is wrong with them, and
// what would be lost when one is put back.

import type { Handlers } from "../../../api/contract"
import { whoOf } from "../../../api/src/jobs"
import { quote } from "../../../api/src/words"
import { dropAsk, type Said } from "../../../linux/src/asked/ask"
import { isAhead } from "../../../linux/src/backup/copies"
import { leftOut } from "../../../linux/src/backup/manifest"
import { due, room } from "../backup/daily"
import { byProject, since } from "../backup/since"
import { CLOSED, type Keys } from "../backup/word"
import { no } from "../no"
import { hourIn } from "../notices/clock"
import { pageOf } from "../page"
import type { Frame, Part, Work } from "./frame"
import type { CopyHere } from "./machine"
import { FIRST_MS } from "./pace"

const HOUR = 3_600_000, DAY = 24 * HOUR
/** So many copies in a day are enough for any program. Each takes room, and only a person can tell what another one is good for. */
const FOR_PROGRAMS = 4
/** After a failure it waits twice as long each time, up to a day: a copy reads everything there is, and what is wrong is seldom over within the hour. */
export const waits = (failed: number): number => Math.min(24, 2 ** Math.max(0, failed - 1)) * HOUR

const KEYS: Record<string, string> = {
  "only-here": "The keys in it open only on this computer. To open them on another one as well, an owner has a recovery word made: daychain backups:set-word",
  "with-word": "The keys in it open on another computer with the recovery word that an owner has.",
}

export type Copies = Part & {
  /** Makes one, tries it out and says how that went. `from` and `to`: which part of the whole work it is. */
  copy(work: Work, from?: number, to?: number): Promise<Said>
  /** Once in a while: makes one when it is time. */
  round(): void
  /** What an owner should know about the copies and the keys in them. */
  watch(): Promise<void>
}

export function copiesOf(f: Frame): Copies {
  const { o, machine, when, possible, cannotLeave, ask, job, aside, trial } = f, { troubles, log, settings, now } = o, began = now()
  let looked = now(), tried = 0, failed = 0
  // Copies of other factories can lie on the same disk. They say nothing about whether this one has any.
  const own = (): CopyHere[] => machine.copies().filter(copy => copy.own)
  const newestGood = (): CopyHere | null => own().find(copy => !copy.wrong && !isAhead(copy, now())) ?? null
  /** Also by the name of its folder, which is what somebody has written down who lost the computer. */
  const found = (id: string): CopyHere => { const all = machine.copies(), named = all.filter(copy => copy.name === id); return all.find(copy => copy.id === id) ?? (named.length === 1 ? named[0]! : null) ?? no("not-found", "There is no such copy. The list of copies may have changed.", { at: "backup" }) }
  /** Of a computer: where the one lies that is meant. A server has one place for them, and its administrator knows it. */
  const placeOf = (it: CopyHere): string | null => (machine.kind === "computer" ? it.in : null)
  const another = ({ own, who }: CopyHere): string | null => (who ? (who.key === o.key ? null : who.name) : own ? null : "")

  async function copy(work: Work, from = 0, to = 1): Promise<Said> {
    tried = now()
    const why = machine.cannot("backup")
    try {
      if (why) no("not-now", why)
      await o.keys.fit()
      const said = await aside(work, ask("backup", { keep: settings.now().copiesKept }), from, to), { opened, keys } = said.result as { opened: boolean; keys: string }
      failed = 0
      if (opened) troubles.clear("copies")
      else troubles.put({ id: "copies", kind: "disk", project: null, what: "The last copy of this factory was not tried out, because there was no room on the disk to open it.", next: "It is tried again with the next copy.", fix: "Make room on the disk of the factory's computer.", fixes: "person" })
      await watch()
      return { ...said, says: [said.says, keys !== "none" && await o.keys.now() === "closed" ? CLOSED : KEYS[keys]].filter(Boolean).join(" ") }
    } catch (error) {
      const { message } = error as Error
      if (!work.signal.aborted && !f.ending.aborted) {
        failed++
        log.add("error", "copies", `No copy was made: ${message}`)
        const hours = waits(failed) / HOUR, good = newestGood()
        troubles.put({
          id: "copies", kind: "disk", project: null, what: `This factory could not make a copy of itself. ${message}`,
          next: `It is tried again in ${hours === 1 ? "an hour" : `${hours} hours`}. ${good ? `The last good copy is of ${when(good.made)}.` : why ? "Whether there is a good copy cannot be seen now." : "There is no good copy yet."}`,
          fix: "Look at what the sentence names, and then make a copy by hand to see that it works.", fixes: "person",
        })
      }
      throw error
    }
  }

  async function watch(): Promise<void> {
    const put = (id: string, kind: "disk" | "model-key" | "other", said: { what: string; next: string; fix: string } | null): void => { if (said) troubles.put({ id, kind, project: null, ...said, fixes: "person" }); else troubles.clear(id) }
    const keys = await o.keys.now()
    if (keys !== "unknown") put("copies:keys", "model-key", keys === "closed" ? { what: "The keys of this factory are closed. They came with a copy, and what opens them is not on this computer.", next: "Work that needs one of them waits.", fix: "Open them with the recovery word: daychain backups:open-keys. Whoever has no word puts each key in again." } : null)
    // While the disk is away its copies are not seen, and nothing about them has changed.
    if (machine.cannot("backup")) return
    const last = newestGood(), full = machine.kind === "computer" ? room(machine.into(), last) : null
    put("copies:room", "disk", full === null ? null : { what: full, next: "The factory goes on. The next copy fails when nothing changes.", fix: "Make room on that disk, keep copies for fewer days, or choose another folder for them." })
    const missing = leftOut((last?.left ?? []).filter(({ why }) => why !== "tidied"))
    put("copies:left", "other", missing ? { what: `The last copy of this factory is not of everything. ${missing}`, next: "The last copy that has such a project stays, however old it is. Each new copy tries it again.", fix: "Put that right, and then make a copy by hand to see that everything is in it." } : null)
    const ahead = own().filter(copy => isAhead(copy, now()))[0]
    put("copies:ahead", "other", ahead ? { what: `A copy of this factory says that it was made on ${when(ahead.made)}, and that is still to come. A clock is wrong, or it was when the copy was made.`, next: "New copies are made all the same, and this one does not go by itself.", fix: `Look at the clock of the factory's computer. When it is right, delete that copy: daychain backups:remove ${ahead.id}` } : null)
  }

  function round(): void {
    // What the administrator did on the server without the app is in the list within the hour.
    if (now() - looked > HOUR) { looked = now(); machine.look() }
    if (f.doing() || f.ending.aborted || now() - began < FIRST_MS || now() - tried < waits(failed)) return
    // On a server the list says it too when its administrator has a timer of their own for it.
    if (!due(newestGood()?.made ?? null, now(), Number(hourIn(settings.now().zone, now()).slice(0, 2)))) return
    if (machine.kind === "server" && machine.cannot("backup")) return
    job("backups.create", null, "A copy of the factory is being made.", work => copy(work))
  }

  /** Why this one cannot be put back or tried out here. */
  const cannot = (it: CopyHere, word: "restore" | "open"): string | null => machine.notHere(it) ?? possible(word)

  const handlers: Handlers = {
    "backups.list": {
      run: async ({ after, limit }) => pageOf(machine.copies().map(it => {
        const of = another(it), missing = leftOut(it.left ?? [])
        return { id: it.id, made: it.made, bytes: it.bytes, version: it.version, where: `${it.in}/${it.name}`, checked: it.opened, ...(it.wrong ? { wrong: it.wrong } : {}), ...(of === null ? {} : { of: of || "Another factory" }), ...(missing ? { missing } : {}) }
      }), { ...(after === undefined ? {} : { after }), ...(limit === undefined ? {} : { limit }) }),
    },
    "backups.create": {
      async run(_, { caller }) {
        const why = possible("backup")
        if (why) no("not-now", why)
        if (caller.kind === "program") {
          const today = own().filter(({ made }) => made > now() - DAY && made <= now())
          if (today.length >= FOR_PROGRAMS) no("limit", `There are ${today.length} copies of the last day already, and each takes room on the disk. A program makes no more than that. A person still can.`, { retry: Math.ceil((today[FOR_PROGRAMS - 1]!.made + DAY - now()) / 1_000) })
        }
        return job("backups.create", caller, "A copy of the factory is being made. Work goes on.", work => copy(work))
      },
    },
    "backups.check": {
      async run({ backup }, { caller }) {
        const it = found(backup), why = cannot(it, "open")
        if (why) no("not-now", why)
        return job("backups.check", caller, "The copy is being tried out. Work goes on.", work => aside(work, ask("open", { backup: it.name }, { copies: placeOf(it) })))
      },
    },
    "backups.remove": {
      async run({ backup }) {
        const it = found(backup), why = possible("remove")
        if (why) no("not-now", why)
        await f.during("A copy is being deleted.", async () => {
          const { error } = await machine.aside(ask("remove", { backup: it.name }, { copies: placeOf(it) }), f.ending, () => {})
          if (error !== null) no("refused", error)
        })
        log.add("info", "copies", `The copy ${backup} was deleted.`)
        return { removed: true }
      },
      async would({ backup }) {
        const it = found(backup), of = another(it), others = own().filter(copy => copy.id !== backup && !copy.wrong)
        const left = others.length ? `${others.length === 1 ? "One other copy of this factory stays" : `${others.length} other copies of this factory stay`}, the newest of ${when(others[0]!.made)}.`
          : of !== null ? "There is no good copy of this factory beside it." : it.wrong ? "There is no good copy beside it." : "It is the only good copy. When this computer breaks after that, everything is lost."
        return trial([`Deletes the copy of ${when(it.made)} for good.`, ...(of === null ? [] : [`It is a copy of ${of ? quote(of, 80) : "another factory"} and not of this one. Whoever has that factory may still need it.`]), left], possible("remove"))
      },
    },
    "backups.restore": {
      async run({ backup }, { caller }) {
        const it = found(backup), why = cannot(it, "restore") ?? cannotLeave()
        if (why) no("not-now", why)
        return job("backups.restore", caller, "Putting the copy back is being prepared.", async (work, made) => {
          const copies = placeOf(it), given = ask("restore", { backup: it.name }, { copies })
          try {
            work.say("The copy is tried out first, before anything changes.", 0)
            await aside(work, ask("open", { backup: it.name }, { copies }), 0, 0.6)
            return await f.exchange(work, given, made(), whoOf(caller))
          } catch (error) { dropAsk(machine.data, given.id); throw error }
        })
      },
      async would({ backup }) {
        const it = found(backup), of = another(it), name = of === null ? null : of ? quote(of, 80) : "another factory", lost = since(it.made, o.records), missing = leftOut(it.left ?? [])
        return trial([
          ...(name === null ? [] : [`This is a copy of ${name} and not of this factory. After it, this factory is that one: its name, its people, its projects and its rules take the place of these. When the other one still runs somewhere, there are two with one identity, and no app can tell them apart. Stop that one first, for good.`]),
          `The factory goes back to how it was on ${when(it.made)}, in version ${it.version}.`,
          name === null ? `Everything since ${when(it.made)} is set aside${lost ? `: ${lost}` : "."} It stays on this computer and is not deleted, but the factory does not work with it.` : "Everything that is in this factory now is set aside. It stays on this computer and is not deleted, but the factory does not work with it.",
          ...byProject(it.made, o.records, name === null), ...(missing ? [missing] : []),
          ...(it.ours === false ? ["Nobody can tell who wrote the list of this copy: this computer did not, or it is older than the way to tell. Whether every file is as that list says is looked at, and no more. Put it back only when you know who has had it."] : []),
          "Who came in or signed in since then has to do it again.", "The copy is tried out first. When it does not open, nothing changes.", machine.goOn,
        ], it.wrong ? `This copy is damaged: ${it.wrong}` : cannot(it, "restore") ?? cannotLeave())
      },
    },
  }
  return { handlers, copy, round, watch }
}
/** What the service that comes up with an older vault adds to the end of the job. The one before it could not see whether the vault opens: its key may lie in the keychain of the computer. */
export const withKeys = (said: Said, keys: Keys): Said => (said.error !== null || keys === "unknown" ? said : { ...said, says: keys === "closed" ? `${said.says} ${CLOSED}` : said.says, result: { ...said.result, keysLost: keys === "closed" } })

// What goes on by itself: reading what changed there, and writing what is due. One request after the other over all projects, as GitHub asks for, and
// after a failure more and more rarely.

import type { Id, Millis } from "../protocol"
import type { GitHubOptions } from "./github"
import { type createGive, Stop } from "./github-give"
import type { Places } from "./github-place"
import type { GitHubStore, Link } from "./github-store"
import type { Seen, Take } from "./github-take"
import { type Tracker, troubleIn } from "./github-tracker"
import { DAY, FAILS_TOLD, GITHUB_TICK_MS, KEY_WAIT_MS, LOOK_AFTER_MS, LOOKS_A_PASS, PARTS_A_PASS, RATE_TOLD_MS, READ_EVERY_MS, WAIT_MOST_MS, WAITING_A_PASS, WAITING_AGAIN_MS } from "./numbers"

const MINUTE = 60_000, HOUR = 60 * MINUTE

export type PassOptions = {
  o: GitHubOptions
  store: GitHubStore
  take: Take
  give: ReturnType<typeof createGive>
  places: Places
  now: () => Millis
  nameOf: (link: Pick<Link, "tracker">) => string
}
export function openPass({ o, store, take, give, places, now, nameOf }: PassOptions) {
  const { open, check, news, limited, hush, heard } = places
  let closed = false

  async function read(link: Link, tracker: Tracker): Promise<void> {
    // The name may lead somewhere else by now. A stranger's issues must not come in under the name of ours.
    try { await check(link, tracker) } catch (error) { if (!(error instanceof Stop)) throw error; if (!error.reads) return }
    const present = store.link(link.project)
    if (!present?.reads) return
    let { cursor } = present
    for (let part = 0; part < PARTS_A_PASS && !closed; part++) {
      const found = await tracker.changed(cursor), seen: Seen[] = []
      if (found.over) o.trouble?.(link.project, `${nameOf(link)}: ${found.over}`)
      for (const issue of found.issues) seen.push(await take.ask(present, tracker, issue))
      // The place in the list moves together with what was read up to it. Killed before this, it is all read again.
      store.together(() => {
        for (const one of seen) take.take(present, one)
        store.setLink(present, { cursor: found.cursor })
      })
      cursor = found.cursor
      if (!found.more) break
      if (part === PARTS_A_PASS - 1) store.setLink(present, { read_next: now() })
    }
    async function again(row: { number: number }): Promise<void> {
      const issue = await tracker.issue(row.number)
      if ("gone" in issue) return give.leave(store.row(link, row.number)!, issue.gone)
      const one = await take.ask(present!, tracker, issue)
      store.together(() => take.take(present!, one))
    }
    for (const row of store.rows(present, "due = 1")) await again(row)
    // These found no room. The newest first, because an old one has waited already, and only until there is no room again.
    const open = store.rows(present, "stopped IS NULL AND open = 1 AND due = 0"), waiting = open.filter(({ improvement }) => improvement === null).toSorted((a, b) => b.number - a.number)
    if (waiting.length && Math.max(...waiting.map(({ looked }) => looked)) < now() - WAITING_AGAIN_MS) for (const row of waiting.slice(0, WAITING_A_PASS)) {
      if (closed) return
      await again(row)
      const is = store.row(present, row.number)
      if (is?.improvement === null && is.open === 1 && is.stopped === null) break
    }
    // Nothing was heard of these for a day, the longest time first.
    for (const row of open.filter(({ improvement, looked }) => improvement !== null && looked < now() - DAY).toSorted((a, b) => a.looked - b.looked).slice(0, LOOKS_A_PASS)) await again(row)
    for (const row of store.rows(present, "wants IS NOT NULL")) store.together(() => take.follow(present, row))
  }

  /** What a failure means for the next time. A limit is kept to the second, as long as it can be true; everything else is tried again more and more rarely. */
  function failed(link: Link, error: unknown, which: "read" | "write"): void {
    const found = troubleIn(error)
    if (!found) throw error
    const before = store.link(link.project)?.[`${which}_fails`] ?? 0, auth = found.problem === "auth", wait = Math.min(auth ? KEY_WAIT_MS : WAIT_MOST_MS, MINUTE * 2 ** Math.min(20, before)), said = { [`${which}_fails`]: before + 1, [`${which}_why`]: found.message }
    if (found.problem === "rate") {
      const until = hush(link.tracker, found.retryAt, wait)
      store.setLink(link, { ...said, read_next: until, write_next: until })
      // Nobody has to know of a short one. After a long one people wonder why nothing comes.
      if (until - now() > RATE_TOLD_MS) o.tell?.({ news: news(link, "wait"), project: link.project, kind: "trouble", says: `${nameOf(link)} asks to wait for some hours because of too many requests. Until then nothing of ${link.name} is read or written.`, fix: "Nothing has to be done. It is tried again by itself. Whoever does not want to wait can look at once: daychain issues:sync" })
      return
    }
    // A key that was refused stays refused until somebody does something, and asking on would only look like an attack.
    store.setLink(link, { ...said, [`${which}_next`]: now() + (auth ? Math.max(wait, HOUR) : wait) })
    if (auth || before + 1 >= FAILS_TOLD) o.tell?.({ news: news(link, which), project: link.project, kind: "trouble", says: `${link.name} on ${nameOf(link)}: ${found.message}`, fix: auth ? `Give a key for ${link.name} that may ${which === "write" ? "read and write" : "read"} issues, and nothing else.` : null })
  }
  function worked(link: Link, which: "read" | "write"): void {
    heard(link.tracker)
    if (!store.link(link.project)?.[`${which}_fails`]) return
    store.setLink(link, { [`${which}_fails`]: 0, [`${which}_why`]: null })
    for (const what of [which, "wait"]) o.clear?.(news(link, what))
  }

  /** A time further away than any wait can be was written by a mistake, or the clock was set back. */
  const isUp = (at: Millis): boolean => at <= now() || at > now() + KEY_WAIT_MS

  async function pass(project: Id): Promise<void> {
    let link = store.link(project)
    if (!link || limited(link.tracker)) return
    if (link.reads && isUp(link.read_next)) {
      store.setLink(link, { read_next: now() + READ_EVERY_MS })
      try { await read(link, open(link, "Issues come in")); store.setLink(link, { looked: now() }); worked(link, "read") } catch (error) { failed(link, error, "read") }
    }
    link = store.link(project)
    if (closed || !link || !(link.remarks || link.issues || store.asked(link).length) || !isUp(link.write_next) || limited(link.tracker)) return
    // Asked without a connection first: most of the time there is nothing to write.
    const lost = store.unknown(link).some(({ at }) => at + LOOK_AFTER_MS <= now())
    if (!lost && !give.due(link)) return
    const tracker = open(link, "Texts about improvements")
    try {
      await check(link, tracker)
      await give.settle(link, tracker)
      const present = store.link(project)
      if (present) await give.write(present, tracker, async () => { const present = store.link(project); if (present) await check(present, tracker) })
      worked(link, "write")
    } catch (error) { if (!(error instanceof Stop)) failed(link, error, "write"); else if (store.link(project)?.held) store.setLink(link, { write_next: now() + HOUR }) }
  }

  let running: Promise<void> | null = null, again = false
  /** One request after the other, over all projects, as GitHub asks for. */
  function tick(): Promise<void> {
    if (closed) return Promise.resolve()
    if (running) { again = true; return running }
    running = (async () => {
      do {
        again = false
        for (const { project } of store.links()) {
          if (closed) return
          try { await pass(project) } catch (error) { o.trouble?.(project, `GitHub: ${(error as Error).message}`) }
        }
      } while (again && !closed)
    })().finally(() => { running = null })
    return running
  }
  const every = o.everyMs === undefined ? GITHUB_TICK_MS : o.everyMs, timer = every === null ? null : setInterval(() => void tick(), every)
  timer?.unref?.()

  return {
    tick, worked,
    /** Whether it looks by itself, and not only when somebody calls. */
    alone: every !== null,
    async close(): Promise<void> {
      closed = true
      if (timer) clearInterval(timer)
      await running
    },
  }
}
export type Pass = ReturnType<typeof openPass>

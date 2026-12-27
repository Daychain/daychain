// One list of what is wrong with the factory itself: since when, what is done about it, and who can help. Whoever finds something puts it here
// under a name that stays the same, and takes it away when it is over. Nobody has to decide any of it, so none of it goes to the Inbox.

import type { Database } from "bun:sqlite"
import type { TroubleNow, Troubles } from "./parts"
import type { Millis } from "./protocol"

const same = (a: TroubleNow, b: TroubleNow): boolean => JSON.stringify(a) === JSON.stringify(b)

export function openTroubles({ db, now = Date.now, clean = text => text }: { db: Database; now?: () => Millis; clean?: (text: string) => string }): Troubles {
  // What was wrong before the last stop. It is only shown again when somebody finds it again, and then with the time of the first time.
  const before = new Map((db.query("SELECT id, since FROM trouble").all() as { id: string; since: Millis }[]).map(row => [row.id, row.since]))
  const all = new Map<string, TroubleNow>(), hearers = new Set<Parameters<Troubles["follow"]>[0]>()
  const tell = (what: Parameters<Parameters<Troubles["follow"]>[0]>[0]): void => { for (const hear of [...hearers]) try { hear(what) } catch {} }
  const keep = (work: () => void): void => { try { work() } catch { /* It is still in the list, only the time of its beginning would be lost at the next start. */ } }

  return {
    put({ id, kind, project, what, next, fix, fixes }) {
      const old = all.get(id), trouble: TroubleNow = { id, kind, project, what: clean(what), next: clean(next), fix: fix === null ? null : clean(fix), since: old?.since ?? before.get(id) ?? now(), fixes }
      if (old && same(old, trouble)) return
      all.set(id, trouble)
      if (!old) keep(() => db.query("INSERT INTO trouble VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET since = excluded.since").run(id, trouble.since))
      tell({ is: old ? "changed" : "began", trouble })
    },
    clear(id) {
      const old = all.get(id)
      if (old || before.has(id)) keep(() => db.query("DELETE FROM trouble WHERE id = ?").run(id))
      before.delete(id)
      if (!old) return
      all.delete(id)
      tell({ is: "ended", trouble: old })
    },
    list: project => [...all.values()].filter(trouble => project === undefined || trouble.project === project).sort((a, b) => a.since - b.since),
    follow(hear) {
      hearers.add(hear)
      return () => void hearers.delete(hear)
    },
  }
}

// Telling an address outside what happens here, after Standard Webhooks (standardwebhooks.com): three headers, HMAC-SHA256 over number, time and
// body. Every message is written down before it goes and is tried again for about a day and a quarter, so a break here or there loses nothing.
//
// An address is a wish of somebody and not to be trusted: a private one would let its owner reach what only this computer reaches. The address
// is looked up here, checked, and then exactly that one is used. Looking it up again at the moment of sending would be a second chance for it to
// have become another one.

import { lookup } from "node:dns/promises"
import { request } from "node:https"
import { BlockList, isIP } from "node:net"
import { EVENT_TYPES, type ApiOptions, type Id, type Millis } from "../contract"
import type { Output } from "../operations"
import type { OneEvent, Seen } from "./events"
import { refuse, Refused } from "./refuse"
import { letters, newId, type ApiStore, type Row } from "./store"
import { cut, line, when } from "./words"

export type Hook = Output<"webhooks.list">["items"][number]
export type Delivery = Output<"webhooks.test">
export type Reach = (url: string, o: { method: "GET" | "POST"; headers?: Record<string, string>; body?: string; mostBytes: number; timeoutMs: number }) => Promise<{ status: number; headers: Headers; body: string }>

const S = 1_000, M = 60 * S, H = 60 * M, DAY = 24 * H
/** The pauses of Standard Webhooks. */
const AGAIN: readonly Millis[] = [5 * S, 5 * M, 30 * M, 2 * H, 5 * H, 10 * H, 10 * H]
const TIMEOUT_MS = 20 * S, SIDE_BY_SIDE = 4

// ── Which addresses ──────────────────────────────────────────────────────────

// Two lists: the one for the new addresses has "::/3" in it, and every old address is in there as well in its long form.
const closed = new BlockList(), closed6 = new BlockList()
for (const [net, bits] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.88.99.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4]] as const) closed.addSubnet(net, bits, "ipv4")
// Only 2000::/3 is given out to anybody. Inside it are the forms that carry an old address, and the ones for examples.
for (const [net, bits] of [["::", 3], ["4000::", 2], ["8000::", 1], ["2001::", 23], ["2001:db8::", 32], ["2002::", 16], ["3fff::", 20]] as const) closed6.addSubnet(net, bits, "ipv6")
/** Whether everybody on the internet gets to the same place with it. */
export const isPublic = (address: string): boolean => { const kind = isIP(address.split("%")[0]!); return kind === 4 ? !closed.check(address, "ipv4") : kind === 6 && !address.includes("%") && !closed6.check(address, "ipv6") }

export type ReachOptions = { /** Hosts, with or without a port, that somebody named in a file on the factory's own computer. */ allowed?: readonly string[]; find?: (host: string) => Promise<{ address: string; family: number }[]>; ca?: string }
/** The one road to an address that somebody else named: https only, no private address, no redirect. */
export const reachWith = ({ allowed = [], find = host => lookup(host, { all: true, verbatim: true }), ca }: ReachOptions = {}): Reach => async (address, { method, headers = {}, body, mostBytes, timeoutMs }) => {
  const url = URL.parse(address)
  if (!url || url.protocol !== "https:") return refuse("wrong", "The address has to begin with https://.", { at: "url" })
  if (url.username || url.password) return refuse("wrong", "No name and no password belongs in the address.", { at: "url" })
  const host = url.hostname.replace(/^\[|\]$/g, ""), named = allowed.includes(url.host) || allowed.includes(url.hostname)
  const found = isIP(host) ? [{ address: host, family: isIP(host) }] : await find(host).catch(() => refuse("outside-silent", `Nobody knows the address ${cut(host, 100)}.`))
  // One that is private is enough to refuse all of them: which of them is taken would be left to luck.
  if (!found.length || (!named && !found.every(one => isPublic(one.address)))) return refuse("refused", `${cut(host, 100)} is in a private network. Somebody has to allow it on the factory's own computer.`)
  const one = found[0]!
  return new Promise((done, fail) => {
    const silent = (says: string): void => fail(new Refused("outside-silent", says)), chunks: Buffer[] = []
    let bytes = 0
    const going = request(url, {
      method, headers: { "user-agent": "daychain", ...headers, ...(body === undefined ? {} : { "content-length": String(Buffer.byteLength(body)) }) }, agent: false, ...(ca ? { ca } : {}),
      lookup: ((_host: string, o: { all?: boolean }, then: (error: null, address: unknown, family?: number) => void) => (o.all ? then(null, [one]) : then(null, one.address, one.family))) as never,
    }, answer => {
      answer.on("data", (part: Buffer) => { bytes += part.length; if (bytes > mostBytes) { going.destroy(); silent(`${cut(host, 100)} answered with more than ${mostBytes} bytes.`) } else chunks.push(part) })
      answer.on("end", () => { clearTimeout(timer); const got = new Headers(); for (const [name, value] of Object.entries(answer.headers)) for (const each of [value ?? []].flat()) try { got.append(name, each) } catch { /* one that cannot be sent on */ } done({ status: answer.statusCode ?? 0, headers: got, body: Buffer.concat(chunks).toString("utf8") }) })
      answer.on("error", () => silent(`${cut(host, 100)} broke off.`))
    })
    // For all of it: one that sends a byte now and then would otherwise hold a place for ever.
    const timer = setTimeout(() => { going.destroy(); silent(`${cut(host, 100)} did not answer within ${Math.round(timeoutMs / S)} seconds.`) }, timeoutMs)
    going.on("error", error => { clearTimeout(timer); silent(`${cut(host, 100)} could not be reached: ${cut(line(String((error as { code?: string }).code ?? error.message)), 100)}.`) })
    going.end(body)
  })
}
export const reach: Reach = reachWith()

// ── Signing ──────────────────────────────────────────────────────────────────

/** `secret` as it is shown to a person: "whsec_" and the key in base64. */
export function signed(secrets: readonly string[], id: string, at: Millis, body: string): Record<string, string> {
  const seconds = Math.floor(at / S)
  const sign = (secret: string): string => `v1,${new Bun.CryptoHasher("sha256", Buffer.from(secret.replace(/^whsec_/, ""), "base64")).update(`${id}.${seconds}.${body}`).digest("base64")}`
  return { "content-type": "application/json", "webhook-id": id, "webhook-timestamp": String(seconds), "webhook-signature": secrets.map(sign).join(" ") }
}
const newSecret = (): string => `whsec_${Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64")}`

// ── The webhooks ─────────────────────────────────────────────────────────────

export type Webhooks = {
  list(): Hook[]
  get(id: Id): Hook
  create(o: { url: string; types: string[]; projects?: string[]; full: boolean; by: Hook["by"] }): { webhook: Hook; secret: string }
  change(id: Id, o: { url?: string; types?: string[]; on?: boolean }): Hook
  renew(id: Id): { webhook: Hook; secret: string }
  remove(id: Id): Hook
  deliveries(id: Id): Delivery[]
  test(id: Id): Promise<Delivery>
  again(id: Id, delivery: Id): Promise<Delivery>
  /** What is wrong with an address and with the kinds of events, before anything is made of it. */
  fault(o: { url?: string; types?: readonly string[] }): void
  hear(seen: Seen): void
  sweep(): void
  close(): Promise<void>
}

/** "goal.", "goal.*" and "goal.done" are all understood. */
export const isOf = (types: readonly string[], type: string): boolean => types.length === 0 || types.some(want => (/[.*]$/.test(want) ? type.startsWith(want.replace(/\*$/, "")) : type === want || type.startsWith(`${want}.`)))

export function createWebhooks(o: { store: ApiStore; now(): Millis; secrets: ApiOptions["secrets"]; reach: Reach; log(line: string): void }): Webhooks {
  const { store, now, secrets } = o, going = new Map<Id, Promise<void>>()
  let timer: ReturnType<typeof setTimeout> | undefined, over = false
  const name = (id: Id, old = false): string => `webhook/${id}${old ? "/before" : ""}`
  const row = (id: Id): Row => store.one("SELECT * FROM hook WHERE id = ?", id) ?? refuse("not-found", "There is no such webhook.")
  const shown = (r: Row): Hook => ({
    id: r.id, url: r.url, types: JSON.parse(r.types), projects: r.projects ? JSON.parse(r.projects) : null, state: r.state, by: JSON.parse(r.by_whom), made: r.made, last: r.last,
  })
  const sent = (r: Row): Delivery => ({ id: r.id, type: r.type, at: r.at, tries: r.tries, status: r.status, state: r.state, says: r.says })
  const delivery = (hook: Id, id: Id): Row => store.one("SELECT * FROM delivery WHERE hook = ? AND id = ?", hook, id) ?? refuse("not-found", "There is no such message.")
  const types = (wanted: readonly string[]): void => { for (const [i, type] of wanted.entries()) if (!EVENT_TYPES.some(known => isOf([type], known))) refuse("wrong", `There is no event "${cut(line(type), 60)}". There are: ${EVENT_TYPES.join(", ")}.`, { at: `types[${i}]` }) }
  const fault = (address: string): void => {
    const url = URL.parse(address)
    if (!url || url.protocol !== "https:") refuse("wrong", "The address has to begin with https://.", { at: "url" })
    if (url!.username || url!.password) refuse("wrong", "No name and no password belongs in the address: it would stand in lists.", { at: "url" })
  }
  /** What is sent: the change and its number. Texts of agents and people only where an owner wanted that. */
  const bodyOf = (event: OneEvent, whole: boolean): string => JSON.stringify({ type: event.type, timestamp: new Date(event.at).toISOString(), data: { mark: event.mark, project: event.project, id: event.id, ...(whole ? { says: event.says, thing: event.data ?? null } : {}) } })
  const write = (hook: Id, type: string, body: string, at: Millis): Id => {
    const id = `msg_${letters(24).toLowerCase()}`
    store.run("INSERT INTO delivery(id, hook, type, at, body, tries, state, says, next) VALUES(?,?,?,?,?,0,'waits','It has not gone out yet.',?)", id, hook, type, now(), body, at)
    return id
  }

  /** `once`: somebody waits for this one try and looks at the answer. */
  async function send(id: Id, once = false): Promise<void> {
    const found = store.one("SELECT d.*, h.url, h.older_until, h.state hook_state FROM delivery d JOIN hook h ON h.id = d.hook WHERE d.id = ?", id)
    if (!found) return
    const secret = secrets.get(name(found.hook)), older = (found.older_until ?? 0) > now() ? secrets.get(name(found.hook, true)) : null, tries = found.tries + 1
    let status: number | null = null, says: string
    if (!secret) says = "The key of this webhook is not there. Give it a new one with webhooks.renew."
    else try {
      const answer = await o.reach(found.url, { method: "POST", headers: signed([secret, ...(older ? [older] : [])], found.id, now(), found.body), body: found.body, mostBytes: 64_000, timeoutMs: TIMEOUT_MS })
      status = answer.status
      says = status >= 200 && status < 300 ? "It was taken." : status >= 300 && status < 400 ? "It answered with another address. Put the right one in: nothing is sent on." : cut(line(answer.body) || "It gave no reason.", 300)
    } catch (error) { says = error instanceof Refused ? error.message : "It could not be sent."; if (!(error instanceof Refused)) o.log(`Webhook ${found.hook}: ${String(error)}`) }
    const good = status !== null && status >= 200 && status < 300, gone = status === 410, pause = AGAIN[tries - 1], again = !good && !gone && pause !== undefined && (!once || found.state === "waits")
    store.write(() => {
      // A little early or late, so that many do not all come back at the same moment.
      store.run("UPDATE delivery SET tries = ?, status = ?, state = ?, says = ?, next = ? WHERE id = ?", tries, status, good ? "done" : again ? "waits" : once ? "failed" : "given-up", says, again ? now() + Math.round(pause * (0.9 + Math.random() * 0.2)) : null, id)
      // Failing: it is still tried, and whoever looks at the list sees that something has to be done.
      store.run("UPDATE hook SET last = ?, state = CASE WHEN state = 'off' THEN 'off' WHEN ? THEN 'on' WHEN ? THEN 'failing' ELSE state END WHERE id = ?", `${good ? "Taken" : "Not taken"} ${when(now(), now())}${status === null ? "" : `, answer ${status}`}. ${says}`, Number(good), Number(tries >= 3), found.hook)
      // 410: whoever is there wants nothing more, ever.
      if (gone) { store.run("UPDATE hook SET state = 'off' WHERE id = ?", found.hook); store.run("UPDATE delivery SET state = 'given-up', next = NULL WHERE hook = ? AND state = 'waits'", found.hook) }
    })
  }
  const one = (id: Id, once = false): Promise<void> => { const before = going.get(id); if (before) return before; const work = send(id, once).catch(error => o.log(`Webhook: ${String(error)}`)).finally(() => { going.delete(id); plan() }); going.set(id, work); return work }
  /** Goes on with what is due, and comes back when the next one is. */
  function plan(): void {
    clearTimeout(timer)
    if (over) return
    const due = store.all("SELECT d.id, d.hook, d.next FROM delivery d JOIN hook h ON h.id = d.hook WHERE d.next IS NOT NULL AND h.state <> 'off' ORDER BY d.next LIMIT 200").filter(item => !going.has(item.id))
    for (const item of due) { if (going.size >= SIDE_BY_SIDE || item.next > now()) break; void one(item.id) }
    const next = due.find(item => !going.has(item.id))
    if (next && going.size < SIDE_BY_SIDE) timer = setTimeout(plan, Math.min(Math.max(next.next - now(), 20), H))
  }
  plan()

  return {
    list: () => store.all("SELECT * FROM hook ORDER BY made, id").map(shown),
    get: id => shown(row(id)),
    fault({ url, types: wanted }) { if (url !== undefined) fault(url); if (wanted) types(wanted) },
    create({ url, types: wanted, projects, full, by }) {
      fault(url)
      types(wanted)
      const id = newId("wh"), secret = newSecret()
      secrets.set(name(id), secret)
      store.run("INSERT INTO hook(id, url, types, projects, whole, state, by_whom, made) VALUES(?,?,?,?,?,'on',?,?)", id, url, JSON.stringify(wanted), projects ? JSON.stringify(projects) : null, Number(full), JSON.stringify(by), now())
      return { webhook: shown(row(id)), secret }
    },
    change(id, { url, types: wanted, on }) {
      const before = row(id)
      if (url !== undefined) fault(url)
      if (wanted) types(wanted)
      store.run("UPDATE hook SET url = COALESCE(?, url), types = COALESCE(?, types), state = COALESCE(?, state) WHERE id = ?", url ?? null, wanted ? JSON.stringify(wanted) : null, on === undefined ? null : on ? "on" : "off", id)
      if (url !== undefined && url !== before.url) store.run("UPDATE delivery SET state = 'given-up', next = NULL, says = 'The address was changed before it went out.' WHERE hook = ? AND state = 'waits'", id)
      plan()
      return shown(row(id))
    },
    renew(id) {
      row(id)
      const before = secrets.get(name(id)), secret = newSecret()
      if (before) secrets.set(name(id, true), before)
      secrets.set(name(id), secret)
      store.run("UPDATE hook SET older_until = ? WHERE id = ?", now() + DAY, id)
      return { webhook: shown(row(id)), secret }
    },
    remove(id) {
      const before = shown(row(id))
      store.run("DELETE FROM hook WHERE id = ?", id)
      for (const old of [false, true]) secrets.remove(name(id, old))
      return { ...before, state: "off" }
    },
    deliveries: id => { row(id); return store.all("SELECT * FROM delivery WHERE hook = ? ORDER BY at DESC, rowid DESC", id).map(sent) },
    async test(id) {
      row(id)
      const made = write(id, "log", JSON.stringify({ type: "log", timestamp: new Date(now()).toISOString(), data: { mark: null, project: null, id: null, test: true, says: "This is a test from Daychain. Nothing happened." } }), now())
      store.run("UPDATE delivery SET next = NULL, state = 'failed' WHERE id = ?", made)
      await one(made, true)
      return sent(delivery(id, made))
    },
    async again(id, wanted) {
      delivery(id, wanted)
      await one(wanted, true)
      return sent(delivery(id, wanted))
    },
    // A webhook belongs to an owner, and an owner may see every event but those of closed rooms.
    hear({ event, only }) {
      if (only?.closed) return
      let any = false
      for (const hook of store.all("SELECT * FROM hook WHERE state <> 'off'")) {
        if (!isOf(JSON.parse(hook.types), event.type) || (hook.projects && (event.project === null || !(JSON.parse(hook.projects) as string[]).includes(event.project)))) continue
        write(hook.id, event.type, bodyOf(event, hook.whole === 1), now())
        any = true
      }
      if (any) plan()
    },
    sweep() { store.run("DELETE FROM delivery WHERE next IS NULL AND at < ?", now() - 14 * DAY) },
    async close() { over = true; clearTimeout(timer); await Promise.race([Promise.all(going.values()), new Promise(done => setTimeout(done, 2 * S))]) },
  }
}

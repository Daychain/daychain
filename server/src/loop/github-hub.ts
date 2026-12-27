// GitHub behind the seam of github-tracker.ts. It opens no connection of its own: engine/src/publish/github.ts is the only code that talks to
// GitHub, and holds the key, the time limit, the size limit and the reading of limits. This file knows which address means what, reads the
// answers field by field, and keeps to the rules that GitHub gives (the pages are named in github-README.md).

import { createHmac, timingSafeEqual } from "node:crypto"
import { type Answer, type Ask, createGitHub } from "../../../engine/src/publish/github"
import type { Millis } from "../protocol"
import { LAG_MS, DAY, NEWEST_PARTS, PAGE_SIZES, PAGES_MOST } from "./numbers"
import { type Gone, type Opening, type Place, type Remark, trouble, troubleIn, type Tracker, type TrackerIssue, type TrackerKind } from "./github-tracker"

type Json = Record<string, unknown>
/** Where GitHub is. For a server of GitHub in a company, and for tests. */
export type Where = { api?: string; timeoutMs?: number }

const object = (value: unknown): Json => {
  if (value && typeof value === "object" && !Array.isArray(value)) return value as Json
  throw trouble("invalid", "GitHub sent an answer that does not have the expected form.")
}
const list = (value: unknown): Json[] => {
  if (Array.isArray(value)) return value.map(object)
  throw trouble("invalid", "GitHub sent an answer that does not have the expected form.")
}
const text = (value: unknown): string => (typeof value === "string" ? value : "")
const need = (value: unknown): string => text(value) || (() => { throw trouble("invalid", "GitHub sent an answer in which a required part is missing.") })()
const whole = (value: unknown): number => {
  if (typeof value === "number" && Number.isSafeInteger(value) && value > 0) return value
  throw trouble("invalid", "GitHub sent an answer in which a number is missing.")
}
const time = (value: unknown): Millis => Date.parse(need(value)) || (() => { throw trouble("invalid", "GitHub sent an answer with a time that cannot be read.") })()
const link = (value: unknown): string => (/^https?:\/\/[^\s"'<>\\]+$/.test(text(value)) ? text(value) : "")
const iso = (at: Millis): string => new Date(at).toISOString().replace(/\.\d+Z$/, "Z")

/** "garden/shop", also from an address that somebody copied from the browser. */
function repositoryIn(said: string): string | null {
  const found = /^(?:https?:\/\/github\.com\/)?([A-Za-z0-9][A-Za-z0-9-]*)\/([A-Za-z0-9._-]+?)(?:\.git)?(?:\/(?:issues)?)?$/.exec(said.trim())
  return found && !/^\.{1,2}$/.test(found[2]!) ? `${found[1]}/${found[2]}` : null
}

/**
 * Where the reading of the list stands. `first`: the open ones are being read for the first time. `newest`: the part that comes next with the newest
 * first; it is gone when that is over. `size`: how much one part holds, when that is less than usual; `page` counts in it.
 */
type Cursor = { first: boolean; since: string; page: number; etag: string; newest?: number; size?: number }
const readCursor = (cursor: string): Cursor => (cursor ? (JSON.parse(cursor) as Cursor) : { first: true, since: "", page: 1, etag: "", newest: 1 })
const tooLarge = (error: unknown): boolean => troubleIn(error)?.problem === "invalid" && /too large/.test((error as Error).message)

const MEANS: Record<string, string> = {
  repo: "read and change the code, settings and issues of every repository you can reach", public_repo: "change the code of every public repository you can write to", workflow: "change the programs that GitHub runs for you",
  "admin:org": "manage your organizations", "write:org": "change your organizations", delete_repo: "delete repositories", gist: "write gists", user: "change your profile", "admin:repo_hook": "manage messages to other addresses", "write:packages": "publish packages",
}

const API = "https://api.github.com"
/** Where the vault's rule lets the key go, and where in the request it stands. */
export const GITHUB_KEY = { hosts: ["api.github.com"], put: { header: "authorization", before: "Bearer " } }
/** Refusals of the vault that somebody ends with another key. Nothing went out in any of them. */
const KEYLESS = new Set(["missing", "no_rule", "wrong_role", "wrong_host", "sign_in_again", "ended", "no_person"])

/** GitHub as one of the trackers. */
export const gitHub = (where: Where = {}): TrackerKind => ({
  name: "GitHub",
  open: o => createHub({ ...where, ...o }),
  placeIn: repositoryIn,
  changeUrl: ({ url }, revision) => (url && /^[0-9a-f]{40}([0-9a-f]{24})?$/.test(revision) ? `${url}/commit/${revision}` : null),
  nudge,
})

function createHub(o: Opening & Where): Tracker {
  const api = o.api ?? API, [owner, name] = o.place.split("/") as [string, string]
  /** What the vault said when it let the last request not out. The engine only sees that no answer came. */
  let kept: { why: string; says: string } | null = null
  const send = o.send && (async (request: Request): Promise<Response> => {
    try { return await o.send!(request) } catch (error) {
      const { why, says } = error as { why?: unknown; says?: unknown }
      if (typeof why === "string" && typeof says === "string") kept = { why, says }
      throw error
    }
  })
  const forge = createGitHub({ owner, name, api, git: "https://github.com", token: o.key, now: o.now, ...(o.timeoutMs ? { timeoutMs: o.timeoutMs } : {}), ...(send ? { send } : {}) })
  let at = `/repos/${owner}/${name}`
  /** The number of the repository, once it is known. It tells a renamed repository from an issue that went to another one. */
  let id = ""

  const ask: Ask = async (method, path, what, more = {}) => {
    o.left?.(more.body ? Buffer.byteLength(JSON.stringify(more.body)) : 0)
    kept = null
    try { return await forge.ask(method, path, what, more) } catch (error) {
      const said = kept as { why: string; says: string } | null
      if (said) throw trouble(KEYLESS.has(said.why) ? "auth" : "unreachable", said.says)
      throw error
    }
  }

  async function place(): Promise<Place> {
    let answer: Answer
    try { answer = await ask("GET", at, "read the repository") } catch (error) {
      // GitHub answers a name that changed with the address of the number. Following it is GitHub's own advice, and the engine only gives
      // an address on the same host. Whether it is still the repository that was connected is for the one who asked to compare.
      const to = troubleIn(error)?.status === 301 ? troubleIn(error)!.to : null
      if (!to) throw error
      answer = await ask("GET", to, "read the repository")
    }
    const r = object(answer.data), full = need(r.full_name)
    if (!/^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/.test(full)) throw trouble("invalid", "GitHub sent a name of a repository that cannot be right.")
    id = String(whole(r.id))
    at = `/repos/${full}`
    return {
      id, name: full, owner: full.split("/")[0]!, url: link(r.html_url), public: r.private !== true, archived: r.archived === true, issues: r.has_issues !== false,
      tooMuch: answer.scopes === null ? [] : answer.scopes.split(",").map(scope => scope.trim()).filter(Boolean).map(scope => MEANS[scope] ?? `whatever GitHub calls "${scope.slice(0, 40)}"`),
    }
  }

  /** Labels are read for one thing only: whether it is a fault or a wish. "P0" or "urgent" say nothing here, because the order is made in the factory. */
  const kindOf = (i: Json): TrackerIssue["kind"] => {
    const names = [...(Array.isArray(i.labels) ? i.labels : []), i.type].map(one => (typeof one === "string" ? one : one && typeof one === "object" ? text((one as Json).name) : "").toLowerCase())
    return names.includes("bug") ? "fault" : names.some(name => ["enhancement", "feature"].includes(name)) ? "wish" : null
  }
  const toIssue = (value: unknown): TrackerIssue & { pull: boolean } => {
    const i = object(value), user = i.user ? object(i.user) : {}
    return {
      number: whole(i.number), title: text(i.title), text: text(i.body), url: link(i.html_url), open: need(i.state) === "open", reason: i.state === "open" ? null : ["not_planned", "duplicate"].includes(text(i.state_reason)) ? "dropped" : i.state_reason === "completed" ? "done" : null, locked: i.locked === true, created: time(i.created_at), changed: time(i.updated_at), kind: kindOf(i),
      by: { name: text(user.login) || "ghost", program: user.type === "Bot" },
      // To GitHub every pull request is an issue as well.
      pull: Object.hasOwn(i, "pull_request") && i.pull_request !== null,
    }
  }

  const self = async () => { const { login, kind } = await forge.whoami(); return { name: login, person: kind === "person" } }
  const toRemark = (value: unknown): Remark => { const c = object(value); return { id: String(whole(c.id)), text: text(c.body), url: link(c.html_url) } }

  /** Runs over the pages until one has what is looked for. `endless`: what it means when there are too many pages. Strangers write what stands there, so a page can be too large for one answer. */
  async function look(path: string, what: string, each: (item: Json) => "found" | "over" | "on", endless: () => Json | null = () => { throw trouble("invalid", `Could not ${what}: there are more than ${PAGES_MOST} pages.`) }, size = 0): Promise<Json | null> {
    let next: string | null = `${path}${path.includes("?") ? "&" : "?"}per_page=${PAGE_SIZES[size]}`
    for (let page = 0; next; page++) {
      if (page === PAGES_MOST * PAGE_SIZES[0] / PAGE_SIZES[size]!) return endless()
      let answer: Answer
      // From the beginning, because the pages are counted in another way then.
      try { answer = await ask("GET", next, what) } catch (error) { if (tooLarge(error) && size < PAGE_SIZES.length - 1) return look(path, what, each, endless, size + 1); throw error }
      for (const item of list(answer.data)) { const is = each(item); if (is === "found") return item; if (is === "over") return null }
      next = answer.next
    }
    return null
  }

  async function issue(number: number, again = true): Promise<TrackerIssue | Gone> {
    try { return toIssue((await ask("GET", `${at}/issues/${whole(number)}`, "read the issue")).data) } catch (error) {
      const found = troubleIn(error)
      if (found?.status === 410) return { gone: "deleted" }
      if (found?.status === 404) return { gone: "hidden" }
      if (found?.status !== 301) throw error
      // The whole repository may have another name, or only this issue may have gone elsewhere. The number in the address tells which.
      if (again && new RegExp(`/repositories/${id}/`).test(found.to ?? "")) { await place(); return issue(number, false) }
      return { gone: "moved" }
    }
  }

  return {
    kind: "github",
    host: new URL(api).host,
    place, self, issue,
    mayRead: async () => void (await ask("GET", `${at}/issues?per_page=1&state=all`, "read the issues")),

    begin: since => JSON.stringify({ first: true, since: since === null ? "" : iso(since), page: 1, etag: "", newest: 1 } satisfies Cursor),

    async changed(said) {
      const from = readCursor(said), size = from.size ?? PAGE_SIZES[0], page = from.newest ?? from.page
      const path = `${at}/issues?state=${from.first ? "open" : "all"}&sort=updated&direction=${from.newest ? "desc" : "asc"}&per_page=${size}${from.since ? `&since=${encodeURIComponent(from.since)}` : ""}${page > 1 ? `&page=${page}` : ""}`
      let answer: Answer
      try { answer = await ask("GET", path, "read what changed in the issues", from.etag ? { etag: from.etag } : {}) } catch (error) {
        if (!tooLarge(error)) throw error
        const smaller = PAGE_SIZES.find(one => one < size), { size: _, ...rest } = from, to = (page_: number, size_: number): string => JSON.stringify({ ...rest, etag: "", ...(from.newest ? { newest: page_ } : { page: page_ }), ...(size_ === PAGE_SIZES[0] ? {} : { size: size_ }) })
        if (smaller) return { issues: [], cursor: to((page - 1) * (size / smaller) + 1, smaller), more: true }
        // One alone does not fit into an answer. It is passed over, or it would keep out everything behind it.
        return { issues: [], cursor: to(page + 1, size), more: true, over: `One issue in ${o.place} is too large to be read, so it was passed over.` }
      }
      if (answer.unchanged) return { issues: [], cursor: said, more: false }
      const all = list(answer.data).map(toIssue), last = all.reduce((most, one) => Math.max(most, one.changed), 0)
      const found = all.filter(({ pull }) => !pull).map(({ pull: _, ...rest }) => rest)
      const give = ({ size: _, ...cursor }: Cursor, more: boolean, size_: number = size) => ({ issues: found, cursor: JSON.stringify(size_ === PAGE_SIZES[0] ? cursor : { ...cursor, size: size_ }), more })
      if (from.newest) {
        // This only decides who comes first when there is not room for all. What moved from one page to another meanwhile comes in the reading behind it.
        if (all.length === size && from.newest < NEWEST_PARTS * (PAGE_SIZES[0] / size)) return give({ ...from, newest: from.newest + 1 }, true)
        const { newest: _, ...rest } = from
        return give({ ...rest, page: 1 }, true, PAGE_SIZES[0])
      }
      if (all.length === size) {
        // An issue that changes while the list is read goes to its end, and all behind it move up by one. So the next part begins at the last
        // change that was seen and not at a page number. Only when all of a part changed in the same second is there nothing else to count by.
        // A part that was made smaller grows again where the counting begins anew.
        return iso(last) === from.since ? give({ ...from, page: from.page + 1, etag: "" }, true) : give({ ...from, since: iso(last), page: 1, etag: "" }, true, PAGE_SIZES[Math.max(0, PAGE_SIZES.indexOf(size as 100) - 1)])
      }
      // It is read again from a little before the last change. GitHub's own times count and not our clock, except in a repository that has no open issue at all.
      const since = last ? iso(Math.max(last - LAG_MS, from.since ? Date.parse(from.since) : 0)) : from.since || iso(o.now() - DAY)
      const same = !from.first && from.page === 1 && since === from.since && size === PAGE_SIZES[0]
      return give({ first: false, since, page: 1, etag: same ? answer.etag : "" }, from.first, PAGE_SIZES[0])
    },

    async turn(of) {
      let last: Json | null = null
      await look(`${at}/issues/${whole(of.number)}/events`, "read who closed the issue", event => {
        if (["closed", "reopened"].includes(text(event.event)) && (!last || time(event.created_at) >= time(last.created_at))) last = event
        return "on"
      }, () => (last = null))
      if (!last) return null
      const { event, actor, created_at } = last as Json, who = actor ? object(actor) : {}
      return { open: event === "reopened", at: time(created_at), by: text(who.login), program: who.type === "Bot" }
    },

    async remark(id) {
      try { return toRemark((await ask("GET", `${at}/issues/comments/${encodeURIComponent(id)}`, "read our comment")).data) } catch (error) {
        if ([404, 410].includes(troubleIn(error)?.status ?? 0)) return null
        throw error
      }
    },
    async findRemark(number, mark, since) {
      const { name: me } = await self(), found = await look(`${at}/issues/${whole(number)}/comments?since=${encodeURIComponent(iso(since - DAY))}`, "look for our comment", c => (c.user && text(object(c.user).login) === me && text(c.body).includes(mark) ? "found" : "on"))
      return found && toRemark(found)
    },
    addRemark: async (number, body) => toRemark((await ask("POST", `${at}/issues/${whole(number)}/comments`, "write the comment", { body: { body } })).data),
    changeRemark: async (id, body) => toRemark((await ask("PATCH", `${at}/issues/comments/${encodeURIComponent(id)}`, "change our comment", { body: { body } })).data),

    async findIssue(mark, since) {
      const { name: me } = await self()
      // The newest first, and no further back than a day before it was sent: clocks differ, and nobody has to read years for it.
      const found = await look(`${at}/issues?state=all&sort=created&direction=desc`, "look for our issue", i => (time(i.created_at) < since - DAY ? "over" : text(i.body).includes(mark) && i.user && text(object(i.user).login) === me ? "found" : "on"))
      return found && toIssue(found)
    },
    addIssue: async (title, body) => toIssue((await ask("POST", `${at}/issues`, "write the issue", { body: { title, body } })).data),
    setOpen: async (number, open) => toIssue((await ask("PATCH", `${at}/issues/${whole(number)}`, open ? "open the issue again" : "close the issue", { body: open ? { state: "open", state_reason: "reopened" } : { state: "closed", state_reason: "completed" } })).data),
  }
}

// ── Messages from GitHub ─────────────────────────────────────────────────────

/** GitHub sends at most 25 MB, but nothing about an issue is nearly as long. */
export const MESSAGE_MOST = 1024 * 1024

/** Signed over the bytes as they came. Every key is tried in full, so that the time says nothing about which one was nearly right. */
export function signed(body: Uint8Array, signature: string | null, secrets: string[]): boolean {
  const given = Buffer.from(signature ?? "")
  let good = false
  for (const secret of secrets) {
    const right = Buffer.from(`sha256=${createHmac("sha256", secret).update(body).digest("hex")}`)
    if (secret && given.length === right.length && timingSafeEqual(given, right)) good = true
  }
  return good
}

const nudge: TrackerKind["nudge"] = ({ headers, body, secrets, place }) => {
  if (body.byteLength > MESSAGE_MOST) return { is: "refused", why: "The message is too long." }
  if (!signed(body, headers.get("x-hub-signature-256"), secrets)) return { is: "refused", why: "The message is not signed with the key of this connection." }
  const delivery = headers.get("x-github-delivery") ?? "", event = headers.get("x-github-event") ?? ""
  if (!/^[\w-]{1,100}$/.test(delivery)) return { is: "refused", why: "The message has no number." }
  let said: Json
  try { said = object(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(body))) } catch { return { is: "refused", why: "The message cannot be read. GitHub has to send it as application/json." } }
  const repository = said.repository && typeof said.repository === "object" ? String((said.repository as Json).id ?? "") : ""
  if (event === "ping") return { is: "ignored", delivery, why: "GitHub only tried the address." }
  if (repository !== place) return { is: "ignored", delivery, why: "It is about another repository." }
  if (event === "repository" || event === "public") return { is: "look", delivery, place: true, issue: null }
  const number = event === "issues" || event === "issue_comment" ? (said.issue as Json | undefined)?.number : null
  if (typeof number === "number" && Number.isSafeInteger(number) && number > 0) return { is: "look", delivery, place: false, issue: number }
  return { is: "ignored", delivery, why: "Nothing here follows from it." }
}

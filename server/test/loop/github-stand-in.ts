// A stand-in of the part of GitHub's API that has to do with issues, on 127.0.0.1. Nothing here reaches the internet. It keeps to what GitHub's
// documentation says and not to what our code hopes for: times to the second, links to pages by number, 304 only for a list that did not change,
// limits that are counted, and answers that get lost after the work was done.

import { createHmac } from "node:crypto"

type Json = Record<string, any>
export type Key = { login: string; type?: "User" | "Bot"; /** Fine-grained: what it may do with issues. */ issues: "none" | "read" | "write"; /** Only a classic token has these. */ scopes?: string; ended?: boolean; /** The role of its person in the repository. */ role?: "read" | "triage" | "write" | "admin" }
export type Issue = {
  number: number; title: string; body: string | null; open: boolean; reason: string | null; author: string; type: "User" | "Bot"; association: string; locked: boolean; pull: boolean; labels: string[]; created: number; updated: number
  events: { event: string; actor: string; type: "User" | "Bot"; at: number }[]
  comments: Comment[]
  /** Where it went. */ away: null | "deleted" | "hidden" | { repository: number; number: number }
}
export type Comment = { id: number; author: string; type: "User" | "Bot"; body: string; created: number; updated: number }
export type Repository = { id: number; owner: string; name: string; private: boolean; archived: boolean; issuesOn: boolean; issues: Issue[]; gone?: boolean }
/**
 * lost: the work is done and the answer never comes. broken: the work is done and the answer is an error of the server. never: nothing is done and nothing
 * comes. late: nothing comes, and the work is done only when `land()` is called. forever: it says, once and by mistake, to wait for a thousand years.
 */
export type Fault = "lost" | "broken" | "never" | "late" | "half" | "page" | "empty-form" | "slow" | "forever"

export const KEY = "github_pat_test_0123456789"
const PORTS = { from: 4650, to: 4699 }

export function standIn(o: { clock: () => number; slowMs?: number }) {
  const state = {
    repositories: [{ id: 7001, owner: "garden", name: "shop", private: true, archived: false, issuesOn: true, issues: [] }] as Repository[],
    /** Names that lead to a number, as GitHub keeps them after a repository got another one. */
    before: new Map<string, number>(),
    keys: new Map<string, Key>([[KEY, { login: "owner", issues: "write", role: "admin" }]]),
    /** What goes wrong, in this order: the first one that fits is used once. */
    faults: [] as { method: string; path?: RegExp; is: Fault }[],
    /** In one hour for each key, and changes in one minute for all. */
    limits: { hour: 5_000, changesInMinute: 80 },
    used: new Map<string, { since: number; count: number }>(),
    changes: [] as number[],
    /** Requests that came although the key had been told to wait. GitHub shuts such programs out. */
    ignoredWait: 0,
    waitUntil: 0,
    log: [] as { method: string; path: string; status: number; at: number }[],
    waiting: [] as (() => void)[],
    nextId: 90_001,
  }
  const second = (at: number) => Math.floor(at / 1_000) * 1_000
  const stamp = (at: number) => new Date(at).toISOString().replace(/\.\d+Z$/, "Z")
  const json = (data: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", ...headers } })
  const no = (status: number, message: string, headers: Record<string, string> = {}) => json({ message, documentation_url: "https://docs.github.com/rest" }, status, headers)
  const user = (login: string, type: string) => ({ login, id: login.length, type })

  let server: ReturnType<typeof Bun.serve> | null = null
  const base = () => `http://127.0.0.1:${server!.port}`
  const full = (r: Repository) => `${r.owner}/${r.name}`
  const issueView = (r: Repository, i: Issue) => ({
    id: i.number * 1000, number: i.number, title: i.title, body: i.body, state: i.open ? "open" : "closed", state_reason: i.reason, locked: i.locked, user: user(i.author, i.type), author_association: i.association,
    html_url: `https://github.example/${full(r)}/issues/${i.number}`, url: `${base()}/repos/${full(r)}/issues/${i.number}`, comments: i.comments.length, created_at: stamp(i.created), updated_at: stamp(i.updated),
    ...(i.pull ? { pull_request: { url: "x" } } : {}), labels: i.labels.map(name => ({ name })), assignees: [],
  })
  const commentView = (r: Repository, i: Issue, c: Comment) => ({ id: c.id, body: c.body, user: user(c.author, c.type), author_association: "OWNER", html_url: `https://github.example/${full(r)}/issues/${i.number}#issuecomment-${c.id}`, created_at: stamp(c.created), updated_at: stamp(c.updated) })

  function answer(request: Request, url: URL, body: Json, key: Key): Response {
    const { method } = request, q = url.searchParams
    if (url.pathname === "/user") return json(user(key.login, key.type ?? "User"))
    const found = /^\/(?:repos\/([^/]+)\/([^/]+)|repositories\/(\d+))(\/.*)?$/.exec(url.pathname)
    if (!found) return no(404, "Not Found")
    const rest = found[4] ?? "", name = `${found[1]}/${found[2]}`.toLowerCase()
    const r = state.repositories.find(one => (found[3] ? one.id === Number(found[3]) : full(one).toLowerCase() === name))
    if (!r && !found[3] && state.before.has(name)) return new Response(JSON.stringify({ message: "Moved Permanently" }), { status: 301, headers: { location: `${base()}/repositories/${state.before.get(name)}${rest}${url.search}` } })
    // A key that may not see a private repository learns nothing of it.
    if (!r || r.gone || (r.private && !key.scopes && key.issues === "none" && rest !== "")) return no(rest === "" || !r || r.gone ? 404 : 403, r && !r.gone && rest !== "" ? "Resource not accessible by personal access token" : "Not Found")
    const role = key.role ?? "admin", may = { admin: role === "admin", maintain: role === "admin", push: ["admin", "write"].includes(role), triage: role !== "read", pull: true }
    const page = (items: unknown[]) => {
      const size = Math.min(100, Number(q.get("per_page") ?? 30)), n = Number(q.get("page") ?? 1), next = new URL(`${base()}/repositories/${r.id}${rest}${url.search}`)
      next.searchParams.set("page", String(n + 1))
      const part = items.slice((n - 1) * size, n * size), etag = `W/"${new Bun.CryptoHasher("sha256").update(JSON.stringify(part)).digest("hex").slice(0, 32)}"`
      if (request.headers.get("if-none-match") === etag) return new Response(null, { status: 304, headers: { etag } })
      return json(part, 200, { etag, ...(n * size < items.length ? { link: `<${next.href}>; rel="next", <${next.href}>; rel="last"` } : {}) })
    }
    if (rest === "") return json({ id: r.id, name: r.name, full_name: full(r), private: r.private, archived: r.archived, has_issues: r.issuesOn, html_url: `https://github.example/${full(r)}`, default_branch: "main", permissions: may, owner: user(r.owner, "User") })
    if (!key.scopes && key.issues === "none") return no(403, "Resource not accessible by personal access token", { "x-accepted-github-permissions": "issues=read" })
    const changes = method !== "GET"
    if (changes && !key.scopes && key.issues !== "write") return no(403, "Resource not accessible by personal access token", { "x-accepted-github-permissions": "issues=write" })
    if (changes && r.archived) return no(403, "Repository was archived so is read-only.")
    if (!r.issuesOn) return no(410, "Issues are disabled for this repo")
    const now = second(o.clock()), here = r.issues.filter(i => i.away === null)

    if (rest === "/issues" && method === "GET") {
      const state = q.get("state") ?? "open", since = Date.parse(q.get("since") ?? "1970-01-01T00:00:00Z"), by = q.get("sort") === "updated" ? "updated" : "created", up = q.get("direction") === "asc" ? 1 : -1
      return page(here.filter(i => (state === "all" || i.open === (state === "open")) && i.updated >= since && (!q.get("creator") || i.author === q.get("creator"))).sort((a, b) => up * (a[by] - b[by] || a.number - b.number)).map(i => issueView(r, i)))
    }
    if (rest === "/issues" && method === "POST") {
      if (typeof body.title !== "string" || !body.title.trim() || body.title.length > 256 || (body.body ?? "").length > 65_536) return no(422, "Validation Failed")
      const issue = api.issue({ title: body.title, body: body.body ?? null, author: key.login, type: key.type ?? "User", association: "OWNER" }, r)
      return json(issueView(r, issue), 201)
    }
    let m: RegExpExecArray | null
    if ((m = /^\/issues\/comments\/(\d+)$/.exec(rest))) {
      for (const i of here) for (const c of i.comments) if (c.id === Number(m[1])) {
        if (method === "PATCH") {
          if (typeof body.body !== "string" || !body.body.trim() || body.body.length > 65_536) return no(422, "Validation Failed")
          if (i.locked && ["read", "triage"].includes(role)) return no(403, "Issue is locked")
          Object.assign(c, { body: body.body, updated: now }); i.updated = now
        }
        return json(commentView(r, i, c))
      }
      return no(404, "Not Found")
    }
    if ((m = /^\/issues\/(\d+)(\/comments|\/events)?$/.exec(rest))) {
      const i = r.issues.find(one => one.number === Number(m![1]))
      if (!i || i.away === "hidden") return no(404, "Not Found")
      if (i.away === "deleted") return no(410, "This issue was deleted")
      if (i.away) return new Response(JSON.stringify({ message: "Moved Permanently" }), { status: 301, headers: { location: `${base()}/repositories/${i.away.repository}/issues/${i.away.number}${m[2] ?? ""}` } })
      if (m[2] === "/events") return page(i.events.map((e, n) => ({ id: n + 1, event: e.event, actor: user(e.actor, e.type), created_at: stamp(e.at) })))
      if (m[2] === "/comments") {
        if (method === "GET") return page(i.comments.filter(c => c.updated >= Date.parse(q.get("since") ?? "1970-01-01T00:00:00Z")).map(c => commentView(r, i, c)))
        if (i.locked && ["read", "triage"].includes(role)) return no(403, "Unable to create comment because issue is locked.")
        if (typeof body.body !== "string" || !body.body.trim() || body.body.length > 65_536) return no(422, "Validation Failed")
        return json(commentView(r, i, api.comment(i, key.login, body.body, key.type ?? "User")), 201)
      }
      if (method === "PATCH") {
        if (!may.triage && i.author !== key.login) return no(403, "Must have admin rights to Repository.")
        if (body.state && (body.state === "open") !== i.open) api.turn(i, body.state === "open", key.login, key.type ?? "User", body.state_reason ?? null)
      }
      return json(issueView(r, i))
    }
    return no(404, "Not Found")
  }

  const api = {
    /** Somebody writes an issue. */
    issue(more: Partial<Issue> & { title: string }, r = state.repositories[0]!): Issue {
      const at = second(o.clock())
      const issue: Issue = { number: r.issues.length + 1, body: null, open: true, reason: null, author: "stranger", type: "User", association: "NONE", locked: false, pull: false, labels: [], created: at, updated: at, events: [], comments: [], away: null, ...more }
      r.issues.push(issue)
      return issue
    },
    comment(i: Issue, author: string, body: string, type: "User" | "Bot" = "User"): Comment {
      const at = second(o.clock()), c: Comment = { id: state.nextId++, author, type, body, created: at, updated: at }
      i.comments.push(c); i.updated = at
      return c
    },
    edit(i: Issue, to: Partial<Issue>) { Object.assign(i, to, { updated: second(o.clock()) }) },
    turn(i: Issue, open: boolean, actor: string, type: "User" | "Bot" = "User", reason: string | null = open ? "reopened" : "completed") {
      const at = second(o.clock())
      Object.assign(i, { open, reason, updated: at }); i.events.push({ event: open ? "reopened" : "closed", actor, type, at })
    },
    rename(r: Repository, to: { owner?: string; name?: string }) { state.before.set(full(r).toLowerCase(), r.id); Object.assign(r, to); state.before.delete(full(r).toLowerCase()) },
  }

  async function serve(request: Request): Promise<Response> {
    const url = new URL(request.url), { method } = request, now = o.clock(), raw = await request.text(), path = url.pathname + url.search
    const say = (response: Response): Response => { state.log.push({ method, path, status: response.status, at: now }); return response }
    if (!request.headers.get("user-agent")) return say(no(403, "Request forbidden by administrative rules. Please make sure your request has a User-Agent header"))
    if (!["2022-11-28", "2026-03-10", null].includes(request.headers.get("x-github-api-version"))) return say(no(400, "The version is not supported"))
    const token = request.headers.get("authorization")?.replace(/^Bearer /, "") ?? "", key = state.keys.get(token)
    if (!key || key.ended) return say(no(401, "Bad credentials"))
    const more: Record<string, string> = key.scopes === undefined ? {} : { "x-oauth-scopes": key.scopes }
    if (now < state.waitUntil) { state.ignoredWait++; return say(no(429, "You have exceeded a secondary rate limit.", more)) }

    let used = state.used.get(token)
    if (!used || now - used.since >= 3_600_000) state.used.set(token, (used = { since: now, count: 0 }))
    const reset = String(Math.ceil((used.since + 3_600_000) / 1000))
    if (used.count >= state.limits.hour) { state.waitUntil = used.since + 3_600_000; return say(no(403, "API rate limit exceeded for user ID 1.", { ...more, "x-ratelimit-remaining": "0", "x-ratelimit-reset": reset })) }
    if (method !== "GET") {
      state.changes = state.changes.filter(at => now - at < 60_000)
      if (state.changes.length >= state.limits.changesInMinute) { state.waitUntil = now + 120_000; return say(no(403, "You have exceeded a secondary rate limit. Please wait a few minutes before you try again.", { ...more, "retry-after": "120" })) }
      state.changes.push(now)
    }
    const body = raw ? (JSON.parse(raw) as Json) : {}
    const at = state.faults.findIndex(fault => fault.method === method && (!fault.path || fault.path.test(path))), fault = at < 0 ? null : state.faults.splice(at, 1)[0]!.is
    const work = () => answer(request, url, body, key)
    if (fault === "never" || fault === "late") { if (fault === "late") state.waiting.push(() => void work()); say(new Response(null, { status: 499 })); await Bun.sleep(o.slowMs ?? 400); return new Response(null, { status: 504 }) }
    if (fault === "forever") return say(no(429, "You have exceeded a secondary rate limit.", { ...more, "retry-after": String(1_000 * 365 * 86_400) }))
    if (fault === "slow") await Bun.sleep((o.slowMs ?? 400) / 8)
    const right = say(work())
    if (right.status !== 304) used.count++
    if (fault === "lost") { await Bun.sleep(o.slowMs ?? 400); return right }
    if (fault === "broken") return new Response("<html>Unicorn!</html>", { status: 502, headers: { "content-type": "text/html" } })
    if (fault === "half") return new Response((await right.text()).slice(0, 20), { status: right.status })
    if (fault === "page") return new Response("<html>Sign in to the hotel's network</html>", { status: 200 })
    if (fault === "empty-form") return json({}, right.status)
    for (const [name, value] of Object.entries({ ...more, "x-ratelimit-remaining": String(state.limits.hour - used.count), "x-ratelimit-reset": reset })) right.headers.set(name, value)
    return right
  }

  for (let port = PORTS.from; !server && port <= PORTS.to; port++) try { server = Bun.serve({ port, hostname: "127.0.0.1", idleTimeout: 10, fetch: serve }) } catch {}
  if (!server) throw new Error(`No free port from ${PORTS.from} to ${PORTS.to}.`)

  return {
    ...api, state, api: base(), repository: state.repositories[0]!,
    /** What was on its way for a long time arrives. */
    land: () => { for (const work of state.waiting.splice(0)) work() },
    fault: (method: string, is: Fault, path?: RegExp) => void state.faults.push({ method, is, ...(path ? { path } : {}) }),
    changes: () => state.log.filter(({ method }) => method !== "GET"),
    /** A message as GitHub sends it, with the signature over its bytes. */
    message(event: string, payload: Json, secret: string, delivery: string = crypto.randomUUID()) {
      const body = new TextEncoder().encode(JSON.stringify({ repository: { id: state.repositories[0]!.id }, ...payload }))
      return { body, headers: new Headers({ "content-type": "application/json", "user-agent": "GitHub-Hookshot/0a1b2c3", "x-github-event": event, "x-github-delivery": delivery, "x-hub-signature-256": `sha256=${createHmac("sha256", secret).update(body).digest("hex")}` }) }
    },
    stop: () => server!.stop(true),
  }
}
export type StandIn = ReturnType<typeof standIn>

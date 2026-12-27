// GitHub behind the Forge interface: REST, plus GraphQL for the two things REST
// cannot do (leaving draft, reading whether a review thread is resolved).

import type { Millis } from "../contract"
import { ForgeError, MARK, OWN_CHECK, type Check, type CheckState, type Forge, type ForgeProblem, type ForgeSignal, type Identity, type Pull, type Review, type Trust } from "./forge"

export type GitHubOptions = {
  owner: string
  name: string
  /** Address of the API, for example "https://api.github.com". */
  api: string
  /** Address repositories are pushed to, for example "https://github.com". */
  git: string
  /** Returns a valid token for each request, so an installation token can be renewed in between. */
  token: () => Promise<string>
  /** Another way out than fetch(), which puts the credential in by itself: the door of the vault. The header that stands here is written over there. */
  send?: (request: Request) => Promise<Response>
  now: () => Millis
  /** Longest wait for one answer. */
  timeoutMs?: number
}

type Json = Record<string, unknown>
/** `scopes`: what a classic token opens, null for every other kind. `unchanged`: nothing is new since `etag`, and it cost nothing. */
export type Answer = { data: unknown; next: string | null; etag: string; scopes: string | null; unchanged: boolean }
/** One request with everything that this file guards: the credential, the address, the limits of time and size. For issues, which are no part of Forge. */
export type Ask = (method: string, path: string, what: string, more?: { body?: Json; etag?: string }) => Promise<Answer>
const ANSWER = 16 * 1024 * 1024
const PAGES = 50
/** GraphQL questions are also sent with POST, but losing their answer changes nothing. */
const GRAPH = "graphql"
const READ_GRAPH = "graphql, reading"

// Answers are read field by field. A missing or wrong field becomes a clear error here and not a wrong value later.
const object = (value: unknown): Json => {
  if (value && typeof value === "object" && !Array.isArray(value)) return value as Json
  throw new ForgeError("invalid", "GitHub sent an answer that does not have the expected form.")
}
const list = (value: unknown): Json[] => {
  if (Array.isArray(value)) return value.map(object)
  throw new ForgeError("invalid", "GitHub sent an answer that does not have the expected form.")
}
const text = (value: unknown) => (typeof value === "string" ? value : "")
const need = (value: unknown): string => {
  if (typeof value === "string" && value) return value
  throw new ForgeError("invalid", "GitHub sent an answer in which a required part is missing.")
}
const commit = (value: unknown): string => {
  if (typeof value === "string" && /^([0-9a-f]{40}|[0-9a-f]{64})$/.test(value)) return value
  throw new ForgeError("invalid", "GitHub sent an answer in which a commit id is missing.")
}
const integer = (value: unknown): number => {
  if (typeof value === "number" && Number.isSafeInteger(value) && value > 0) return value
  throw new ForgeError("invalid", "GitHub sent an answer in which a number is missing.")
}
const time = (value: unknown): Millis => Date.parse(text(value)) || 0
const link = (value: unknown) => (/^https?:\/\//.test(text(value)) ? text(value) : "")

const trustOf = (user: unknown, association: unknown): Trust =>
  user && object(user).type === "Bot" ? "bot" : ["OWNER", "MEMBER", "COLLABORATOR"].includes(text(association)) ? "trusted" : "outside"
const login = (user: unknown) => (user ? text(object(user).login) : "") || "ghost"

const loopback = (url: URL) => ["127.0.0.1", "[::1]", "localhost"].includes(url.hostname)

/** An address a credential may be sent to: encrypted, or on this machine. */
function safeBase(address: string, more: string[] = []): URL {
  const url = new URL(address)
  if (url.username || url.password) throw new Error("The address of the forge must not contain a name or password.")
  if (url.protocol !== "https:" && !(url.protocol === "http:" && loopback(url)) && !more.includes(url.protocol)) throw new Error(`${url.origin} is not encrypted, so no credential is sent there.`)
  return url
}

export function createGitHub(o: GitHubOptions): Forge & { ask: Ask } {
  for (const part of [o.owner, o.name]) if (!/^(?!\.{1,2}$)[A-Za-z0-9._-]+$/.test(part)) throw new Error("The owner or name of the repository is not valid.")
  const api = safeBase(o.api).href.replace(/\/$/, "")
  // GitHub Enterprise serves REST below /api/v3 and GraphQL beside it.
  const graphql = `${api.replace(/\/v3$/, "")}/graphql`
  const push = safeBase(o.git, ["file:"])
  const repo = `/repos/${o.owner}/${o.name}`
  let me: Promise<Identity> | null = null

  /** One request. `what` names it in errors, which never contain the credential, the address or what was sent. */
  async function request(method: string, path: string, what: string, body?: Json, etag?: string): Promise<Answer> {
    const changes = method !== "GET" && path !== READ_GRAPH
    const fail = (problem: ForgeProblem, why: string, retryAt: Millis | null = null, status: number | null = null, to: string | null = null) => new ForgeError(problem, `Could not ${what}: ${why}`, retryAt, status, to)
    const token = await o.token().catch(() => "")
    if (!token) throw fail("auth", "there is no credential for GitHub.")
    let response: Response
    let raw: string
    try {
      response = await (o.send ? (address: string, init: RequestInit) => o.send!(new Request(address, init)) : fetch)(path.startsWith("http") ? path : path === READ_GRAPH || path === GRAPH ? graphql : api + path, {
        method,
        // A redirect would carry the credential to an address nobody chose.
        redirect: "manual",
        signal: AbortSignal.timeout(o.timeoutMs ?? 30_000),
        headers: { accept: "application/vnd.github+json", authorization: `Bearer ${token}`, "x-github-api-version": "2022-11-28", "user-agent": "daychain", ...(etag ? { "if-none-match": etag } : {}), ...(body ? { "content-type": "application/json" } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}),
      })
      raw = await limited(response)
    } catch (error) {
      if (error instanceof ForgeError) throw fail(changes ? "lost" : error.problem, error.message)
      throw fail(changes ? "lost" : "unreachable", "GitHub did not answer.")
    }
    const { status, headers } = response, scopes = headers.get("x-oauth-scopes")
    if (status === 304) return { data: null, next: null, etag: etag ?? "", scopes, unchanged: true }
    if (status >= 500) throw fail(changes ? "lost" : "unreachable", `GitHub answered with error ${status}.`)
    let data: unknown = null
    try {
      data = raw ? JSON.parse(raw) : null
    } catch {
      if (status < 400) throw fail(changes ? "lost" : "invalid", "GitHub sent an answer that cannot be read.")
    }
    if (status >= 300) {
      // The forge's own words can repeat what was sent, so the credential is taken out of them.
      const said = data && typeof data === "object" ? text((data as Json).message).replaceAll(token, "[credential]").replace(/[\u0000-\u001f]+/g, " ").slice(0, 300) : ""
      const wait = Number(headers.get("retry-after"))
      if (status === 429 || (status === 403 && (wait || headers.get("x-ratelimit-remaining") === "0" || /rate limit/i.test(said)))) {
        const reset = Number(headers.get("x-ratelimit-reset")) * 1000
        throw fail("rate", "GitHub asks to wait because of too many requests.", wait ? o.now() + wait * 1000 : Math.max(reset || 0, o.now() + 60_000))
      }
      const to = headers.get("location")
      if (status < 400) throw fail("missing", "it moved to another address.", null, status, to?.startsWith(`${api}/`) ? to : null)
      if (status === 401 || status === 403) throw fail("auth", said || "the credential is refused.", null, status)
      if (status === 404) throw fail("missing", "it does not exist, or the credential may not see it.", null, status)
      throw fail("refused", said || `GitHub answered with ${status}.`, null, status)
    }
    const following = /<([^>]+)>;\s*rel="next"/.exec(headers.get("link") ?? "")?.[1] ?? null
    if (following && !following.startsWith(`${api}/`)) throw fail("invalid", "GitHub pointed to a page at another address.")
    return { data, next: following, etag: headers.get("etag") ?? "", scopes, unchanged: false }
  }

  /** All pages. More than the limit is an error, because a list cut short looks like a complete one. */
  async function all(path: string, what: string, enough: (items: Json[]) => boolean = () => false, pick: (data: unknown) => Json[] = list): Promise<Json[]> {
    const out: Json[] = []
    let next: string | null = `${path}${path.includes("?") ? "&" : "?"}per_page=100`
    for (let page = 0; next; page++) {
      if (page === PAGES) throw new ForgeError("invalid", `Could not ${what}: there are more than ${PAGES} pages.`)
      const answer = await request("GET", next, what)
      const items = pick(answer.data)
      out.push(...items)
      next = enough(items) ? null : answer.next
    }
    return out
  }

  async function graph(query: string, variables: Json, what: string, reading: boolean): Promise<Json> {
    const answer = object((await request("POST", reading ? READ_GRAPH : GRAPH, what, { query, variables })).data)
    if (Array.isArray(answer.errors) && answer.errors.length) throw new ForgeError("refused", `Could not ${what}: ${text(object(answer.errors[0]).message).slice(0, 300)}`)
    return object(answer.data)
  }

  const whoami = () =>
    (me ??= (async (): Promise<Identity> => {
      try {
        const user = object((await request("GET", "/user", "ask who the credential belongs to")).data)
        return { login: need(user.login), kind: user.type === "Bot" ? "bot" : "person" }
      } catch (error) {
        // An app's token has no user. GraphQL names its bot, with "[bot]" missing.
        if (!(error instanceof ForgeError && error.problem === "auth")) throw error
        const viewer = object((await graph("query { viewer { login } }", {}, "ask who the credential belongs to", true)).viewer)
        return { login: `${need(viewer.login).replace(/\[bot\]$/, "")}[bot]`, kind: "bot" }
      }
    })().catch((error) => {
      me = null
      throw error
    }))

  /** Under a bot's account every post is the factory's. Under a person's account only the marked ones are. */
  const isOwn = (self: Identity, author: string, body: string) => author === self.login && (self.kind === "bot" || body.startsWith(MARK))

  const toPull = (value: unknown): Pull => {
    const p = object(value)
    const head = object(p.head)
    return {
      number: integer(p.number),
      url: link(p.html_url),
      state: p.merged_at || p.merged === true ? "merged" : p.state === "open" ? "open" : "closed",
      draft: p.draft === true,
      head: commit(head.sha),
      branch: text(head.ref),
      base: need(object(p.base).ref),
      mergeable: typeof p.mergeable === "boolean" ? p.mergeable : null,
      mergeCommit: text(p.merge_commit_sha) || null,
    }
  }
  /** Someone else's fork can have a branch with the same name. Only this repository's branches count. */
  const isLocal = (value: Json) => {
    const from = object(value.head).repo
    return !!from && text(object(from).full_name).toLowerCase() === `${o.owner}/${o.name}`.toLowerCase()
  }

  const checks = async (sha: string): Promise<Check[]> => {
    const [runs, statuses] = await Promise.all([
      all(`${repo}/commits/${commit(sha)}/check-runs?filter=latest`, "read the checks", undefined, (data) => list(object(data).check_runs)),
      all(`${repo}/commits/${sha}/statuses`, "read the status checks"),
    ])
    // Newest first, so the first of each name is the current one.
    const latest = new Map<string, Json>()
    for (const status of statuses) if (!latest.has(text(status.context))) latest.set(text(status.context), status)
    return [
      ...runs.map((run): Check => {
        const good = ["success", "neutral", "skipped"].includes(text(run.conclusion))
        const output = run.output ? object(run.output) : {}
        return { name: text(run.name), state: run.status !== "completed" ? "pending" : good ? "passing" : "failing", url: link(run.html_url), detail: [text(output.title), text(output.summary)].filter(Boolean).join("\n"), at: time(run.completed_at ?? run.started_at) }
      }),
      ...[...latest.values()].map((status): Check => {
        const states: Record<string, CheckState> = { success: "passing", pending: "pending" }
        return { name: text(status.context), state: states[text(status.state)] ?? "failing", url: link(status.target_url), detail: text(status.description), at: time(status.updated_at ?? status.created_at) }
      }),
    ]
  }

  const reviews = async (number: number): Promise<Review[]> => {
    const verdicts: Record<string, Review["verdict"]> = { APPROVED: "approved", CHANGES_REQUESTED: "changes" }
    // A dismissed review no longer counts for anything.
    return (await all(`${repo}/pulls/${integer(number)}/reviews`, "read the reviews")).filter((r) => r.state !== "PENDING" && r.state !== "DISMISSED").map((r) => ({
      id: String(integer(r.id)), author: login(r.user), trust: trustOf(r.user, r.author_association), head: text(r.commit_id),
      verdict: verdicts[text(r.state)] ?? "comment", body: text(r.body), url: link(r.html_url), at: time(r.submitted_at),
    }))
  }

  const pull = async (number: number) => toPull((await request("GET", `${repo}/pulls/${integer(number)}`, "read the pull request")).data)

  return {
    kind: "github",
    whoami,
    ask: (method, path, what, { body, etag } = {}) => {
      // The credential goes with it, so it only goes to the API itself.
      if (!path.startsWith("/") && !path.startsWith(`${api}/`)) throw new Error("A request to GitHub has to stay at its address.")
      return request(method, path, what, body, etag)
    },
    repository: async () => {
      const r = object((await request("GET", repo, "read the repository")).data)
      const may = r.permissions ? object(r.permissions) : {}
      // Anything but a clear "true" counts as public.
      return { id: String(integer(r.id)), private: r.private === true, archived: r.archived === true, defaultBranch: need(r.default_branch), canPush: may.push === true }
    },
    pushTarget: async () => {
      const url = `${push.href.replace(/\/$/, "")}/${o.owner}/${o.name}.git`
      return { url, header: push.protocol === "file:" ? null : `Authorization: Basic ${Buffer.from(`x-access-token:${await o.token()}`).toString("base64")}` }
    },
    findPull: async (branch) => {
      const found = (await all(`${repo}/pulls?state=all&sort=created&direction=desc&head=${encodeURIComponent(`${o.owner}:${branch}`)}`, "look for the pull request")).filter(isLocal).map(toPull).filter((p) => p.branch === branch)
      const open = found.filter((p) => p.state === "open")
      if (open.length > 1) throw new ForgeError("refused", `There are ${open.length} open pull requests for ${branch}. Close all but one.`)
      return open[0] ?? found[0] ?? null
    },
    pull,
    openPull: async ({ branch, base, title, body }) => toPull((await request("POST", `${repo}/pulls`, "open the pull request", { head: branch, base, title, body, draft: true, maintainer_can_modify: false })).data),
    updatePull: async (number, change) => toPull((await request("PATCH", `${repo}/pulls/${integer(number)}`, "update the pull request", change)).data),
    markReady: async (number) => {
      const id = need(object((await request("GET", `${repo}/pulls/${integer(number)}`, "read the pull request")).data).node_id)
      await graph("mutation($id: ID!) { markPullRequestReadyForReview(input: { pullRequestId: $id }) { pullRequest { isDraft } } }", { id }, "mark the pull request as ready", false)
    },
    setStatus: async (sha, { context, state, description, url }) => {
      const states: Record<CheckState, string> = { passing: "success", failing: "failure", pending: "pending" }
      await request("POST", `${repo}/statuses/${commit(sha)}`, "set the status check", { context, state: states[state], description: description.slice(0, 140), ...(url ? { target_url: url } : {}) })
    },
    checks,
    comment: async (number, body) => ({ id: String(integer(object((await request("POST", `${repo}/issues/${integer(number)}/comments`, "post the comment", { body })).data).id)) }),
    comments: async (number) => (await all(`${repo}/issues/${integer(number)}/comments`, "read the comments")).map((c) => ({ id: String(integer(c.id)), author: login(c.user), body: text(c.body), at: time(c.created_at) })),
    reviews,
    threads: async (number) => {
      const query = `query($owner: String!, $name: String!, $number: Int!, $after: String) { repository(owner: $owner, name: $name) { pullRequest(number: $number) {
        reviewThreads(first: 100, after: $after) { pageInfo { hasNextPage endCursor } nodes { id isResolved path line comments(first: 50) { nodes { id body author { login } } } } } } } }`
      const out: Json[] = []
      let after: string | null = null
      for (let page = 0; page === 0 || after; page++) {
        if (page === PAGES) throw new ForgeError("invalid", "Could not read the review threads: there are too many.")
        const data = await graph(query, { owner: o.owner, name: o.name, number: integer(number), after }, "read the review threads", true)
        const found = object(object(object(data.repository).pullRequest).reviewThreads)
        out.push(...list(found.nodes))
        const info = object(found.pageInfo)
        after = info.hasNextPage === true ? need(info.endCursor) : null
      }
      return out.map((thread) => ({
        id: need(thread.id), resolved: thread.isResolved === true, path: text(thread.path), line: typeof thread.line === "number" ? thread.line : null,
        comments: list(object(thread.comments).nodes).map((c) => ({ id: need(c.id), author: login(c.author), body: text(c.body) })),
      }))
    },
    merge: async (number, { expectedHead, title }) => {
      try {
        // Always a merge commit: squashing would give the commits new ids and break pull requests that build on them.
        const done = object((await request("PUT", `${repo}/pulls/${integer(number)}/merge`, "merge the pull request", { sha: commit(expectedHead), merge_method: "merge", commit_title: title, commit_message: "" })).data)
        if (done.merged !== true) throw new ForgeError("refused", "Could not merge the pull request: GitHub did not say why.")
        return { commit: commit(done.sha) }
      } catch (error) {
        // GitHub refuses with 409 both for a moved head and for a conflict. Looking tells which.
        if (error instanceof ForgeError && error.problem === "refused" && (await pull(number)).head !== expectedHead) throw new ForgeError("moved", "The pull request has new commits since it was checked.")
        throw error
      }
    },

    poll: async (cursor, prefix) => {
      const started = o.now()
      const since = cursor ? time(cursor) : started
      if (!since) throw new Error("The poll position is not valid.")
      const self = await whoami()
      const after = new Date(since).toISOString()
      const closed = await all(`${repo}/pulls?state=closed&sort=updated&direction=desc`, "read the closed pull requests", (items) => items.some((p) => time(p.updated_at) < since))
      const recent = [...(await all(`${repo}/pulls?state=open`, "read the open pull requests")), ...closed.filter((p) => time(p.updated_at) >= since)]
      const ours = recent.filter((p) => isLocal(p) && text(object(p.head).ref).startsWith(prefix))
      const byNumber = new Map(ours.map((p) => [integer(p.number), toPull(p)]))
      const signals: ForgeSignal[] = []
      const base = (p: Pull) => ({ pull: p.number, branch: p.branch, author: "", trust: "bot" as Trust, own: false, where: "", state: null, body: "", url: p.url, at: started, head: p.head })
      const post = (kind: ForgeSignal["kind"], p: Pull, c: Json, more: Partial<ForgeSignal>): ForgeSignal => ({
        ...base(p), kind, key: `${kind}:${integer(c.id)}`, head: null, author: login(c.user), trust: trustOf(c.user, c.author_association),
        own: isOwn(self, login(c.user), text(c.body)), body: text(c.body), url: link(c.html_url), at: time(c.updated_at ?? c.submitted_at), ...more,
      })

      for (const c of await all(`${repo}/issues/comments?sort=updated&direction=asc&since=${after}`, "read new comments")) {
        const p = byNumber.get(Number(/\/(\d+)$/.exec(text(c.issue_url))?.[1]))
        if (p) signals.push(post("comment", p, c, {}))
      }
      for (const c of await all(`${repo}/pulls/comments?sort=updated&direction=asc&since=${after}`, "read new review comments")) {
        const p = byNumber.get(Number(/\/(\d+)$/.exec(text(c.pull_request_url))?.[1]))
        if (p) signals.push(post("review_comment", p, c, { head: text(c.commit_id) || null, where: `${text(c.path)}${typeof c.line === "number" ? `:${c.line}` : ""}` }))
      }
      for (const raw of ours) {
        const p = byNumber.get(integer(raw.number))!
        if (time(raw.updated_at) >= since) {
          if (p.state !== "open") signals.push({ ...base(p), kind: p.state, key: `${p.state}:${p.number}:${p.head}` })
          for (const r of await reviews(p.number)) {
            if (r.at < since) continue
            signals.push({ ...base(p), kind: "review", key: `review:${r.id}`, head: r.head || null, author: r.author, trust: r.trust, own: isOwn(self, r.author, r.body), where: r.verdict, body: r.body, url: r.url, at: r.at })
          }
        }
        if (p.state !== "open") continue
        // Finished checks and new conflicts do not change the pull request's own time, so they are read every time.
        for (const check of await checks(p.head)) {
          if (check.state === "pending") continue
          signals.push({ ...base(p), kind: "check", key: `check:${p.head}:${check.name}:${check.at}`, own: check.name.startsWith(OWN_CHECK), where: check.name, state: check.state, body: check.detail, url: check.url, at: check.at })
        }
        if ((await pull(p.number)).mergeable === false) signals.push({ ...base(p), kind: "conflict", key: `conflict:${p.head}` })
      }
      // Clocks differ and answers lag, so each poll looks a minute further back than the last one ended. Keys make repeats harmless.
      return { signals, cursor: new Date(cursor ? Math.max(since, started - 60_000) : started).toISOString() }
    },
  }
}

async function limited(response: Response): Promise<string> {
  const parts: Uint8Array[] = []
  let size = 0
  for await (const part of (response.body ?? new Blob([]).stream()) as unknown as AsyncIterable<Uint8Array>) {
    size += part.byteLength
    if (size > ANSWER) throw new ForgeError("invalid", "the answer is too large.")
    parts.push(part)
  }
  return Buffer.concat(parts).toString("utf8")
}

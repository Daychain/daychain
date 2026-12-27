// A local server that answers like the parts of GitHub the engine uses, on top
// of a local bare repository. Nothing here reaches the internet.

import { mkdirSync } from "node:fs"
import { join } from "node:path"

type Json = Record<string, any>
export type FakePull = { number: number; title: string; body: string; state: string; draft: boolean; merged_at: string | null; merge_commit_sha: string | null; base: string; branch: string; updated_at: string; mergeable: boolean | null; fork: boolean; /** A closed pull request keeps the commit it had. */ closedAt?: string }

export const OWNER = "acme"
export const NAME = "shop"
export const TOKEN = "test-credential-0123456789abcdef"

export function fakeGitHub(dir: string) {
  const root = join(dir, "forge")
  const bare = join(root, OWNER, `${NAME}.git`)
  mkdirSync(bare, { recursive: true })
  const git = (...args: string[]) => {
    const r = Bun.spawnSync(["git", ...args], { cwd: bare, env: { PATH: process.env.PATH!, HOME: dir, GIT_CONFIG_GLOBAL: "/dev/null", GIT_AUTHOR_NAME: "F", GIT_AUTHOR_EMAIL: "f@example.test", GIT_COMMITTER_NAME: "F", GIT_COMMITTER_EMAIL: "f@example.test" } })
    if (r.exitCode) throw new Error(`git ${args.join(" ")}: ${r.stderr}`)
    return r.stdout.toString().trim()
  }
  git("init", "-q", "--bare")
  git("config", "http.receivepack", "true")

  const state = {
    clock: Date.UTC(2026, 0, 2),
    user: { login: "owner", type: "User" } as Json | null,
    repo: { id: 7, private: true, archived: false, default_branch: "main", permissions: { push: true } } as Json,
    pulls: [] as FakePull[],
    statuses: [] as { sha: string; context: string; state: string; description: string; at: string }[],
    runs: [] as { sha: string; name: string; status: string; conclusion: string | null; at: string; summary?: string }[],
    comments: [] as Json[],
    reviewComments: [] as Json[],
    reviews: [] as (Json & { pull: number })[],
    threads: [] as Json[],
    pageSize: 100,
    /** Every request as "METHOD path". */
    log: [] as string[],
    auth: [] as string[],
    bodies: [] as Json[],
    /** Answers instead of the server when it returns something. */
    before: null as null | ((method: string, path: string) => Response | undefined | Promise<Response | undefined>),
    /** Does the work, then spoils the answer. */
    after: null as null | ((method: string, path: string) => Response | undefined | Promise<Response | undefined>),
    nextId: 100,
  }
  const stamp = () => new Date(state.clock).toISOString()
  const headOf = (p: FakePull) => {
    if (p.closedAt) return p.closedAt
    try {
      return git("rev-parse", "--verify", "-q", `refs/heads/${p.branch}`)
    } catch {
      return "0".repeat(40)
    }
  }
  const view = (p: FakePull) => ({
    number: p.number, node_id: `PR_${p.number}`, html_url: `https://forge.example/${OWNER}/${NAME}/pull/${p.number}`, title: p.title, body: p.body, state: p.state, draft: p.draft, merged_at: p.merged_at,
    merge_commit_sha: p.merge_commit_sha, mergeable: p.mergeable, updated_at: p.updated_at,
    head: { sha: headOf(p), ref: p.branch, repo: { full_name: p.fork ? `stranger/${NAME}` : `${OWNER}/${NAME}` } }, base: { ref: p.base },
  })
  const json = (data: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", ...headers } })

  async function answer(req: Request, url: URL): Promise<Response> {
    const path = url.pathname
    const q = url.searchParams
    const body = req.method === "GET" ? {} : ((await req.json().catch(() => ({}))) as Json)
    if (req.method !== "GET") state.bodies.push(body)
    const page = (items: unknown[]) => {
      const n = Number(q.get("page") ?? 1)
      const next = new URL(url)
      next.searchParams.set("page", String(n + 1))
      return json(items.slice((n - 1) * state.pageSize, n * state.pageSize), 200, n * state.pageSize < items.length ? { link: `<${next.href}>; rel="next", <${next.href}>; rel="last"` } : {})
    }
    if (path === "/user") return state.user ? json(state.user) : json({ message: "Resource not accessible by integration" }, 403)
    if (path === "/graphql") {
      if (body.query.includes("viewer")) return json({ data: { viewer: { login: "factory[bot]" } } })
      if (body.query.includes("markPullRequestReadyForReview")) {
        const p = state.pulls.find((x) => `PR_${x.number}` === body.variables.id)!
        p.draft = false
        return json({ data: { markPullRequestReadyForReview: { pullRequest: { isDraft: false } } } })
      }
      const at = Number(body.variables.after ?? 0)
      const part = state.threads.slice(at, at + state.pageSize)
      const more = at + state.pageSize < state.threads.length
      return json({ data: { repository: { pullRequest: { reviewThreads: { pageInfo: { hasNextPage: more, endCursor: String(at + state.pageSize) }, nodes: part } } } } })
    }
    const base = `/repos/${OWNER}/${NAME}`
    if (path === base) return json(state.repo)
    if (!path.startsWith(base)) return json({ message: "Not Found" }, 404)
    const rest = path.slice(base.length)
    const since = Date.parse(q.get("since") ?? "1970-01-01")
    const recent = (items: Json[]) => items.filter((c) => Date.parse(c.updated_at) >= since)
    let m: RegExpExecArray | null
    if (rest === "/pulls" && req.method === "GET") {
      const [, branch] = (q.get("head") ?? "").split(":")
      const want = q.get("state") ?? "open"
      const found = state.pulls.filter((p) => (want === "all" || p.state === want) && (!branch || p.branch === branch))
      return page(found.sort((a, b) => (q.get("sort") === "updated" ? Date.parse(b.updated_at) - Date.parse(a.updated_at) : 0) || b.number - a.number).map(view))
    }
    if (rest === "/pulls") {
      if (state.pulls.some((p) => p.branch === body.head && p.state === "open" && p.base === body.base)) return json({ message: `Validation Failed: a pull request already exists for ${OWNER}:${body.head}` }, 422)
      const p: FakePull = { number: state.pulls.length + 1, title: body.title, body: body.body, state: "open", draft: body.draft, merged_at: null, merge_commit_sha: null, base: body.base, branch: body.head, updated_at: stamp(), mergeable: true, fork: false }
      state.pulls.push(p)
      return json(view(p), 201)
    }
    if (rest === "/pulls/comments") return page(recent(state.reviewComments))
    if (rest === "/issues/comments") return page(recent(state.comments))
    if ((m = /^\/pulls\/(\d+)(\/merge|\/reviews)?$/.exec(rest))) {
      const p = state.pulls.find((x) => x.number === Number(m![1]))
      if (!p) return json({ message: "Not Found" }, 404)
      if (m[2] === "/reviews") return page(state.reviews.filter((r) => r.pull === p.number))
      if (m[2] === "/merge") {
        if (body.sha !== headOf(p)) return json({ message: "Head branch was modified. Review and try the merge again." }, 409)
        if (p.draft || p.mergeable === false) return json({ message: "Pull Request is not mergeable" }, 405)
        const into = git("rev-parse", `refs/heads/${p.base}`)
        const sha = git("commit-tree", `${body.sha}^{tree}`, "-p", into, "-p", body.sha, "-m", body.commit_title)
        git("update-ref", `refs/heads/${p.base}`, sha, into)
        Object.assign(p, { state: "closed", merged_at: stamp(), merge_commit_sha: sha, updated_at: stamp(), closedAt: body.sha })
        return json({ merged: true, sha })
      }
      if (req.method === "PATCH") Object.assign(p, Object.fromEntries(Object.entries(body).filter(([k]) => ["title", "body", "base", "state"].includes(k))), { updated_at: stamp() })
      return json(view(p))
    }
    if ((m = /^\/issues\/(\d+)\/comments$/.exec(rest))) {
      const issue = `https://api.forge.example${base}/issues/${m[1]}`
      if (req.method === "GET") return page(state.comments.filter((c) => c.issue_url === issue))
      const c = { id: state.nextId++, user: state.user ?? { login: "factory[bot]", type: "Bot" }, author_association: "OWNER", body: body.body, issue_url: issue, html_url: "https://forge.example/c", created_at: stamp(), updated_at: stamp() }
      state.comments.push(c)
      return json(c, 201)
    }
    if ((m = /^\/statuses\/([0-9a-f]+)$/.exec(rest))) {
      state.statuses.unshift({ sha: m[1]!, context: body.context, state: body.state, description: body.description, at: stamp() })
      return json({}, 201)
    }
    if ((m = /^\/commits\/([0-9a-f]+)\/(statuses|check-runs)$/.exec(rest))) {
      if (m[2] === "statuses") return page(state.statuses.filter((s) => s.sha === m![1]).map((s) => ({ ...s, updated_at: s.at, target_url: null })))
      const runs = state.runs.filter((r) => r.sha === m![1]).map((r) => ({ name: r.name, status: r.status, conclusion: r.conclusion, completed_at: r.at, html_url: "https://forge.example/run", output: { title: null, summary: r.summary ?? null } }))
      return json({ total_count: runs.length, check_runs: runs })
    }
    return json({ message: "Not Found" }, 404)
  }

  /** Git over HTTP, through git's own server program. */
  async function serveGit(req: Request, url: URL): Promise<Response> {
    if (req.headers.get("authorization") !== `Basic ${Buffer.from(`x-access-token:${TOKEN}`).toString("base64")}`) return new Response("no", { status: 401, headers: { "www-authenticate": "Basic" } })
    const child = Bun.spawn(["git", "http-backend"], {
      stdin: Buffer.from(await req.arrayBuffer()), stdout: "pipe", stderr: "ignore",
      env: { PATH: process.env.PATH!, GIT_PROJECT_ROOT: root, GIT_HTTP_EXPORT_ALL: "1", PATH_INFO: url.pathname.slice("/git".length), QUERY_STRING: url.search.slice(1), REQUEST_METHOD: req.method, CONTENT_TYPE: req.headers.get("content-type") ?? "", REMOTE_USER: "x", GIT_CONFIG_GLOBAL: "/dev/null", ...(req.headers.get("content-encoding") ? { HTTP_CONTENT_ENCODING: req.headers.get("content-encoding")! } : {}) },
    })
    const out = Buffer.from(await new Response(child.stdout).arrayBuffer())
    const end = out.indexOf("\r\n\r\n")
    const headers = new Headers(out.subarray(0, end).toString().split("\r\n").map((line) => line.split(/: (.*)/s).slice(0, 2) as [string, string]))
    const status = Number(headers.get("status")?.slice(0, 3) ?? 200)
    headers.delete("status")
    return new Response(out.subarray(end + 4), { status, headers })
  }

  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    idleTimeout: 5,
    async fetch(req) {
      const url = new URL(req.url)
      state.log.push(`${req.method} ${url.pathname}`)
      state.auth.push(req.headers.get("authorization") ?? "")
      const early = await state.before?.(req.method, url.pathname)
      if (early) return early
      const real = url.pathname.startsWith("/git/") ? await serveGit(req, url) : await answer(req, url)
      return (await state.after?.(req.method, url.pathname)) ?? real
    },
  })
  return {
    state, bare, git, stamp,
    api: `http://127.0.0.1:${server.port}`,
    count: (line: string) => state.log.filter((entry) => entry === line).length,
    comment: (pull: number, o: { login: string; association: string; body: string; type?: string; id?: number }) => {
      const c = { id: o.id ?? state.nextId++, user: { login: o.login, type: o.type ?? "User" }, author_association: o.association, body: o.body, issue_url: `x/issues/${pull}`, html_url: "https://forge.example/c", created_at: stamp(), updated_at: stamp() }
      state.comments.push(c)
      return c
    },
    stop: () => server.stop(true),
  }
}

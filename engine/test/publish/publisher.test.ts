import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { Database } from "bun:sqlite"
import type { ForgeSignal } from "../../src/publish/forge"
import { createGitHub } from "../../src/publish/github"
import { createPublisher, type PublisherOptions } from "../../src/publish/publisher"
import { createRemote } from "../../src/publish/remote"
import { createScanner } from "../../src/publish/scan"
import type { HostRepository } from "../../src/git/repository"
import { bench, writeFiles, type Bench } from "../git/helpers"
import { join } from "node:path"
import { facts } from "./facts"
import { fakeGitHub, NAME, OWNER, TOKEN } from "./fake-github"

let b: Bench
let hub: ReturnType<typeof fakeGitHub>
let repo: HostRepository
let db: Database
const REPO = `/repos/${OWNER}/${NAME}`
const KEY = ["ghp", "x7Qm2LpR9vTz4KsW8nYb3HcJ6dFg1AeU5oXi"].join("_")

const start = (more: Partial<PublisherOptions> = {}) => {
  const forge = createGitHub({ owner: OWNER, name: NAME, api: hub.api, git: `file://${b.dir}/forge`, token: async () => TOKEN, now: () => hub.state.clock, timeoutMs: 400 })
  return createPublisher({
    db, forge, remote: createRemote(repo.host, forge.pushTarget), scanner: createScanner({ host: repo.host, gitleaks: null }), base: "main",
    binding: { id: "7", private: true }, policy: { level: "auto", deploys: false, requiredChecks: [] }, now: () => hub.state.clock, ...more,
  })
}
const calls = (line: string) => hub.count(line)
const branchAt = (name: string) => hub.git("rev-parse", `refs/heads/${name}`)

/** Lands one task on the engine's branch and returns its head and parent. */
async function land(task: string, files: Record<string, string>, attempt = 3) {
  const parent = await repo.head()
  const tree = join(b.dir, `tree-${crypto.randomUUID()}`)
  await repo.checkout(parent, [], tree)
  writeFiles(tree, files)
  const done = await repo.land({ task, attempt, title: "Work", model: "m", expected: parent, tests: null, code: await repo.diff(parent, tree) })
  if (!done.ok) throw new Error(done.detail)
  return { head: done.commit, parent }
}

beforeEach(async () => {
  b = bench()
  hub = fakeGitHub(b.dir)
  b.git("push", "-q", hub.bare, "main")
  repo = await b.open()
  db = new Database(":memory:")
})
afterEach(() => {
  hub.stop()
  b.close()
})

describe("publishing", () => {
  test("one branch, one draft with the walkthrough, one status; again changes nothing", async () => {
    const { head, parent } = await land("T1", { "src/cart.ts": "a\n" })
    const refs = b.git("for-each-ref")
    const p = start()
    const change = await p.publish(facts("T1", head, parent))
    expect(change).toMatchObject({ task: "T1", branch: "daychain/T1", base: "main", head, number: 1, state: "draft", problem: null })
    expect(branchAt("daychain/T1")).toBe(head)
    expect(hub.state.pulls[0]).toMatchObject({ title: "T1: Add a cart", draft: true, base: "main" })
    expect(hub.state.pulls[0]!.body).toContain("Shoppers can keep items.")
    expect(hub.state.statuses).toMatchObject([{ sha: head, context: "daychain/gate", state: "success", description: "Passed in attempt 3." }])
    expect(b.git("for-each-ref")).toBe(refs)
    expect(b.git("remote")).toBe("")

    const writes = hub.state.bodies.length
    await p.publish(facts("T1", head, parent))
    await start().publish(facts("T1", head, parent))
    expect(hub.state.bodies.length).toBe(writes)
    expect(p.change("T1")!.number).toBe(1)
    expect(p.change("T2")).toBeNull()
  })

  test("new work on the same task updates the branch, the text and the status", async () => {
    const first = await land("T1", { "src/cart.ts": "a\n" })
    const p = start()
    await p.publish(facts("T1", first.head, first.parent))
    const second = await land("T1", { "src/cart.ts": "b\n" }, 5)
    const change = await p.publish(facts("T1", second.head, first.parent, { gate: { attempt: 5, commit: first.head, check: "test", passed: true } }))
    expect(change).toMatchObject({ number: 1, head: second.head, problem: null })
    expect(branchAt("daychain/T1")).toBe(second.head)
    expect(hub.state.pulls).toHaveLength(1)
    expect(hub.state.pulls[0]!.body).toContain("not on this one")
    // A gate result for an older commit says nothing about this one.
    expect(hub.state.statuses[0]).toMatchObject({ sha: second.head, state: "pending" })
    await p.publish(facts("T1", second.head, first.parent, { gate: { attempt: 6, commit: second.head, check: "test", passed: false } }))
    expect(hub.state.statuses[0]).toMatchObject({ sha: second.head, state: "failure", description: "Failed in attempt 6." })
  })

  test("work on unmerged work builds on that pull request, unknown work waits", async () => {
    const one = await land("T1", { "a.ts": "a\n" })
    const two = await land("T2", { "b.ts": "b\n" })
    const p = start()
    const early = await p.publish(facts("T2", two.head, two.parent))
    expect(early.problem?.why).toContain("not in main on the forge yet")
    expect(early.problem?.retryAt).toBe(hub.state.clock + 60_000)
    expect(hub.state.pulls).toHaveLength(0)
    expect(hub.git("for-each-ref", "refs/heads/daychain")).toBe("")
    await p.publish(facts("T1", one.head, one.parent))
    expect(await p.publish(facts("T2", two.head, two.parent))).toMatchObject({ base: "daychain/T1", problem: null })
    // T2 cannot go first, and follows once T1 is merged.
    hub.state.clock += 300_000
    expect((await p.settle("T2", [])).note).toContain("has to be merged first")
    await p.settle("T1", [])
    hub.state.clock += 300_000
    expect(await p.settle("T1", [])).toMatchObject({ state: "merged" })
    await p.settle("T2", [])
    expect(hub.state.pulls[1]!.base).toBe("main")
    hub.state.clock += 300_000
    expect(await p.settle("T2", [])).toMatchObject({ state: "merged", base: "main" })
    const three = await land("T3", { "c.ts": "c\n" })
    expect(await p.publish(facts("T3", three.head, three.parent))).toMatchObject({ base: "main", problem: null })
  })

  test("commits of other work are never published under a task", async () => {
    const one = await land("T1", { "a.ts": "a\n" })
    const two = await land("T2", { "b.ts": "b\n" })
    expect((await start().publish(facts("T2", two.head, one.parent))).problem?.why).toContain("belong to other work")
    expect((await start().publish(facts("T2", one.parent, one.parent))).problem?.why).toContain("no commits")
    expect(hub.git("for-each-ref", "refs/heads/daychain")).toBe("")
  })

  test("a secret in any outgoing commit, or a scan that fails, stops everything before it leaves", async () => {
    const first = await land("T1", { "src/a.ts": `const k = "${KEY}"\n` })
    const last = await land("T1", { "src/a.ts": "clean\n" }, 4)
    const change = await start().publish(facts("T1", last.head, first.parent))
    expect(change.problem).toMatchObject({ retryAt: null, needs: null })
    expect(change.problem!.why).toContain(`github-token in src/a.ts line 1 (commit ${first.head.slice(0, 10)})`)
    expect(JSON.stringify(change)).not.toContain(KEY)
    const failing = { commits: async () => { throw new Error("scanner broke") }, text: async () => ({ ok: true, findings: [], tools: [] }) }
    expect((await start({ scanner: failing }).publish(facts("T1", last.head, first.parent))).problem!.why).toContain("scanner broke")
    expect(hub.git("for-each-ref", "refs/heads/daychain")).toBe("")
    expect(hub.state.bodies).toHaveLength(0)
    expect(db.query("SELECT count(*) AS n FROM operation").get()).toEqual({ n: 0 })
  })

  test("a secret in recorded text is removed from the pull request", async () => {
    const { head, parent } = await land("T1", { "a.ts": "a\n" })
    await start().publish(facts("T1", head, parent, { spec: { goal: `Use ${KEY} now`, title: `Key ${KEY}` } }))
    expect(hub.state.pulls).toHaveLength(1)
    expect(JSON.stringify(hub.state.bodies)).not.toContain(KEY)
  })

  test("two calls at once open one pull request", async () => {
    const { head, parent } = await land("T1", { "a.ts": "a\n" })
    const p = start()
    hub.state.before = async (method, path) => (method === "POST" && path.endsWith("/pulls") ? (await Bun.sleep(150), undefined) : undefined)
    const both = await Promise.all([p.publish(facts("T1", head, parent)), p.publish(facts("T1", head, parent))])
    expect(both.map((c) => c.number)).toEqual([1, 1])
    expect(calls(`POST ${REPO}/pulls`)).toBe(1)
  })

  test("a finding in the text of the pull request stops it too", async () => {
    const { head, parent } = await land("T1", { "a.ts": "a\n" })
    const clean = { ok: true, findings: [], tools: [] }
    const p = start({ scanner: { commits: async () => clean, text: async () => ({ ...clean, ok: false, findings: [{ rule: "x-key", commit: "", file: "text", line: 3 }] }) } })
    expect((await p.publish(facts("T1", head, parent))).problem!.why).toBe("Nothing is sent: there seems to be a secret in the text of the pull request: x-key in text line 3.")
    expect(hub.git("for-each-ref", "refs/heads/daychain")).toBe("")
  })

  test("never to another repository or one that became public", async () => {
    const { head, parent } = await land("T1", { "a.ts": "a\n" })
    for (const [change, why, needs] of [[{ private: false }, "public now", "data_policy"], [{ id: 8 }, "another repository", "data_policy"], [{ archived: true }, "archived", null], [{ permissions: {} }, "may not push", null]] as const) {
      const old = { ...hub.state.repo }
      Object.assign(hub.state.repo, change)
      const result = await start().publish(facts("T1", head, parent))
      expect(result.problem?.why).toContain(why)
      expect(result.problem?.needs).toBe(needs)
      hub.state.repo = old
    }
    expect(hub.git("for-each-ref", "refs/heads/daychain")).toBe("")
    expect((await start().publish(facts("T1", head, parent))).problem).toBeNull()
  })

  test("a branch someone else changed and a pull request someone closed are left alone", async () => {
    const { head, parent } = await land("T1", { "a.ts": "a\n" })
    const p = start()
    await p.publish(facts("T1", head, parent))
    b.git("checkout", "-q", head)
    b.git("push", "-q", "-f", hub.bare, `${b.commit("by hand", { "x.txt": "x\n" })}:refs/heads/daychain/T1`)
    const theirs = branchAt("daychain/T1")
    const next = await land("T1", { "a.ts": "b\n" }, 5)
    expect((await p.publish(facts("T1", next.head, parent))).problem?.why).toContain("Someone else changed the branch")
    expect(branchAt("daychain/T1")).toBe(theirs)
    hub.git("update-ref", "refs/heads/daychain/T1", head)
    hub.state.pulls[0]!.state = "closed"
    expect(await p.publish(facts("T1", next.head, parent))).toMatchObject({ state: "closed", problem: { why: expect.stringContaining("closed by hand") } })
    expect(branchAt("daychain/T1")).toBe(head)
  })
})

describe("lost answers and restarts", () => {
  const spoil = (method: string, path: RegExp, times = 1) => {
    hub.state.after = (m, p) => (m === method && path.test(p) && times-- > 0 ? new Response("", { status: 502 }) : undefined)
  }

  test("a pull request whose answer was lost is found, not opened twice", async () => {
    const { head, parent } = await land("T1", { "a.ts": "a\n" })
    spoil("POST", /\/pulls$/)
    expect(await start().publish(facts("T1", head, parent))).toMatchObject({ number: 1, problem: null })
    expect(calls(`POST ${REPO}/pulls`)).toBe(1)
    expect(hub.state.pulls).toHaveLength(1)
  })

  test("a stop between any two requests is recovered by the next run", async () => {
    const { head, parent } = await land("T1", { "a.ts": "a\n" })
    // Runs again and again, each time cut off one request later, as if the process was killed there.
    for (let allowed = 1; allowed < 40; allowed++) {
      let left = allowed
      hub.state.before = () => (left-- > 0 ? undefined : new Response("", { status: 503 }))
      const change = await start().publish(facts("T1", head, parent))
      if (!change.problem) break
      expect(change.problem.retryAt).toBe(hub.state.clock + 60_000)
    }
    hub.state.before = null
    expect(await start().publish(facts("T1", head, parent))).toMatchObject({ number: 1, state: "draft", problem: null })
    expect(hub.state.pulls).toHaveLength(1)
    expect(hub.state.statuses).toHaveLength(1)
  })

  test("a push that was never confirmed is still recognised as ours", async () => {
    const one = await land("T1", { "a.ts": "a\n" })
    const forge = createGitHub({ owner: OWNER, name: NAME, api: hub.api, git: `file://${b.dir}/forge`, token: async () => TOKEN, now: () => hub.state.clock })
    const remote = createRemote(repo.host, forge.pushTarget)
    const dies = { ...remote, push: async (...args: Parameters<typeof remote.push>) => { await remote.push(...args); throw new Error("process killed") } }
    await expect(start({ remote: dies }).publish(facts("T1", one.head, one.parent))).rejects.toThrow("process killed")
    const two = await land("T1", { "a.ts": "b\n" }, 5)
    expect(await start().publish(facts("T1", two.head, one.parent))).toMatchObject({ head: two.head, problem: null })
  })

  test("a comment is posted once, also when its answer is lost", async () => {
    const { head, parent } = await land("T1", { "a.ts": "a\n" })
    const p = start()
    await p.publish(facts("T1", head, parent))
    spoil("POST", /\/comments$/)
    await p.say("T1", "fix-1", "Fixed.")
    await start().say("T1", "fix-1", "Fixed.")
    expect(hub.state.comments).toHaveLength(1)
    expect(hub.state.comments[0]!.body).toStartWith("<!-- daychain -->")
    await p.say("T1", "fix-2", `Used ${KEY}`)
    expect(hub.state.comments).toHaveLength(2)
    expect(JSON.stringify(hub.state.comments)).not.toContain(KEY)
    // Killed after sending, before the answer was written down.
    db.run("UPDATE operation SET state = 'sent' WHERE kind = 'comment'")
    await start().say("T1", "fix-1", "Fixed.")
    expect(hub.state.comments).toHaveLength(2)
  })

  test("a rate limit names the moment to come back", async () => {
    const { head, parent } = await land("T1", { "a.ts": "a\n" })
    hub.state.before = () => new Response("{}", { status: 429, headers: { "retry-after": "120" } })
    expect((await start().publish(facts("T1", head, parent))).problem).toMatchObject({ retryAt: hub.state.clock + 120_000, needs: null })
  })

  test("a lost merge answer is looked up, not repeated", async () => {
    const { head, parent } = await land("T1", { "a.ts": "a\n" })
    const p = start()
    await p.publish(facts("T1", head, parent))
    hub.state.clock += 300_000
    await p.settle("T1", [])
    hub.state.clock += 300_000
    spoil("PUT", /\/merge$/)
    expect(await p.settle("T1", [])).toMatchObject({ state: "merged", problem: null })
    expect(calls(`PUT ${REPO}/pulls/1/merge`)).toBe(1)
  })
})

describe("merging", () => {
  const ready = async (more: Partial<PublisherOptions> = {}) => {
    const { head, parent } = await land("T1", { "a.ts": "a\n" })
    const p = start(more)
    await p.publish(facts("T1", head, parent))
    hub.state.clock += 300_000
    return { p, head }
  }

  test("leaves draft, waits again, then merges exactly the checked commit", async () => {
    const { p, head } = await ready()
    expect(await p.settle("T1", [])).toMatchObject({ state: "open", note: "Taken out of draft. Waiting for checks to finish." })
    expect((await p.settle("T1", [])).state).toBe("open")
    hub.state.runs.push({ sha: head, name: "ci", status: "in_progress", conclusion: null, at: hub.stamp() })
    hub.state.clock += 300_000
    expect(await p.settle("T1", [])).toMatchObject({ state: "open", note: "Waiting for checks to finish." })
    Object.assign(hub.state.runs[0]!, { status: "completed", conclusion: "failure" })
    expect((await p.settle("T1", [])).note).toBe("Failed: ci.")
    Object.assign(hub.state.runs[0]!, { conclusion: "success" })
    expect(calls(`PUT ${REPO}/pulls/1/merge`)).toBe(0)
    expect(await p.settle("T1", [])).toMatchObject({ state: "merged", problem: null })
    expect(hub.git("rev-parse", "main^2")).toBe(head)
  })

  test("a merge that deploys waits for a person at every level", async () => {
    const { p, head } = await ready({ policy: { level: "auto", deploys: true, requiredChecks: [] } })
    await p.settle("T1", [])
    hub.state.clock += 300_000
    hub.state.reviews.push({ pull: 1, id: 9, user: { login: "ann", type: "User" }, author_association: "MEMBER", state: "APPROVED", commit_id: head, body: "", submitted_at: hub.stamp() })
    expect((await p.settle("T1", [])).problem).toMatchObject({ needs: "release", retryAt: null })
    expect((await p.settle("T1", [{ by: "agent:signer-1", head }, { by: "person:ann", head: "a".repeat(40) }])).problem?.needs).toBe("release")
    expect(calls(`PUT ${REPO}/pulls/1/merge`)).toBe(0)
    expect(await p.settle("T1", [{ by: "person:ann", head }])).toMatchObject({ state: "merged", problem: null })
  })

  test("waits for new checks even when the answer to leaving draft was lost", async () => {
    const { p } = await ready()
    hub.state.after = (_, path) => (path === "/graphql" && !hub.state.pulls[0]!.draft ? new Response("", { status: 502 }) : undefined)
    expect((await p.settle("T1", [])).problem?.retryAt).toBeGreaterThan(0)
    hub.state.after = null
    expect(await p.settle("T1", [])).toMatchObject({ state: "open", note: "Waiting for checks to finish." })
    hub.state.clock += 300_000
    expect((await p.settle("T1", [])).state).toBe("merged")
  })

  test("new work after a merge gets its own pull request and does not show as merged before that", async () => {
    const { p, head } = await ready()
    await p.settle("T1", [])
    hub.state.clock += 300_000
    await p.settle("T1", [])
    expect(p.change("T1")).toMatchObject({ state: "merged", number: 1 })
    const more = await land("T1", { "a.ts": "again\n" }, 8)
    hub.state.before = (method, path) => (method === "POST" && path.endsWith("/pulls") ? new Response("", { status: 503 }) : undefined)
    expect(await p.publish(facts("T1", more.head, head))).toMatchObject({ state: "local", head: more.head })
    hub.state.before = null
    expect(await p.publish(facts("T1", more.head, head))).toMatchObject({ state: "draft", number: 2, base: "main", problem: null })
  })

  test("a merge done by a person is noticed, and later work goes on from there", async () => {
    const { p, head } = await ready({ policy: { level: "draft", deploys: false, requiredChecks: [] } })
    expect(await p.settle("T1", [{ by: "person:ann", head }])).toMatchObject({ state: "draft", note: "Everything is green. A person merges it." })
    hub.state.pulls[0]!.draft = false
    await fetch(`${hub.api}${REPO}/pulls/1/merge`, { method: "PUT", body: JSON.stringify({ sha: head, commit_title: "by hand" }) })
    const two = await land("T2", { "b.ts": "b\n" })
    expect((await p.publish(facts("T2", two.head, two.parent))).problem?.retryAt).not.toBeNull()
    expect(await p.settle("T1", [])).toMatchObject({ state: "merged", note: "Merged." })
    expect(await p.publish(facts("T2", two.head, two.parent))).toMatchObject({ base: "main", problem: null })
  })

  test("a head that moved at the last moment is not merged", async () => {
    const { p } = await ready()
    await p.settle("T1", [])
    hub.state.clock += 300_000
    hub.state.before = (method, path) => {
      if (method === "PUT" && path.endsWith("/merge")) hub.git("update-ref", "refs/heads/daychain/T1", branchAt("main"))
      return undefined
    }
    const main = branchAt("main")
    expect((await p.settle("T1", [])).problem?.why).toContain("new commits")
    expect(branchAt("main")).toBe(main)
    hub.state.before = null
    expect((await p.settle("T1", [])).note).toContain("did not check")
  })

  test("a repository that became public stops the merge too", async () => {
    const { p } = await ready()
    hub.state.repo.private = false
    expect((await p.settle("T1", [])).problem?.needs).toBe("data_policy")
    expect(hub.state.pulls[0]!.draft).toBe(true)
    await expect(p.settle("T7", [])).rejects.toThrow("no pull request yet")
  })
})

test("the publisher's own posts are recognised by the poll", async () => {
  const { head, parent } = await land("T1", { "a.ts": "a\n" })
  const forge = createGitHub({ owner: OWNER, name: NAME, api: hub.api, git: `file://${b.dir}/forge`, token: async () => TOKEN, now: () => hub.state.clock })
  const p = start({ forge })
  await p.publish(facts("T1", head, parent))
  await p.say("T1", "x", "Done.")
  const { signals } = await forge.poll(new Date(hub.state.clock - 1000).toISOString(), "daychain/")
  expect(signals.map((s: ForgeSignal) => [s.kind, s.own])).toEqual([["comment", true], ["check", true]])
})

// More invented data for the dev mock: attempts, diffs (one of them 600 lines long), a
// long task thread, a workstream with 300 tasks for checking list speed, and an audit trail.

import type { Agent, Attempt, AuditEntry, Id, Message, MessageKind, Millis, Task, TaskStatus } from "@protocol"

const MIN = 60_000
const HOUR = 60 * MIN
const DAY = 24 * HOUR

/** The task whose change is the long diff and whose thread is the long one. */
export const LONG_TASK = "T1-02.2"

export function seeded(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return s / 0x100000000
  }
}

// ── Attempts ─────────────────────────────────────────────────────────────────

const REVIEW_DETAIL =
  "The change refuses a refund that is larger than what is left, which is right. Two things are missing.\n\nFirst, the test only covers the case where the refund equals what is left. A refund of one minor unit more must be refused too, and there is no test for it.\n\nSecond, `refundOf` reads `payment.refunded` before the lock is taken, so two refunds that arrive together can both pass the check. Take the lock first, then read. See src/ledger/refund.ts, the block that starts with `const left`."
const CHECK_DETAIL =
  "test/ledger/snapshot.test.ts > reads a snapshot while it is written\n  expected 4096 bytes, got 1311\n\nThe full check failed on a test this attempt did not touch. It failed the same way on the second run."

type Draft = [kind: string, who: "worker" | "reviewer" | "director", outcome: Attempt["outcome"], reason?: string, detail?: string]

function story(task: Task): Draft[] {
  const tests: Draft = ["tests", "worker", "accepted", "tests approved", "The tests fail for the right reason and cover every rule of the task."]
  const code: Draft = ["code", "worker", "accepted", "passed the full check"]
  const sentBack: Draft = ["review", "reviewer", "rejected", "refused (review): the larger-than-left case is not tested", REVIEW_DETAIL]
  const approved: Draft = ["review", "reviewer", "accepted", "approved", "The change does what the task asks and nothing more."]
  const twice: Draft[] = task.tries > 1 ? [code, sentBack] : []
  if (task.status === "todo") return []
  if (task.status === "canceled") return [["tests", "worker", "rejected", "dropped by the director", task.reason]]
  if (task.status === "done") return [tests, ...(task.tries > 2 ? [["code", "worker", "infra", "the gateway answered 529 for the model", "No fault of the task. The attempt was started again."] as Draft] : []), ...twice, code, approved]
  if (task.status === "in_review") return [tests, ...twice, code, ...(task.stage === "sign-off" ? [approved, ["sign", "director", "running"] as Draft] : [["review", "reviewer", "running"] as Draft])]
  if (task.stage === "blocked") return [tests, ["code", "worker", "rejected", "refused (check): the full check fails", CHECK_DETAIL], ["code", "worker", "rejected", "refused (check): the full check fails again", CHECK_DETAIL]]
  if (task.stage === "tests") return [["tests", "worker", "running"]]
  return [tests, ["code", "worker", "running"]]
}

export function attemptsFor(task: Task, agents: readonly Agent[], random: () => number, serial: { next: number }): Attempt[] {
  const worker = task.agents[task.agents.length - 1] ?? "worker-1"
  const reviewer = task.agents.length > 1 ? task.agents[0]! : "reviewer-1"
  const drafts = story(task)
  // The last attempt ends at the task's last change; earlier ones are spaced before it.
  let at = task.updated - drafts.length * 9 * MIN
  return drafts.map(([kind, who, outcome, reason = "", detail = ""]) => {
    const id = who === "worker" ? worker : who === "reviewer" ? reviewer : "director-1"
    const agent = agents.find((each) => each.id === id)
    const started = at
    const minutes = 2 + Math.floor(random() * 6)
    at += 9 * MIN
    return {
      id: serial.next++,
      task: task.id,
      kind,
      role: agent?.role ?? who,
      agent: id,
      model: agent?.model ?? "",
      harness: agent?.harness ?? "",
      started,
      ended: outcome === "running" ? null : started + minutes * MIN,
      outcome,
      reason,
      detail,
      cost: Number((0.02 + random() * 0.6).toFixed(2)),
      tokens: 30_000 + Math.floor(random() * 400_000),
    }
  })
}

// ── Diffs ────────────────────────────────────────────────────────────────────

/** A hunk with its header counted from the lines, each of which starts with " ", "+" or "-". */
function hunk(oldStart: number, newStart: number, lines: string[], section = ""): string {
  const olds = lines.filter((line) => line[0] !== "+").length
  const news = lines.filter((line) => line[0] !== "-").length
  return [`@@ -${oldStart},${olds} +${newStart},${news} @@${section ? ` ${section}` : ""}`, ...lines].join("\n")
}

const head = (path: string, extra: string[] = [], from = `a/${path}`, to = `b/${path}`) =>
  [`diff --git a/${path} b/${path}`, ...extra, `--- ${from}`, `+++ ${to}`].join("\n")

const RULES = [
  ["moreThanLeft", "more than what is left", "amount.greaterThan(left)"],
  ["nothing", "nothing to refund", "amount.isZero()"],
  ["otherCurrency", "a refund must be in the currency of the payment", "amount.currency !== payment.amount.currency"],
  ["tooLate", "the refund window of 180 days has passed", "daysSince(payment.booked) > 180"],
  ["disputed", "a disputed payment cannot be refunded", "payment.dispute !== null"],
  ["notSettled", "the payment has not settled yet", "payment.state !== \"settled\""],
  ["negative", "a refund cannot be negative", "amount.isNegative()"],
  ["frozen", "the merchant account is frozen", "merchant.frozen"],
] as const

/** A change of about 600 lines: a rewritten file, a new one, a removed one, a rename, a document and a picture. */
export function bigDiff(): { patch: string; tests: string } {
  const added = (lines: string[]) => lines.map((line) => `+${line}`)
  const removed = (lines: string[]) => lines.map((line) => `-${line}`)
  const kept = (lines: string[]) => lines.map((line) => ` ${line}`)

  // src/ledger/refund.ts: many hunks, far more than one screen.
  const refund: string[] = [
    hunk(1, 1, [
      ...kept(['import { post } from "./journal"']),
      ...removed(['import { amountOf } from "./amounts"']),
      ...added(['import { Money } from "./money"', 'import { check, type Verdict } from "./refund-rules"']),
      ...kept(['import type { Payment } from "./payment"', ""]),
    ]),
  ]
  let oldAt = 12
  let newAt = 13
  RULES.forEach(([name, reason, test], i) => {
    const before = [`export function ${name}Refund(payment: Payment, amount: number) {`, "  const left = payment.amount - payment.refunded", `  if (${test.replace("amount.", "amountOf(amount).")}) {`, `    throw new Error("${reason}")`, "  }", "  return post(refundEntry(payment, amount))", "}"]
    const after = [
      `export async function ${name}Refund(payment: Payment, amount: Money): Promise<Verdict> {`,
      "  // The lock comes first: two refunds that arrive together must not both pass the check.",
      "  return withLock(payment.id, async () => {",
      "    const fresh = await reload(payment.id)",
      "    const left = fresh.amount.minus(fresh.refunded)",
      `    const verdict = check("${name}", fresh, amount, left)`,
      "    if (!verdict.ok) return verdict",
      "    await post(refundEntry(fresh, amount))",
      "    return verdict",
      "  })",
      "}",
    ]
    const lines = [...kept(["", `/** Rule ${i + 1}: ${reason}. */`]), ...removed(before), ...added(after), ...kept([""])]
    refund.push(hunk(oldAt, newAt, lines, `export function ${name}Refund`))
    oldAt += 24
    newAt += 28
  })
  refund.push(
    hunk(oldAt, newAt, [
      ...kept(["function refundEntry(payment: Payment, amount: Money) {"]),
      ...removed(["  return { debit: payment.merchant, credit: payment.payer, amount }", "-- the old separator line, kept here as removed text"]),
      ...added([
        "  return { debit: payment.merchant, credit: payment.payer, amount: amount.minor, currency: amount.currency }",
        "\tconst note = `refund of ${amount.format()} for ${payment.id}` // a tab starts this line",
        '  const label = "<script>alert(1)</script> is text here, not markup"',
        `  const long = [${Array.from({ length: 28 }, (_, n) => `"merchant-${n + 100}"`).join(", ")}]`,
      ]),
      ...kept(["}"]),
    ]),
  )

  // src/ledger/refund-rules.ts: a new file, one long hunk.
  const rules: string[] = ['import { Money } from "./money"', 'import type { Payment } from "./payment"', "", "export type Verdict = { ok: true } | { ok: false; reason: string }", "", "const allow = (): Verdict => ({ ok: true })", "const refuse = (reason: string): Verdict => ({ ok: false, reason })", ""]
  for (let round = 0; round < 4; round++) {
    for (const [name, reason, test] of RULES) {
      rules.push(
        `/** ${reason[0]!.toUpperCase()}${reason.slice(1)}${round ? `, variant ${round + 1}` : ""}. */`,
        `export function ${name}${round || ""}(payment: Payment, amount: Money, left: Money): Verdict {`,
        `  if (${test}) return refuse("${reason}")`,
        "  return allow()",
        "}",
        "",
      )
    }
  }
  rules.push("export function check(rule: string, payment: Payment, amount: Money, left: Money): Verdict {", "  const run = RULES[rule]", '  return run ? run(payment, amount, left) : refuse("there is no such rule")', "}")

  const legacy = Array.from({ length: 58 }, (_, n) => (n % 7 === 0 ? "" : n % 7 === 1 ? `// Old refund path ${Math.floor(n / 7) + 1}, kept until every caller moved.` : `export const legacyStep${n} = (cents: number) => Math.round(cents * ${100 + n}) / ${100 + n}`))

  const patch = [
    head("src/ledger/refund.ts", ["index 3f2a91c..b7d04e2 100644"]),
    ...refund,
    head("src/ledger/refund-rules.ts", ["new file mode 100644", "index 0000000..9c1e7aa"], "/dev/null"),
    hunk(0, 1, added(rules)),
    head("src/ledger/legacy-refund.ts", ["deleted file mode 100644", "index 5d1c0f3..0000000"], undefined, "/dev/null"),
    hunk(1, 0, removed(legacy)),
    ["diff --git a/src/ledger/amounts.ts b/src/ledger/money.ts", "similarity index 91%", "rename from src/ledger/amounts.ts", "rename to src/ledger/money.ts", "--- a/src/ledger/amounts.ts", "+++ b/src/ledger/money.ts"].join("\n"),
    hunk(4, 4, [...kept(["export class Money {"]), ...removed(["  constructor(readonly cents: number) {}"]), ...added(["  constructor(", "    readonly minor: number,", "    readonly currency: string,", "  ) {}"]), ...kept(["", "  isZero() {"]), ...removed(["    return this.cents === 0"]), ...added(["    return this.minor === 0"]), ...kept(["  }"])], "export class Money"),
    head("docs/refunds.md", ["index 77aa120..e02b9d1 100644"]),
    hunk(8, 8, [
      ...kept(["## Partial refunds", ""]),
      ...removed(["A refund is always for the full amount."]),
      ...added(["A refund can be for any part of what is left. Each rule that can refuse one", "has a name and a sentence, and the sentence is what the merchant sees.", "", ...RULES.map(([name, reason]) => `- \`${name}\`: ${reason}.`)]),
      ...kept(["", "Refunds are booked as their own journal entry."]),
    ]),
    "\\ No newline at end of file",
    ["diff --git a/docs/refund-flow.png b/docs/refund-flow.png", "index 1c2d3e4..5f6a7b8 100644", "Binary files a/docs/refund-flow.png and b/docs/refund-flow.png differ"].join("\n"),
  ].join("\n")

  const cases: string[] = []
  RULES.forEach(([name, reason], i) => {
    cases.push(
      `test("refuses when ${reason}", async () => {`,
      `  const payment = await paid(${(i + 1) * 100}_00, "EUR")`,
      `  const verdict = await ${name}Refund(payment, Money.of(${(i + 1) * 100}_01, "EUR"))`,
      "  expect(verdict.ok).toBe(false)",
      `  expect(verdict).toMatchObject({ reason: "${reason}" })`,
      "  expect(await balanceOf(payment.merchant)).toEqual(payment.amount)",
      "})",
      "",
    )
  })
  const ruleTests = RULES.flatMap(([name, reason]) => [`test("${name}: ${reason}", () => {`, `  expect(${name}(payment, amount, left)).toEqual({ ok: false, reason: "${reason}" })`, "})", ""])
  const tests = [
    head("test/ledger/refund.test.ts", ["index a1b2c3d..d4e5f6a 100644"]),
    hunk(1, 1, [...kept(['import { expect, test } from "bun:test"']), ...removed(['import { amountOf } from "../../src/ledger/amounts"']), ...added(['import { Money } from "../../src/ledger/money"']), ...kept([""])]),
    hunk(40, 40, [...kept(['test("refunds a payment in full", async () => {', "  const payment = await paid(100_00, \"EUR\")"]), ...removed(["  await fullRefund(payment)"]), ...added(['  await fullRefund(payment, Money.of(100_00, "EUR"))']), ...kept(["})", ""]), ...added(cases), ...added(['test("two refunds at once cannot both pass", async () => {', "  const payment = await paid(100_00, \"EUR\")", '  const both = await Promise.all([moreThanLeftRefund(payment, Money.of(60_00, "EUR")), moreThanLeftRefund(payment, Money.of(60_00, "EUR"))])', "  expect(both.filter((verdict) => verdict.ok)).toHaveLength(1)", "})"])], 'test("refunds a payment in full"'),
    head("test/ledger/refund-rules.test.ts", ["new file mode 100644", "index 0000000..4b3a2c1"], "/dev/null"),
    hunk(0, 1, added(['import { expect, test } from "bun:test"', 'import * as rules from "../../src/ledger/refund-rules"', "", ...ruleTests])),
  ].join("\n")

  return { patch: `${patch}\n`, tests: `${tests}\n` }
}

/** A small change for any other task that has one. */
export function smallDiff(task: Task, paths: string[]): { patch: string; tests: string } {
  const file = paths[0] ?? "src/change.ts"
  const test = file.replace(/^src\//, "test/").replace(/\.ts$/, ".test.ts")
  const name = task.title.replace(/[^A-Za-z0-9 ]/g, "").split(" ").filter(Boolean).map((word, i) => (i ? word[0]!.toUpperCase() + word.slice(1).toLowerCase() : word.toLowerCase())).join("")
  return {
    patch: `${head(file, ["new file mode 100644", "index 0000000..1a2b3c4"], "/dev/null")}\n${hunk(0, 1, [`+// ${task.title}`, `+export function ${name}(input: Input): Result {`, "+  const checked = validate(input)", "+  if (!checked.ok) return checked", "+  return book(checked.value)", "+}"])}\n`,
    tests: `${head(test, ["new file mode 100644", "index 0000000..5d6e7f8"], "/dev/null")}\n${hunk(0, 1, ['+import { expect, test } from "bun:test"', "+", `+test("${task.title.toLowerCase()}", () => {`, `+  expect(${name}(sample).ok).toBe(true)`, "+})", "+", '+test("a repeated request books once", () => {', `+  ${name}(sample)`, `+  expect(${name}(sample)).toEqual(already())`, "+})"])}\n`,
  }
}

// ── A long thread ────────────────────────────────────────────────────────────

const THREAD: [kind: MessageKind, from: "worker" | "reviewer" | "director" | "architect", text: string][] = [
  ["kickoff", "architect", "Partial refunds are specified as one task. The rules live in their own file so each one can be read and tested alone: src/ledger/refund-rules.ts."],
  ["kickoff", "worker", "Starting with the tests. I will keep the change inside src/ledger/** and test/ledger/**."],
  ["progress", "worker", "Eight rules, eight tests. Each test names the sentence the merchant sees."],
  ["progress", "worker", "The tests fail for the right reason: `refundOf` does not exist yet."],
  ["finding", "reviewer", "Tests approved. One note for the code: `Money` must carry its currency, or the other-currency rule cannot be written."],
  ["progress", "worker", "Renamed src/ledger/amounts.ts to src/ledger/money.ts and gave `Money` a currency."],
  ["progress", "worker", "Code is up. The amount is kept in minor units end to end."],
  ["finding", "reviewer", "Sending this back. A refund larger than what is left is refused, but the test only covers the equal case."],
  ["progress", "worker", "Added the larger-than-left case and a refund of zero. Both are refused with a clear reason."],
  ["finding", "reviewer", "Closer. `refundOf` reads `payment.refunded` before the lock is taken. Two refunds that arrive together can both pass."],
  ["objection", "worker", "Taking the lock first changes the order in src/ledger/refund.ts for every caller. Is that inside this task?"],
  ["decision", "director", "It is inside the task. A refund that can book twice is the fault this task exists to prevent. Take the lock first."],
  ["progress", "worker", "Lock first, then reload, then check. Added a test with two refunds at once: exactly one passes."],
  ["progress", "worker", "The full check passes. 214 tests, 0 failures."],
  ["finding", "reviewer", "The lock is right. The old path in src/ledger/legacy-refund.ts is still imported by nothing. Remove it or say why it stays."],
  ["progress", "worker", "Removed src/ledger/legacy-refund.ts. Nothing imported it."],
  ["progress", "worker", "Updated docs/refunds.md with the eight rules and their sentences."],
  ["question", "worker", "The 180-day window is in the plan but not in the contract text I can see. Is 180 days right?"],
  ["decision", "director", "180 days is right. It matches the dispute window the bank gives us."],
  ["progress", "worker", "Kept 180 days and named the constant `REFUND_WINDOW_DAYS`."],
  ["finding", "reviewer", "Reading the diff again from the top. The rename shows as a rename, good."],
  ["finding", "reviewer", "`check()` returns \"there is no such rule\" for an unknown name. That is a programming fault, not a refusal. Throw instead?"],
  ["objection", "worker", "A throw inside the lock leaves it held until the timeout. I would rather return the verdict and log it."],
  ["decision", "director", "Return the verdict. A held lock on a payment is worse than an odd sentence in a log."],
  ["progress", "worker", "Left `check()` as it is and added a log line with the rule name."],
  ["progress", "worker", "Rebased on the journal change from T0-02.2. No conflicts."],
  ["progress", "worker", "The full check passes again. 221 tests, 0 failures."],
  ["finding", "reviewer", "The frozen-merchant rule reads `merchant.frozen` but the test builds the merchant by hand. Use the `frozenMerchant()` helper so the test breaks when the shape changes."],
  ["progress", "worker", "Switched to `frozenMerchant()` in test/ledger/refund.test.ts and test/ledger/refund-rules.test.ts."],
  ["progress", "reviewer", "Reading the last round now."],
]

export function longThread(ws: Id, task: Task, now: Millis): Message[] {
  const worker = task.agents[task.agents.length - 1] ?? "worker-1"
  const reviewer = task.agents.length > 1 ? task.agents[0]! : "reviewer-1"
  const people = { worker, reviewer, director: "director-1", architect: "architect-1" }
  const to = { worker: [] as Id[], reviewer: [worker], director: [worker], architect: [worker] }
  // Spread over three days, ending a few minutes ago.
  return THREAD.map(([kind, from, body], i) => ({
    id: `long-${i + 1}`,
    workstream: ws,
    thread: task.id,
    kind,
    author: people[from],
    to: to[from],
    body,
    evidence: [],
    at: now - (THREAD.length - i) * 2.4 * HOUR - 6 * MIN,
  }))
}

// ── A workstream with 300 tasks ──────────────────────────────────────────────

const AREAS = ["Receiving", "Putaway", "Picking", "Packing", "Shipping", "Returns", "Stock count", "Labels", "Carriers", "Billing"]
const WORK = ["Move the %s tables", "Backfill %s history", "Dual-write %s events", "Switch %s reads", "Remove the old %s code", "Alert on %s drift", "Load test %s", "Runbook for %s", "Dashboard for %s", "Permissions for %s"]
const NAMES = ["Alma", "Boris", "Cleo", "Dara", "Emil", "Fay", "Gus", "Hana", "Ivo", "Juno", "Kai", "Lior", "Mona", "Nico", "Oda", "Pia", "Rafi", "Suri", "Tove", "Ugo", "Vera", "Wim", "Xena", "Yara"]
const ROLE_OF = (i: number) => (i < 14 ? "worker" : i < 18 ? "senior" : i < 22 ? "reviewer" : i === 22 ? "architect" : "director")

export function buildBulk(ws: Id, now: Millis): { tasks: Task[]; agents: Agent[] } {
  const random = seeded(300)
  const seats = new Map<string, number>()
  const agents: Agent[] = NAMES.map((name, i) => {
    const role = ROLE_OF(i)
    const seat = (seats.get(role) ?? 0) + 1
    seats.set(role, seat)
    return { workstream: ws, id: `${role}-${seat}`, name, role, model: role === "worker" ? "haiku" : role === "director" ? "opus" : "sonnet", harness: "claude", state: "idle", activity: "", task: null, since: now - Math.floor(random() * 2 * DAY), done: Math.floor(random() * 30), refused: Math.floor(random() * 6) }
  })
  const workers = agents.filter((agent) => agent.role === "worker" || agent.role === "senior")
  const reviewers = agents.filter((agent) => agent.role === "reviewer")
  const free = [...workers]

  const statusOf = (i: number): TaskStatus => (i < 180 ? "done" : i < 194 ? "canceled" : i < 208 ? "in_review" : i < 226 ? "in_progress" : "todo")
  const SPAN: Record<TaskStatus, number> = { done: 30 * DAY, canceled: 12 * DAY, in_review: 8 * HOUR, in_progress: 3 * HOUR, todo: 9 * DAY }
  const tasks: Task[] = Array.from({ length: 300 }, (_, i) => {
    const status = statusOf(i)
    const area = AREAS[i % AREAS.length]!
    const holders: Id[] = []
    if (status === "in_progress" && free.length) holders.push(free.shift()!.id)
    else if (status === "done" || status === "in_review") holders.push(reviewers[i % reviewers.length]!.id, workers[i % workers.length]!.id)
    const blocked = status === "todo" && i % 9 === 0
    const waiting = status === "in_progress" && i % 9 === 4
    return {
      workstream: ws,
      id: `W${String(Math.floor(i / 10) + 1).padStart(2, "0")}-${String((i % 10) + 1).padStart(2, "0")}`,
      title: WORK[Math.floor(i / 10) % WORK.length]!.replace("%s", area.toLowerCase()),
      status,
      stage: status === "in_review" ? "review" : status === "in_progress" ? (i % 2 ? "code" : "tests") : blocked ? "blocked" : "",
      waiting,
      reason: blocked ? `Blocked by W${String(Math.floor(i / 10)).padStart(2, "0")}-${String((i % 10) + 1).padStart(2, "0")}` : waiting ? "Asked you about the cutover window" : status === "canceled" ? "Dropped: covered by an earlier task" : "",
      blockedBy: blocked ? [`W${String(Math.floor(i / 10)).padStart(2, "0")}-${String((i % 10) + 1).padStart(2, "0")}`] : [],
      agents: holders,
      cost: status === "todo" ? 0 : Number((0.1 + random() * 3).toFixed(2)),
      tokens: status === "todo" ? 0 : 40_000 + Math.floor(random() * 300_000),
      tries: status === "todo" ? 0 : 1 + Math.floor(random() * 3),
      updated: now - Math.floor(random() * SPAN[status]) - MIN,
    }
  })
  for (const task of tasks) {
    if (task.status !== "in_progress" && task.status !== "in_review") continue
    const holder = agents.find((agent) => agent.id === task.agents[0])
    if (!holder || holder.state !== "idle") continue
    Object.assign(holder, { state: task.waiting ? "waiting" : "working", task: task.id, activity: task.waiting ? "Has a question for you" : `${task.status === "in_review" ? "Reviewing the change" : task.stage === "tests" ? "Writing the tests" : "Writing the code"} for ${task.id}`, since: task.updated })
  }
  for (const agent of agents) {
    if (agent.state !== "idle") continue
    const done = tasks[Math.floor(random() * 180)]!
    Object.assign(agent, { task: done.id, activity: `${agent.role === "reviewer" ? "Approved" : "Merged"} ${done.id}` })
  }
  return { tasks, agents }
}

// ── Audit ────────────────────────────────────────────────────────────────────

const DESKTOP: AuditEntry["token"] = { id: "tok-1", label: "Desktop", role: "owner" }
const LAPTOP: AuditEntry["token"] = { id: "tok-5", label: "Robin's browser", role: "owner" }
const SAM: AuditEntry["token"] = { id: "tok-2", label: "Sam's browser", role: "member" }
const PHONE: AuditEntry["token"] = { id: "tok-4", label: "Phone", role: "member" }

const ACTS: [actor: string, via: AuditEntry["via"], token: AuditEntry["token"], from: string, action: string, target: string, detail: string][] = [
  ["Robin", "desktop", DESKTOP, "127.0.0.1", "attention.resolve", "att-0", "choice 30: 30 days"],
  ["Sam", "web", SAM, "100.64.0.7", "chat.send", "chat-3", "74 characters"],
  ["Robin", "desktop", DESKTOP, "127.0.0.1", "proposal.confirm", "prop-0", "pause, now confirmed"],
  ["Robin", "desktop", DESKTOP, "127.0.0.1", "proposal.confirm", "prop-0", "resume, now confirmed"],
  ["Robin", "web", LAPTOP, "100.64.0.2", "token.create", "tok-2", 'member token "Sam\'s browser" for Sam'],
  ["Phone", "web", PHONE, "100.64.0.9", "pair.claim", "tok-4", 'member token "Phone", paired by Robin'],
  ["Robin", "cli", null, "", "token.revoke", "tok-0", 'viewer token "Old laptop" of Kit'],
  ["Orchestrator", "orchestrator", null, "", "tool.propose_action", "chat-3", "pause"],
  ["system", "system", null, "", "service.start", "daychaind", "0.1.0-mock"],
]

export function auditTrail(now: Millis, count = 64): AuditEntry[] {
  return Array.from({ length: count }, (_, i) => {
    const [actor, via, token, from, action, target, detail] = ACTS[i % ACTS.length]!
    return { id: i + 1, at: now - (count - i) * 47 * MIN, actor, token, via, from, action, target, detail }
  })
}

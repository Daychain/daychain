// What agents made: changes, faults, proof, and trying out the finished product.

import type { Answer } from "../../contract"
import type { Input, Output } from "../../operations"
import type { At, MakeOwns, Port } from "../kit"
import { pause } from "../events"
import { isRefusal, refuse } from "../refuse"
import { count, quote, whole } from "../words"
import { openRemarks, settle } from "./remarks"
import { act, again, byEngine, could, goalOf, named, noteOf, personFor, read, taskOf, will } from "./shared"

const LOOK_MS = 3_000
/** An engine that is started again runs its checks again, so whoever waits for one waits that long. */
const SILENT_MS = 10 * 60_000

export const changeOwns: MakeOwns = kit => {
  const change = (port: Port, id: string, at: At): Promise<Output<"changes.get">> => port.read("changes.get", { project: port.id, change: id }, at.signal)
  /** Exactly the lines that were shown. Anything later needs a look of its own. */
  const same = async (port: Port, input: { change: string; seen: string }, at: At): Promise<Output<"changes.get">> => {
    const now = await change(port, input.change, at)
    if (now.seen !== input.seen) refuse("changed", "The change has other lines than those you saw.", { at: "seen", now })
    return now
  }
  const lines = (now: Output<"changes.get">): string => `${count(now.files.length, "file")}, ${now.files.reduce((n, file) => n + file.added, 0)} lines more and ${now.files.reduce((n, file) => n + file.removed, 0)} fewer: ${now.files.map(file => whole(file.path)).join(", ")}`
  /** What goes back to the maker: these words, and every remark on the change that nobody has settled yet. */
  const back = (input: Input<"changes.send_back">, at: At) => { const open = openRemarks(kit.store, kit.port(at).id, input.change); return { ids: open.ids, input: { ...input, text: [input.text, ...open.words.map(words => `- ${words}`)].join("\n"), notes: [...(input.notes ?? []), ...open.notes] } } }
  const yes = (name: "changes.approve" | "merges.approve", does: string) => ({
    async run(input: { project: string; change: string; seen: string; note?: string }, at: At) {
      const port = kit.port(at)
      await same(port, input, at)
      await act(port, name, input, at)
      return change(port, input.change, at)
    },
    async would(input: { project: string; change: string; seen: string; note?: string }, at: At) { const now = await same(kit.port(at), input, at); return will([`${does} ${now.id}, ${quote(now.title)}, exactly as it was shown.`, `It touches ${lines(now)}.${noteOf(input)}`]) },
    async decides(input: { project: string; change: string; seen: string }, at: At) { const port = kit.port(at); await same(port, input, at); return personFor(port, name, input, at) },
  })

  /** The list is as long as everything that was ever found, so it is read until the one is there. */
  async function finding(port: Port, id: string, at: At): Promise<Output<"findings.settle">> {
    for (let after: string | undefined; ;) {
      const some = await port.read("findings.list", { project: port.id, limit: 200, ...(after ? { after } : {}) }, at.signal), found = some.items.find(item => item.id === id)
      if (found) return found
      if (some.next === null) return refuse("not-found", `There is no finding ${quote(id, 40)}.`)
      after = some.next
    }
  }

  return {
    "changes.list": read(kit, "changes.list"), "changes.get": read(kit, "changes.get"), "changes.diff": read(kit, "changes.diff"),
    "changes.approve": yes("changes.approve", "Says yes to the change of"),
    "merges.approve": yes("merges.approve", "Says yes to merging the change of"),
    "changes.send_back": {
      async run(input, at) {
        const port = kit.port(at), { ids, input: all } = back(input, at)
        await same(port, input, at)
        await act(port, "changes.send_back", all, at)
        settle(kit.store, ids, at.now)
        return change(port, input.change, at)
      },
      async would(input, at) {
        const port = kit.port(at), now = await same(port, input, at), { ids, input: all } = back(input, at), before = ids.length
        await could(port, "changes.send_back", all, at)
        return will([`Sends the change of ${now.id}, ${quote(now.title)}, back to whoever makes it. Whoever judges it at that moment is stopped, and the new change is checked and judged again.`, `What goes with it: ${whole(input.text)}`, ...(input.notes ?? []).map(({ file, line, text }) => `On ${quote(file, 300)}, line ${line}: ${whole(text)}`), ...(before ? [`And ${count(before, "remark")} on the change that ${before === 1 ? "is" : "are"} still open.`] : [])])
      },
      spends: async () => ({ goals: 0, usd: null }),
      found: again(kit),
    },
    "changes.undo": {
      async run(input, at) {
        const port = kit.port(at), { id } = await act(port, "changes.undo", input, at), { goal } = await goalOf(port, id ?? refuse("broken", "The engine takes it back and did not say with which goal."), at.signal)
        return { data: goal, version: goal.version }
      },
      async would(input, at) {
        const port = kit.port(at), { task } = await taskOf(port, input.change, at.signal), says = await could(port, "changes.undo", input, at)
        return will([`Takes what ${task.id}, ${quote(task.title)}, brought out of the product again. A new change does it, which is checked and judged like any other, and the merge stays in the history.${noteOf(input)}`, ...(/planner/.test(says) ? ["Later work changed the same lines, so a planner looks at it first."] : [])], "It becomes a goal of its own, with the budget that is usual here.")
      },
      found: again(kit),
    },
    "findings.settle": {
      async run(input, at) { const port = kit.port(at); await finding(port, input.finding, at); await act(port, "findings.settle", input, at); return finding(port, input.finding, at) },
      async would(input, at) {
        const port = kit.port(at), found = await finding(port, input.finding, at)
        await could(port, "findings.settle", input, at)
        return will([`Says of ${found.id} that ${input.as === "fixed" ? "it is dealt with" : "it is no fault"}: ${whole(found.what)}`, `Where: ${whole(found.where)}${noteOf(input)}`,
          ...(found.severity === "minor" ? [] : [found.task ? `This approves nothing. When nothing else stands against the change of ${found.task}, it goes through the checks and the review again as it is.` : "When nothing else stands against the goal, it is done."])])
      },
      decides: byEngine(kit, "findings.settle"),
      found: again(kit),
    },
    "checks.run": {
      async run(input, at) {
        const port = kit.port(at), { says, id } = await act(port, "checks.run", input, at), run = id ?? refuse("broken", "The engine runs it and did not say under which name.")
        const job = kit.jobs.start("checks.run", { who: kit.who(at.caller), by: kit.actor(at.caller), project: port.id, says }, async work => {
          // The engine does it by itself. Stopping this only stops looking.
          for (let heard = kit.now(); ;) {
            work.signal.throwIfAborted()
            const now = await port.checked?.(run, work.signal).catch((error: unknown) => { if (isRefusal(error) && error.code === "engine-silent" && kit.now() - heard < SILENT_MS) return undefined; throw error })
            if (now === null) return refuse("gone", "The engine does not know this run any more.")
            if (now) {
              heard = kit.now()
              const { name, task, state, revision, change, output } = now
              if (now.ended !== null) return { says: `The check ${quote(name, 100)} ${state === "passed" ? "passed" : state === "failed" ? "did not pass" : "could not be run, which says nothing about the work"}.`, result: { check: name, task, passed: state === "broken" ? null : state === "passed", revision, change, output } }
              work.says(state === "running" ? "It runs." : "It waits until there is room.")
            }
            await pause(LOOK_MS, work.signal)
          }
        })
        return { data: job, job: job.id }
      },
      async would(input, at) {
        const port = kit.port(at), name = await named(port, at.signal)
        await could(port, "checks.run", input, at)
        return will(`Runs the check ${quote(input.check, 200)} of ${name} ${input.task ? `on the change of ${input.task}` : "on the branch as it is then"}, in a closed computer of its own. It changes nothing and approves nothing.`)
      },
      found: again(kit),
    },
    "findings.list": read(kit, "findings.list"), "proof.list": read(kit, "proof.list"), "proof.verify": read(kit, "proof.verify"),
    "proof.get": {
      async run(input, at) {
        const port = kit.port(at), found = await port.file?.(input.run, input.proof, at.signal) ?? refuse("not-built", "The engine of this project has no files of proof.")
        const file: Extract<Answer, { got: "file" }> = { got: "file", type: TYPES[found.proof.kind] ?? "application/octet-stream", bytes: found.proof.bytes, sha256: found.proof.sha256, fields: found.proof, body: found.body }
        return { data: found.proof, file }
      },
    },
    "validations.list": read(kit, "validations.list"),
    "validations.run": {
      async run(input, at) {
        const port = kit.port(at), { goal } = await goalOf(port, input.goal, at.signal), before = new Set((await port.read("validations.list", { ...input, limit: 200 }, at.signal)).items.map(run => run.id))
        if (goal.state !== "done" && goal.state !== "done_with_exceptions") refuse("not-now", `${goal.id} is not done: ${goal.state}.`, { now: goal })
        const { says } = await act(port, "validations.run", input, at)
        const job = kit.jobs.start("validations.run", { who: kit.who(at.caller), by: kit.actor(at.caller), project: port.id, says }, async work => {
          // The engine does it by itself. Stopping this only stops looking.
          for (;;) {
            await pause(LOOK_MS, work.signal)
            work.signal.throwIfAborted()
            const { items } = await port.read("validations.list", { ...input, limit: 5 }, work.signal), done = items.find(run => !before.has(run.id))
            if (done) return { says: `${done.verdicts.filter(verdict => verdict.result === "pass").length} of ${done.verdicts.length} agreed behaviours were shown.`, result: done }
            const { goal: now } = await goalOf(port, input.goal, work.signal)
            if (now.state !== "validating") return { says: `The check ended without a result. The goal is now: ${now.state}.`, result: null }
          }
        })
        return { data: job, job: job.id }
      },
      async would(input, at) {
        const { goal, contract } = await goalOf(kit.port(at), input.goal, at.signal)
        if (goal.state !== "done" && goal.state !== "done_with_exceptions") refuse("not-now", `${goal.id} is not done: ${goal.state}.`, { now: goal })
        return will(`Checks the ${count(contract?.assertions.length ?? 0, "agreed behaviour")} of goal ${goal.id}, ${quote(goal.title)}, again in the product as it is now.`, "The check costs money of this goal.")
      },
      spends: async () => ({ goals: 0, usd: null }),
    },
  }
}
/** What a browser may show of it. Everything goes out as a download all the same. */
const TYPES: Record<string, string> = { screenshot: "image/png", video: "video/webm", trace: "application/zip", network: "application/json", command: "text/plain; charset=utf-8", http: "text/plain; charset=utf-8", log: "text/plain; charset=utf-8" }

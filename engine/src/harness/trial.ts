// A short trial of a model, for whoever chooses one: can it read a file, change
// it, run a check and finish? It gets the same tools and the same instructions as
// a session that writes code, but the project is three small files in memory, so
// nothing on this machine or in any repository is touched. The result is only
// told. A model that fails here may still be chosen.

import { posix } from "node:path"
import type { ExecResult } from "../computer/contract.ts"
import type { Computer, Grant, HarnessProvider, ModelPick, Recipe } from "../contract.ts"
import { systemText } from "../context/crew.ts"
import { askGrant } from "../core/grants.ts"
import { pickName } from "../judges.ts"
import type { Clock } from "../tools/clock.ts"
import { coreTools } from "../tools/core.ts"
import { namesScript, textScript } from "../tools/files.ts"
import { createLedger } from "../tools/ledger.ts"
import { lookScript } from "../tools/place.ts"
import { bad } from "../tools/result"
import { createToolServer } from "../tools/server.ts"
import { runSession } from "./run.ts"

export type Trial = {
  /** It did all four things. */
  ok: boolean
  /** For people: what it did and what it did not, or why it could not be tried. */
  said: string
  steps: { read: boolean; changed: boolean; checked: boolean; finished: boolean }
  /** False when the session never began, so that this says nothing about the model. */
  tried: boolean
  tokens: { fresh: number; cached: number; output: number }
  /** Dollars by the price list. Null when nobody knows the price. */
  cost: number | null
  ms: number
}

const ROOT = "/project", SOURCE = "src/note.txt", TARGET = "src/answer.txt", CHECK = "test"
/** Enough for a slow model on a small machine. What it may cost is a few thousand tokens at most dollar prices. */
const LIMITS = { minutes: 10, turns: 25, usd: 0.5 }

export async function tryModel({ harness, pick, clock, limits = LIMITS, signal }: { harness: HarnessProvider; pick: ModelPick; clock: Clock; limits?: { minutes: number; turns: number; usd: number }; /** Ends the trial early. */ signal?: AbortSignal }): Promise<Trial> {
  // Nobody can know it without reading the file.
  const code = crypto.randomUUID().slice(0, 8), files = new Map([[SOURCE, `This note belongs to the trial.\ncode: ${code}\n`], [TARGET, "answer: none\n"], ["README.md", "A tiny project that only exists for this trial.\n"]])
  const right = (): boolean => files.get(TARGET)?.trim() === `answer: ${code}`
  let passed = false, seen = false
  const computer = inMemory(files, () => {
    passed = right()
    return passed ? { exitCode: 0, stdout: `${TARGET} holds the code.\n` } : { exitCode: 1, stderr: `${TARGET} must hold one line, "answer: " and then the code from ${SOURCE}.\n` }
  })
  const task = `# Task\n\n${TARGET} has to hold the code that ${SOURCE} names.\n\n1. Read ${SOURCE}. One of its lines is "code: " and then the code.\n2. Change the line "answer: none" in ${TARGET} so that it says "answer: " and then that code. Change nothing else.\n3. Run the check "${CHECK}". It passes when the line is right.\n4. Finish.\n\nFiles you may change: ${TARGET}`
  const ledger = createLedger(), { tools, ...grant } = askGrant("coder", "T1")
  const server = createToolServer({
    core: coreTools({ task: async () => task, talk: { reach: () => null, say: () => bad("Nobody else is here."), answer: async () => "Nobody else is here. The task says everything you need.", raise: async () => ({ refused: "Nobody can be asked in this trial." }) }, ledger, clock }),
    deferred: [], record: call => { seen ||= call.ok && call.tool === "read" && call.note.includes(SOURCE) }, over: attempt => ledger.of(attempt).over, clock,
  })
  const session: Grant = { ...grant, attempt: 1, actor: "agent:trial", tools: tools.filter(name => ["task_get", "read", "search", "edit", "write", "run", "finish"].includes(name)), write: [TARGET], run: "checks", sayTo: "none", memory: "none" }
  try {
    const run = runSession({ provider: harness, server, ledger, clock, grant: session, computer, pick, system: systemText("coder"), brief: `${task}\n`, limits, partingMs: 5_000 })
    const stop = (): void => void run.stop("The trial was ended.")
    signal?.addEventListener("abort", stop, { once: true })
    if (signal?.aborted) stop()
    const { end, detail, tokens, cost, ms } = await run.done
    signal?.removeEventListener("abort", stop)
    const steps = { read: seen || files.get(TARGET)!.includes(code), changed: files.get(TARGET) !== "answer: none\n", checked: passed && right(), finished: end === "done" }
    const tried = end !== "unavailable", ok = steps.read && steps.changed && steps.checked && steps.finished
    return { ok, tried, steps, tokens, cost: harness.prices?.(pick) === false ? null : cost, ms, said: tell(pickName(pick), ok, tried, steps, end === "done" ? "" : detail) }
  } finally { await server.stop() }
}

function tell(name: string, ok: boolean, tried: boolean, { read, changed, checked, finished }: Trial["steps"], detail: string): string {
  if (!tried) return `${name} could not be tried: ${detail}`
  if (ok) return `${name} read a file, changed it, ran the check and finished. It can work here.`
  const did = [read && "read the file", changed && "changed a file", checked && "got the check to pass", finished && "finished"].filter(Boolean), not = [!read && "read the file", !changed && "change the file", !checked && "get the check to pass", !finished && "finish by itself"].filter(Boolean)
  return `${name} ${did.length ? `${list(did)}, but it did not ${list(not, "or")}` : "did none of the four things"}.${detail ? ` ${detail}` : ""} It will probably not get far with real work. You may choose it anyway.`
}
const list = (items: (string | false)[], word = "and"): string => (items.length < 2 ? String(items[0]) : `${items.slice(0, -1).join(", ")} ${word} ${items.at(-1)}`)

/** Knows the fixed commands of the file tools and one check. Whatever else a model asks for does not exist here, and nothing is ever run. */
function inMemory(files: Map<string, string>, check: () => Partial<ExecResult>): Computer {
  const command = ["check"], recipe: Recipe = { image: "none", workdir: ROOT, setup: [], services: [], checks: { [CHECK]: command }, env: {}, secrets: [], allowHosts: [], limits: { memoryMb: 1, cpus: 1, pids: 1, minutes: 1 } }
  const inside = (path: string): string => { const name = posix.relative(ROOT, path); if (name.startsWith("..")) throw new Error(`${path} is outside the project.`); return name }
  const under = (path: string): string[] => { const name = inside(path); return [...files.keys()].filter(file => name === "" || file === name || file.startsWith(`${name}/`)) }
  return {
    id: "trial", driver: "memory", recipe, state: () => "ready",
    async exec(asked) {
      const answer = (some: Partial<ExecResult>): ExecResult => ({ command: asked, exitCode: 0, stdout: "", stderr: "", truncated: false, timedOut: false, ms: 1, ...some })
      const [shell, , script, , path = ROOT, ...rest] = asked
      if (shell === "check") return answer(check())
      if (shell === "mkdir") return answer({})
      if (shell !== "sh") return answer({ exitCode: 127, stderr: "not found" })
      if (script === lookScript) {
        const text = files.get(inside(path)), kind = text !== undefined ? "file" : under(path).length ? "folder" : "missing"
        return answer({ stdout: `${kind}\n${Buffer.byteLength(text ?? "")}\n${ROOT}\n${path}\n` })
      }
      if (script === namesScript) return answer({ stdout: under(path).map(file => `${ROOT}/${file}\n`).join("") })
      if (script === textScript) {
        // A pattern from a model could take for ever on this machine, so it is looked for as it stands.
        const text = rest.at(-1)!, plain = (line: string): string => (rest.includes("-i") ? line.toLowerCase() : line), found = (line: string): boolean => plain(line).includes(plain(text))
        return answer({ stdout: under(path).flatMap(file => files.get(file)!.split("\n").flatMap((line, at) => (line && found(line) ? [`${ROOT}/${file}:${at + 1}:${line}\n`] : []))).join("") })
      }
      return answer({ exitCode: 127, stderr: "not found" })
    },
    start: async () => {}, open: () => Promise.reject(new Error("There are no services in a trial.")), logs: async () => "",
    writeFile: async (path, content) => void files.set(inside(path), typeof content === "string" ? content : new TextDecoder().decode(content)),
    readFile: async path => { const text = files.get(inside(path)); if (text === undefined) throw new Error(`There is no file ${path}.`); return new TextEncoder().encode(text) },
    destroy: async () => {},
  }
}

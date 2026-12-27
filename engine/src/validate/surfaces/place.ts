// A fresh, empty place in the computer for one check, beside the project and
// with nothing above it. The tester runs, writes and reads there. The script
// that does it inside the computer follows every link before it believes a path.

import { createHash, randomBytes } from "node:crypto"
import type { Computer } from "../../computer/contract.ts"
import script from "./inside-place.pl" with { type: "text" }
import { type Text, weighed } from "./output.ts"
import { within } from "./surface.ts"

/** What a command may take. A person at a terminal gives up at some point too. */
export const commandSeconds = 60
/** For whatever the script itself cannot end. */
const spareMs = 15_000
const lookMs = 20_000
/** Longer than any check. What runs the commands is told to end before that. */
const stayMs = 3_600_000
const arriveSeconds = 20
/** What the script keeps of each stream. */
export const mostBytes = 4 * 1024 ** 2
/** The most of a file that is read, because all of it is in memory then. */
export const mostFileBytes = 32 * 1024 ** 2
/** What a computer puts in the place of its secrets, so that a text is no longer what it was inside. */
const hidden = "[hidden]"

/** `own` says how many of the words belong to the product's command and were not chosen by the tester. */
export type Program = { words: string[]; own: number }

export const outputs = ["shown", "terminal", "full_disk", "closed_reader", "slow_reader", "not_writable"] as const
/** `closed`: nobody may read it, write it or go into it. */
export const changes = ["gone", "closed", "read_only", "normal", "runnable"] as const
export type Order = {
  programs: Program[]
  /** Inside the place, or null for the folder the product lies in. */
  folder: string | null
  settings: string[]
  input: string | undefined
  output: (typeof outputs)[number] | { file: string }
  /** Seconds until Ctrl-C is pressed, or null. */
  interrupt: number | null
}

export type Ran = {
  folder: string
  /** How each program ended: "exit 0" or "signal 13", or "missing" and why when it could not be started. */
  ends: string[]
  late: boolean
  /** Whether Ctrl-C and Ctrl-D were pressed. */
  pressed: boolean
  closed: boolean
  /** Something it had left behind was still printing when the reading stopped. */
  busy: boolean
  /** Null when what it printed went somewhere else. */
  out: Text | null
  err: Text
  /** What the computer had to do meanwhile, for example that memory ran out. */
  notes: string
  /** What earlier commands had left running is gone, because whoever runs the commands was ended. */
  anew: boolean
  ms: number
}
/** `lost`: nobody knows how it would have ended, or what it really printed. */
export type Outcome = { ran: Ran } | { refused: string } | { lost: string; notes: string; timedOut: boolean; ms: number }

export type Seen = { kind: "file"; path: string; bytes: number } | { kind: "folder"; path: string; entries: { name: string; bytes: number | null }[] } | { kind: "link"; to: string } | { kind: "nothing" | "outside" | "closed" | "other" }

export type Place = {
  /** Its full path. Made when it is first asked for. */
  root(): Promise<string>
  run(order: Order): Promise<Outcome>
  look(path: string): Promise<Seen>
  read(file: { path: string; bytes: number }): Promise<Text>
  write(path: string, content: string): Promise<{ path: string } | { refused: string }>
  change(path: string, to: (typeof changes)[number]): Promise<{ path: string } | { refused: string }>
  remove(): Promise<void>
}

export function openPlace(computer: Computer): Place {
  const name = `/tmp/try-${randomBytes(4).toString("hex")}`
  const kept = `${name}.kept`
  let made: Promise<string> | null = null

  const ask = async (words: string[], stdin?: string, timeoutMs = lookMs) => {
    const result = await computer.exec(["perl", "-e", script, ...words], { timeoutMs, ...(stdin === undefined ? {} : { stdin }) })
    const answer = result.exitCode === 0 && result.stdout.endsWith("\0") ? result.stdout.slice(0, -1).split("\0") : null
    return { answer, result }
  }
  const told = async (words: string[]): Promise<string[]> => {
    const { answer, result } = await ask(words)
    if (answer === null) throw new Error(result.stderr.trim().split("\n")[0] || "The computer did not answer.")
    return answer
  }
  const root = (): Promise<string> =>
    (made ??= told(["make", name, kept]).then(([kind, path = ""]) => {
      if (kind !== "made") throw new Error(path)
      return path
    }))

  /** Whoever runs the commands inside. It stays, so that what a command leaves running is still there for the next one. */
  let staying: { over: boolean; done: Promise<unknown> } | null = null
  const stay = (): void => {
    const one = { over: false, done: Promise.resolve() as Promise<unknown> }
    one.done = computer.exec(["perl", "-e", script, "stay", name, kept], { timeoutMs: stayMs }).catch(() => {}).finally(() => (one.over = true))
    staying = one
  }
  const isOver = (ms: number) => Promise.race([staying?.done, Bun.sleep(ms)])

  /** What was kept of a stream, or null when that is not what the script put there. */
  const stream = async (which: "out" | "err", [bytes, lineEnds, ended, start, whole]: string[]): Promise<Text | null> => {
    // Whatever the product put there instead may never come to an end.
    const content = bytes === "0" ? new Uint8Array() : await within(lookMs, computer.readFile(`${kept}/${which}`, 2 * mostBytes)).catch(() => null)
    if (content === null || (sha256(content) !== start && !hides(content))) return null
    return { content, whole: Number(bytes) <= mostBytes, bytes: Number(bytes), lines: Number(lineEnds) + (ended === "1" ? 0 : 1), ended: ended === "1", sha256: whole! }
  }
  const hides = (content: Uint8Array): boolean => computer.recipe.secrets.length > 0 && Buffer.from(content).includes(hidden)

  return {
    root,
    async run({ programs, folder, settings, input, output, interrupt }) {
      await root()
      const order = [
        computer.recipe.workdir, folder ?? "",
        ...(typeof output === "object" ? ["file", output.file] : [output, ""]), String(interrupt ?? 0), String(commandSeconds),
        String(settings.length), ...settings,
        ...programs.flatMap(({ own, words }) => [String(own), String(words.length), ...words]),
      ]
      const before = staying !== null
      let anew = false
      for (;;) {
        const fresh = staying === null || staying.over
        if (fresh) stay()
        anew ||= fresh && before
        const { answer, result } = await ask(["run", name, kept, String(fresh ? arriveSeconds : 0), ...order], input, commandSeconds * 1000 + spareMs + (fresh ? arriveSeconds * 1000 : 0))
        if (answer?.[0] === "nobody") {
          if (fresh) throw new Error("Nothing can be run in this computer.")
          await isOver(lookMs)
          staying!.over = true
          continue
        }
        if (answer?.[0] === "refused" && answer.length === 2) return { refused: answer[1]! }
        const notes = result.stderr.trim()
        const lost = (why: string): Outcome => ({ lost: why, notes, timedOut: result.timedOut, ms: result.ms })
        if (answer === null) return lost("")
        const said = readAnswer(answer, programs.length)
        if (said === null) return lost("Something else wrote into the answer about it.")
        const out = said.out === null ? null : await stream("out", said.out)
        const err = await stream("err", said.err)
        if (err === null || (out === null && said.out !== null)) return lost("What it printed was changed before it could be kept.")
        return { ran: { ...said, out, err, notes, anew, ms: result.ms } }
      }
    },
    async look(path) {
      await root()
      const [kind, at = "", ...rest] = await told(["look", name, path])
      if (kind === "file") return { kind, path: at, bytes: Number(rest[0]) }
      if (kind === "folder") return { kind, path: at, entries: rest.flatMap((entry, index) => (index % 2 === 0 ? [{ name: entry, bytes: rest[index + 1] === "" ? null : Number(rest[index + 1]) }] : [])) }
      if (kind === "link") return { kind, to: at }
      return { kind: kind === "nothing" || kind === "closed" || kind === "other" ? kind : "outside" }
    },
    async read({ path, bytes }) {
      const whole = bytes <= mostFileBytes
      const content = whole ? await computer.readFile(path, 2 * mostFileBytes) : new Uint8Array()
      if (whole && !hides(content)) return weighed(content)
      const [kind, size = "", lineEnds, ended, , sum = ""] = await told(["weigh", name, path])
      if (kind !== "weight") throw new Error(size)
      return { content, whole, bytes: Number(size), lines: Number(lineEnds) + (ended === "1" ? 0 : 1), ended: ended === "1", sha256: sum }
    },
    async write(path, content) {
      await root()
      const [kind, at = ""] = await told(["spot", name, path])
      if (kind !== "spot") return { refused: at }
      await computer.writeFile(at, content)
      return { path: at }
    },
    async change(path, to) {
      await root()
      const [kind, at = ""] = await told(["change", name, path, to])
      return kind === "changed" ? { path: at } : { refused: at }
    },
    async remove() {
      if (made === null) return
      if (staying !== null && !staying.over) {
        await ask(["end", name, kept])
        await isOver(lookMs)
      }
      await ask(["remove", name, kept])
    },
  }
}

const sha256 = (content: Uint8Array): string => createHash("sha256").update(content).digest("hex")

/** The product could write into the answer too. So it counts only when it is exactly one, with one end for every program. */
function readAnswer(answer: string[], programs: number) {
  const [kind, folder = "", late = "", pressed = "", closed = "", busy = "", ...rest] = answer
  const [out, err, ends] = [rest.slice(0, 5), rest.slice(5, 10), rest.slice(10)]
  const sums = (of: string[]): boolean => /^\d+ \d+ [01] [0-9a-f]{64} [0-9a-f]{64}$/.test(of.join(" "))
  const right = kind === "ran" && /^[01]{4}$/.test(late + pressed + closed + busy) && (sums(out) || out.every((field) => field === "")) && sums(err) && ends.length === programs && ends.every((end) => /^(exit \d+|signal \d+|missing .+)$/.test(end))
  return right ? { folder, late: late === "1", pressed: pressed === "1", closed: closed === "1", busy: busy === "1", out: out[0] === "" ? null : out, err, ends } : null
}

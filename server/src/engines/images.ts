// The container engine as the service needs it: whether it runs, how much memory it has, and whether the image of a computer is there. An image is
// only fetched when an owner has said yes to it by name, which is part of what approves a factory. An engine never fetches one itself.

import { containerDriver } from "../../../engine/src/computer/container"
import { memoryLimiter } from "../../../engine/src/computer/limiter"

export type Images = {
  /** Whether sealed computers can run here, and a sentence. Looked at again after a moment. */
  runs(): Promise<{ ok: boolean; reason: string }>
  /** Null: it cannot be asked, or does not answer within some seconds. */
  has(image: string, signal?: AbortSignal): Promise<boolean | null>
  /** Fetches it, one at a time. Throws a sentence. */
  fetch(image: string, signal: AbortSignal): Promise<void>
  /** Memory of the container engine in MB. Null: it does not say. */
  memoryMb(): Promise<number | null>
}
/** Docker answers what it has at once, or something is wrong with it. An engine waits for this. */
const ANSWER_MS = 8_000
const KNOWN_MS = 15_000, FETCH_MS = 60 * 60_000

export function dockerImages({ env, now = Date.now, command = "docker", answerMs = ANSWER_MS }: { env: () => Record<string, string>; now?: () => number; command?: string; answerMs?: number }): Images {
  let known: { at: number; answer: Promise<{ ok: boolean; reason: string }> } | null = null, last: Promise<unknown> = Promise.resolve()

  async function ask(args: string[], ms: number, signal?: AbortSignal): Promise<{ code: number | null; out: string; err: string }> {
    try {
      const child = Bun.spawn([command, ...args], { cwd: "/", env: env(), stdin: "ignore", stdout: "pipe", stderr: "pipe", timeout: ms, killSignal: "SIGKILL", ...(signal ? { signal } : {}) })
      const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited])
      return { code, out: out.trim(), err: err.trim() }
    } catch (error) { return { code: null, out: "", err: (error as Error).message } }
  }
  const images: Images = {
    runs() {
      if (!known || now() - known.at > KNOWN_MS) known = { at: now(), answer: containerDriver(memoryLimiter(0)).probe().catch((error: Error) => ({ ok: false, reason: error.message })) }
      return known.answer
    },
    async has(image, signal) {
      const { code, err } = await ask(["image", "inspect", "--format", "{{.Id}}", image], answerMs, signal)
      return code === 0 ? true : code !== null && /no such (image|object)/i.test(err) ? false : null
    },
    async fetch(image, signal) {
      if (image.startsWith("-")) throw new Error(`${image} is not the name of an image.`)
      const mine = last.then(async () => {
        signal.throwIfAborted()
        if (await images.has(image, signal)) return
        const { code, err } = await ask(["pull", "--quiet", image], FETCH_MS, signal)
        if (code !== 0) throw new Error(signal.aborted ? "It was stopped." : `The computer image ${image} could not be fetched: ${err.split("\n").at(-1)?.slice(0, 300) || "Docker did not say why"}`)
      })
      last = mine.catch(() => {})
      return mine
    },
    async memoryMb() {
      const { code, out } = await ask(["info", "--format", "{{.MemTotal}}"], 20_000), bytes = Number(out)
      return code === 0 && bytes > 0 ? Math.floor(bytes / 1024 / 1024) : null
    },
  }
  return images
}

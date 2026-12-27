// The process of one engine. The service starts itself again with the word "engine" and talks to it over standard input: one line of JSON with the
// keys that the approved factory uses and the way to its connectors, and another line when one of them changes. So no key is in the arguments, in
// the environment, which others on this machine could read, or in a file. When standard input ends, the service is gone, and the engine stops in
// good order: nothing is left behind that nobody watches.

import { exitCodeOf, main } from "../../../engine/bin/engine"

/** The first line has to come soon, because the service writes it at once. */
const WAIT_MS = 20_000
/** An engine whose service is gone may take this long to put its work away. */
const ALONE_MS = 120_000

type Extend = Parameters<typeof main>[3]

/** `more` adds model programs, for tests and demonstrations. */
export async function engineProcess(args: string[], more?: Parameters<typeof main>[2]): Promise<number> {
  const env: Record<string, string | undefined> = { ...process.env }, first = Promise.withResolvers<void>()
  let told = false, extend: Extend
  const given = new Set<string>(), tell = (): void => { told = true }
  process.on("SIGTERM", tell)

  /** The engine looks a key up each time it uses it, so a new one counts from the next use. */
  const take = (line: string): void => {
    const { keys, extend: way } = JSON.parse(line) as { keys: Record<string, string>; extend?: Extend | null }
    extend = way ?? undefined
    for (const name of given) if (!Object.hasOwn(keys, name)) delete env[name]
    given.clear()
    for (const [name, value] of Object.entries(keys)) { env[name] = value; given.add(name) }
    first.resolve()
  }
  void (async () => {
    let left = ""
    const decoder = new TextDecoder()
    for await (const part of Bun.stdin.stream()) {
      left += decoder.decode(part, { stream: true })
      for (let end = left.indexOf("\n"); end >= 0; end = left.indexOf("\n")) { take(left.slice(0, end)); left = left.slice(end + 1) }
    }
  })().catch(() => { console.error("The service sent something that is no list of keys.") }).finally(() => {
    first.reject(new Error("The service ended before it gave the keys."))
    if (told) return
    setTimeout(() => process.exit(1), ALONE_MS).unref()
    process.kill(process.pid, "SIGTERM")
  })

  const late = setTimeout(() => first.reject(new Error("The service did not give the keys.")), WAIT_MS)
  try {
    await first.promise
    clearTimeout(late)
    return await main(args, env, more, extend)
  } catch (error) {
    clearTimeout(late)
    console.error((error as Error).message)
    return exitCodeOf(error)
  }
}

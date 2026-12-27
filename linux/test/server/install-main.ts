// Installs on a stand-in server, and dies the moment it has changed `last` things. Without a number it finishes.
import { install } from "../../src/install"
import { context } from "./context"
import { finished, standIn } from "./stand-in"

const [root = "", last = "0", ...options] = process.argv.slice(2), server = standIn(root)
let changed = 0
const dieAt = (): void => { if (++changed === Number(last)) process.kill(process.pid, "SIGKILL") }
// Before and after everything that changes something, on the server and in the service.
for (const name of ["change", "write", "copy", "link"] as const) {
  const real = server[name] as (...args: never[]) => unknown
  Object.assign(server, { [name]: (...args: never[]) => { dieAt(); const out = real(...args); if (out instanceof Promise) return out.then((said: unknown) => { dieAt(); return said }); dieAt(); return out } })
}
const real = globalThis.fetch
globalThis.fetch = Object.assign(async (...args: Parameters<typeof real>) => { const post = args[1]?.method === "POST"; if (post) dieAt(); const answer = await real(...args); if (post) dieAt(); return answer }, real)

const { factory, ...others } = Object.fromEntries(options.map((one) => one.split("=", 2) as [string, string]))
const { code = 0, data } = await install(() => server, () => finished(root)).run(context({ yes: true, json: true, options: others, ...(factory ? { factory } : {}) }))
console.log(JSON.stringify({ changed, ...data }))
process.exit(code)

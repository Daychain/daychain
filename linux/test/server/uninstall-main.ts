// Takes a factory off a stand-in server, and dies the moment it has changed `last` things. Without a number it finishes.
import { uninstall } from "../../src/uninstall"
import { context } from "./context"
import { standIn } from "./stand-in"

const [root = "", last = "0", data = "keep"] = process.argv.slice(2), server = standIn(root)
let changed = 0
const dieAt = (): void => { if (++changed === Number(last)) process.kill(process.pid, "SIGKILL") }
// Before and after everything that changes something.
for (const name of ["change", "write"] as const) {
  const real = server[name] as (...args: never[]) => unknown
  Object.assign(server, { [name]: (...args: never[]) => { dieAt(); const out = real(...args); if (out instanceof Promise) return out.then((said: unknown) => { dieAt(); return said }); dieAt(); return out } })
}

const given = data === "delete" ? { typed: "main", options: { "delete-data": true } } : {}
const { code = 0, data: said } = await uninstall(() => server).run(context({ yes: true, ...given }))
console.log(JSON.stringify({ changed, ...said }))
process.exit(code)

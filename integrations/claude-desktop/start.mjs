// Starts Daychain's own command for Claude Desktop and passes the two pipes on. Nothing else is in this file and nothing is downloaded.
// Claude Desktop starts programs with a short search path, so the usual places are looked at as well.

import { spawn } from "node:child_process"
import { accessSync, constants } from "node:fs"
import { homedir } from "node:os"
import { delimiter, isAbsolute, join } from "node:path"

const given = process.argv[2], home = homedir()
const places = [...(process.env.PATH ?? "").split(delimiter).filter(isAbsolute), "/opt/homebrew/bin", "/usr/local/bin", join(home, ".local/bin"), "/Applications/Daychain.app/Contents/MacOS", join(home, "Applications/Daychain.app/Contents/MacOS")]
const works = file => { try { accessSync(file, constants.X_OK); return true } catch { return false } }
const command = [...(given && isAbsolute(given) ? [given] : []), ...places.map(place => join(place, "daychain"))].find(works)

if (!command) {
  console.error("Daychain was not found on this computer. Install it, then switch this extension off and on again.")
  process.exit(1)
}
const child = spawn(command, ["mcp", "--as", "claude-desktop"], { stdio: "inherit" })
child.on("error", error => { console.error(`Daychain could not be started: ${error.message}`); process.exit(1) })
child.on("exit", (code, signal) => process.exit(signal ? 1 : code ?? 0))
for (const signal of ["SIGTERM", "SIGINT", "SIGHUP"]) process.on(signal, () => child.kill(signal))

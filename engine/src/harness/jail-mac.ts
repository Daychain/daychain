// The fence on macOS: the system's own sandbox, with a profile per session.

import { existsSync } from "node:fs"
import { homedir } from "node:os"
import type { Fence } from "./jail.ts"

const tool = "/usr/bin/sandbox-exec"

/** What has to stand before a command so that it runs inside the fence. */
export function macFence({ dir, own, program, model, tools }: Fence): string[] {
  if (!existsSync(tool)) throw new Error(`${tool} is missing, so the program cannot be kept away from the files on this machine.`)
  const text = (value: string) => JSON.stringify(value)
  const folders = (values: string[]) => values.map((value) => `(subpath ${text(value)})`).join(" ")
  const mine = own.map((value) => `(prefix ${text(value)})`).join(" ")
  // Whatever else is served on this machine, such as a database or another project, is not for it.
  const here = [tools, model.local ? model.port : null].filter((port) => port !== null).map((port) => ` (remote ip "localhost:${port}")`).join("")
  // Of the sockets that are files only the one that looks up names: Docker's and the engine's own are such sockets too.
  return [
    tool,
    "-p",
    `(version 1)
(allow default)
(deny file-read-data ${folders(["/Users", "/Volumes", homedir()])})
(allow file-read-data ${folders([dir, ...program])} ${mine})
(deny file-write*)
(allow file-write* ${folders([dir])} ${mine} (literal "/dev/null") (literal "/dev/tty") (literal "/dev/dtracehelper"))
(deny network-outbound)
(allow network-outbound (remote unix-socket (path-literal "/private/var/run/mDNSResponder"))${here}${model.local ? "" : ` (remote ip "*:${model.port}")`})
(deny network-bind)
(allow network-bind (local ip "localhost:*"))`,
  ]
}

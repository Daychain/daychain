// A private socket: a file through which programs of this computer reach the service. Who may open it is decided by the rights of the file and of its folder.
// It is made under a name of its own, gets its rights there, and is then moved into place, so that nobody ever finds one with wider rights.

import { chmodSync, lstatSync, mkdirSync, renameSync, rmSync, statSync } from "node:fs"
import { connect } from "node:net"
import { basename, dirname, join } from "node:path"
import { randomBytes } from "node:crypto"
import { MOST_BYTES } from "../http/read"

type Fetch = (request: Request, server: ReturnType<typeof Bun.serve>) => Promise<Response>
export type Socket = { path: string; close(): Promise<void> }

/** The system has room for so many bytes in the address of a socket: 104 on a Mac, 108 on Linux, one of them for the end. */
const PATH_MOST = process.platform === "darwin" ? 103 : 107

/** Whether a program listens there. A file that is left over from one that was ended gives no answer. */
const answers = (path: string): Promise<boolean> =>
  new Promise(done => {
    const line = connect(path), end = (is: boolean) => { line.destroy(); done(is) }
    line.once("connect", () => end(true)).once("error", (error: NodeJS.ErrnoException) => end(error.code === "EAGAIN" || error.code === "EACCES"))
    line.setTimeout(2_000, () => end(true))
  })

export async function openSocket(path: string, mode: 0o600 | 0o660, fetch: Fetch): Promise<Socket> {
  const folder = dirname(path), fresh = join(folder, `.${randomBytes(4).toString("hex")}`)
  // The longer of the two names has to fit.
  if (Buffer.byteLength(path) > PATH_MOST || Buffer.byteLength(fresh) > PATH_MOST) throw new Error(`The path of the socket is too long for this system (at most ${PATH_MOST} bytes): ${path}`)
  mkdirSync(folder, { recursive: true, mode: 0o700 })
  if ((statSync(folder).mode & 0o022) !== 0 && (statSync(folder).mode & 0o1000) === 0) throw new Error(`Others can write in ${folder}, so somebody could put a socket of their own there. Take that right away from the folder.`)
  const found = lstatSync(path, { throwIfNoEntry: false })
  if (found && !found.isSocket()) throw new Error(`${path} is there already and is no socket. Move it away, or choose another place for "${basename(path)}".`)
  if (found && (await answers(path))) throw new Error(`Another service answers at ${path} already.`)

  // Nobody else gets in between, because the file is made with the narrow rights and not narrowed afterwards. Nothing waits between the two lines.
  const before = process.umask(0o177)
  let server: ReturnType<typeof Bun.serve>
  try {
    server = Bun.serve({ unix: fresh, idleTimeout: 0, maxRequestBodySize: MOST_BYTES, fetch: (request, server) => fetch(request, server as ReturnType<typeof Bun.serve>) } as Parameters<typeof Bun.serve>[0])
  } finally {
    process.umask(before)
  }
  let mine: number
  try {
    chmodSync(fresh, mode)
    mine = lstatSync(fresh).ino
    renameSync(fresh, path)
  } catch (error) {
    await server.stop(true)
    rmSync(fresh, { force: true })
    throw error
  }
  return {
    path,
    async close() {
      await server.stop(true)
      // Another service may have put its own there by now. That one stays.
      if (lstatSync(path, { throwIfNoEntry: false })?.ino === mine) rmSync(path, { force: true })
    },
  }
}

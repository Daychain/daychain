// `daychain bridge`, which the app starts on the server over ssh: a pipe between ssh and the factory's private socket. It knows no sign-in.

import { join } from "node:path"
import { listFor, lookAt } from "./bridge/door"
import { carry } from "./bridge/pipe"
import { BRIDGE_MARK, type BridgeHello, FACTORY_NAME, places } from "./contract"

/** `args` is what follows the word "bridge". Gives the exit code. */
export async function bridge(args: string[], root = "/"): Promise<0 | 1 | 2> {
  const [word, short, ...more] = args, { stdin, stdout, stderr } = process
  const say = (hello: BridgeHello) => new Promise<void>((done) => stdout.write(`${BRIDGE_MARK}${JSON.stringify(hello)}\n`, () => done()))
  if (word === "--list" && short === undefined) {
    await say({ v: 1, factories: await listFor(root) })
    return 0
  }
  if (word !== "--factory" || short === undefined || !FACTORY_NAME.test(short) || more.length) {
    stderr.write("The Daychain app starts this. It takes --list, or --factory and the short name of a factory on this server.\n")
    return 2
  }
  const can = await lookAt(short, root)
  await say({ v: 1, short, can })
  if (can !== "open") return 0
  const code = await carry({ from: stdin, to: stdout }, join(places(short, root).run, "door.sock"))
  // The app's end can still be open, and would keep this process.
  stdin.destroy()
  return code
}

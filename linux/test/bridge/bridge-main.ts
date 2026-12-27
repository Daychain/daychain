// Runs the bridge with a stand-in for the root of the server, as the first word.
import { bridge } from "../../src/bridge"

const [root = "", ...args] = process.argv.slice(2)
// As program.ts does it: whatever is still open must not keep it alive.
process.exitCode = await bridge(args, root)

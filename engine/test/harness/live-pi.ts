// pi with any address that serves models for a key:
//   DAYCHAIN_MODEL_URL=<address> DAYCHAIN_MODEL_KEY=<key> DAYCHAIN_MODEL_PRICE=<fresh,cached,output> bun test/harness/live-pi.ts <model>
// Give the key through the environment only, so that it stays out of the list of processes and the shell's history.

import { piProvider } from "../../src/harness/pi.ts"
import { prove, setting } from "./proof.ts"

const model = process.argv[2] ?? setting("DAYCHAIN_LIVE_MODEL", "the model to try, or give it as the first argument.")
const gateway = { url: setting("DAYCHAIN_MODEL_URL", "the address that serves the model."), key: setting("DAYCHAIN_MODEL_KEY", "the key for that address.") }
const [fresh, cached, output] = setting("DAYCHAIN_MODEL_PRICE", "dollars per million tokens, as fresh,cached,output.").split(",").map(Number)
if (![fresh, cached, output].every((price) => price !== undefined && price >= 0)) throw new Error("DAYCHAIN_MODEL_PRICE needs three numbers, for example 1,0.1,5.")
await prove(model, (options) => piProvider({ ...options, command: [process.env["DAYCHAIN_PI"] ?? "pi"], gateway, price: () => ({ fresh: fresh!, cached: cached!, output: output! }) }))

// Codex with a folder and a sign-in of its own:
//   DAYCHAIN_CODEX_HOME=<folder> bun test/harness/live-codex.ts <model>

import { codexProvider } from "../../src/harness/codex.ts"
import { prove, setting } from "./proof.ts"

const model = process.argv[2] ?? setting("DAYCHAIN_LIVE_MODEL", "the model to try, or give it as the first argument.")
const home = setting("DAYCHAIN_CODEX_HOME", "a Codex folder that is signed in and holds no personal instructions.")
await prove(model, (options) => codexProvider({ ...options, command: [process.env["DAYCHAIN_CODEX"] ?? "codex"], home }))

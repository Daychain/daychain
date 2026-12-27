// Claude Code with the sign-in of the installed program:
//   bun test/harness/live.ts <model>

import { claudeProvider } from "../../src/harness/claude.ts"
import { prove, setting } from "./proof.ts"

const model = process.argv[2] ?? setting("DAYCHAIN_LIVE_MODEL", "the model to try, or give it as the first argument.")
await prove(model, (options) => claudeProvider({ ...options, command: ["claude"] }))

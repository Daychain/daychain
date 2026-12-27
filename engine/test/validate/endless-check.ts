// Started by honesty.test.ts and then told to end. It has no signal handler of its own.
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { defaultLimits, run } from "../../src/validate/user-testing.ts"
import { hostedProduct, scriptedTester, web } from "./support.ts"

const { computer } = hostedProduct(() => new Response("<!doctype html><title>x</title>x", { headers: { "content-type": "text/html" } }))
const evidenceRoot = mkdtempSync(join(tmpdir(), "daychain-endless-"))
await run([web()], computer, {
  tester: scriptedTester(async (use) => {
    await use("go", { path: "/" })
    console.log("open")
    await new Promise(() => {})
  }),
  revision: "r", evidenceRoot, commands: {}, secrets: {}, limits: defaultLimits,
})

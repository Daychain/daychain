// The command line as its own process, for the tests that need a real terminal or a real pipe.
import { homedir } from "node:os"
import { run } from "../../cli/src/cli"
if (process.env["HOME"] === homedir() && !process.env["HOME"]!.includes("daychain-way-")) throw new Error("These tests never run in the home of a person.")
process.exitCode = await run(process.argv.slice(2), { env: process.env, cwd: process.cwd(), stdin: process.stdin, stdout: process.stdout, stderr: process.stderr })

// Takes the place of src/program.ts in the two test programs: only the service is another one, and what opens its made-up record in a copy.
// @ts-nocheck: its paths are right where run.sh puts it.
import { version } from "../../factory/src/box"

if (process.argv[2] === "serve") {
  process.argv.splice(2, 1, version, "serve")
  await import("../test/exchange/stand-in")
} else if (process.argv[2] === "server:data" && process.argv[3] === "try") {
  process.argv.splice(2, 0, version)
  await import("../test/exchange/stand-in")
} else await import("./program-as-shipped")

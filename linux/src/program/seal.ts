// Part of the build: signs a program. The private key is in a file that never comes near this repository.
//
//   bun seal.ts <program> <version> <system> <file with the private key, as PEM>

import { readFileSync } from "node:fs"
import { privateKey, publicHalf, seal } from "./release"
import { RELEASE_KEY } from "./release-key"

const [program, version, system, file] = process.argv.slice(2)
if (!program || !version || !system || !file) throw new Error("It takes a program, its version, its system and the file with the private key.")
const key = privateKey(readFileSync(file, "utf8"))
if (publicHalf(key) !== RELEASE_KEY) {
  console.error("This private key does not belong to the public key in linux/src/program/release-key.ts, so no server would take the release. Nothing was signed.")
  process.exit(1)
}
console.log(`Signed ${JSON.stringify(seal(program, { version, system }, key))}`)

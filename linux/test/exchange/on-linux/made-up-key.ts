// bun made-up-key.ts <file for the private half> <the source file for the public half>
import { generateKeyPairSync } from "node:crypto"
import { writeFileSync } from "node:fs"
import { publicHalf } from "../../../src/program/release"

const [secret, open] = process.argv.slice(2), { privateKey } = generateKeyPairSync("ed25519")
writeFileSync(secret!, privateKey.export({ type: "pkcs8", format: "pem" }), { mode: 0o600 })
writeFileSync(open!, `export const RELEASE_KEY: string | null = "${publicHalf(privateKey)}"\n`)

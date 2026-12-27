// One start of a program whose vault has its key in the Keychain. keychain.test.ts
// starts it with a home folder and a keychain that were made for the test.

import { dlopen, FFIType } from "bun:ffi"
import { join } from "node:path"
import { keychain, openVault } from "../src/index"
import { asking, person, secret, use } from "./stage"

const value = await Bun.stdin.text()

// No window ever opens on the screen of whoever runs the tests: a question to the person is a refusal here.
const { symbols } = dlopen("/System/Library/Frameworks/Security.framework/Security", { SecKeychainSetUserInteractionAllowed: { args: [FFIType.bool], returns: FFIType.i32 } })
if (symbols.SecKeychainSetUserInteractionAllowed(false) !== 0) throw new Error("questions could not be switched off")
const home = process.env["HOME"]!, chosen = Bun.spawnSync(["/usr/bin/security", "default-keychain"]).stdout.toString()
if (!home.includes("daychain-keychain-") || !chosen.includes(home)) throw new Error("this is not the keychain of the test")

const folder = join(home, "vault"), vault = await openVault({ folder, key: keychain(folder), given: null, inside: [] }), before = vault.status()
if (!before.secrets) await vault.add(secret(), value, person)
if (process.argv[2] === "new-key") await vault.newKey()
vault.allow("shop", [use({ how: "handed", put: null })])
console.log(JSON.stringify({ before, now: vault.status(), right: (await vault.door.hand(asking())) === value }))

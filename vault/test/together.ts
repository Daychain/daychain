// One of several programs that write to the same vault at the same moment. vault.test.ts starts them.
//   bun together.ts <folder> <name> <how many>

import { openVault, privateFile } from "../src/index"
import { person, secret, VALUE } from "./stage"

const [folder, name, many] = process.argv.slice(2) as [string, string, string]
const vault = await openVault({ folder, key: privateFile(folder), given: null, inside: [] })
for (let i = 0; i < Number(many); i++) await vault.add(secret({ name: `${name}${i}` }), VALUE, person)
vault.close()

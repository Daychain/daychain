// What happens when the disk is really full. The folder is a disk of 1 MB.
import { closeSync, openSync, readdirSync, rmSync, writeSync } from "node:fs"
import { join } from "node:path"
import type { Vault, VaultOptions } from "../../contract"
import { openVault, privateFile, type Around } from "../../src/index"
import { asking, madeUpInternet, person, refusal, secret, use, VALUE } from "../stage"

const disk = process.argv[2]!, folder = join(disk, "vault"), HOST = "mcp.linear.example", net = madeUpInternet({ [HOST]: () => new Response("fine") })
const start = (): Promise<Vault> => (openVault as (options: VaultOptions, around: Partial<Around>) => Promise<Vault>)({ folder, key: privateFile(folder), given: null, inside: [] }, { outside: net.outside })
let failed = false
const is = (what: string, found: unknown, wanted: unknown): void => { const right = Bun.deepEquals(found, wanted); failed ||= !right; console.log(right ? `ok    ${what}` : `WRONG ${what}: ${Bun.inspect(found)}`) }
const send = (vault: Vault): Promise<unknown> => vault.door.send(asking(), new Request(`https://${HOST}/`))

let vault = await start()
const { id } = await vault.add(secret(), VALUE, person)
vault.allow("shop", [use()])
await send(vault)
const fill = openSync(join(disk, "fill"), "w"), block = Buffer.alloc(512)
try { for (;;) if (writeSync(fill, block) < block.length) break } catch { /* Full. */ }
let sent = net.got.length, why = ""
// The files of the record may have a little room left in them. It ends, and from then on nothing goes out.
for (let i = 0; i < 2000 && why !== "not_recorded"; i++) why = await refusal(send(vault))
is("the use cannot be written down any more", why, "not_recorded")
is("every request that went out is in the record", vault.record({ limit: 1000 }).uses.filter(line => line.result === 200).length + vault.record({ limit: 1000 }).uses.filter(line => line.result === "no_answer").length, Math.min(1000, net.got.length))
sent = net.got.length
is("a second one is not sent either", [await refusal(send(vault)), net.got.length], ["not_recorded", sent])
is("a new value is not stored", await refusal(vault.replace(id, "another-value", person)), "VaultFault: Nothing was changed: the disk is full.")
is("a new secret is not stored", await refusal(vault.add(secret({ name: "B" }), "another-value", person)), "VaultFault: Nothing was changed: the disk is full.")
is("the key of the vault is not changed", (await refusal(vault.newKey())) === "sent", false)
is("nothing half written is left", readdirSync(folder).filter(name => name.includes("vault.sealed")), ["vault.sealed"])
closeSync(fill)
rmSync(join(disk, "fill"))
is("with room again it works, with the old value", [((await send(vault)) as Response).status, net.got.at(-1)!.headers["authorization"]], [200, `Bearer ${VALUE}`])
vault.close()
vault = await start()
is("and after a restart", vault.status().secrets, 1)
vault.close()
net.stop()
process.exit(failed ? 1 : 0)

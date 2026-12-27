// Stands in for the service in leak.test.ts and in the tests on a server. It does
// everything that can be done with a secret, gets the values only through standard
// input, and prints all that it ever sees: answers, errors, states and the record.
//
//   bun service.ts <folder> first|again|last

import { join } from "node:path"
import type { Vault, VaultOptions } from "../contract"
import { keyAdd, keyCheck, keyList, keyReplace, keyUsed } from "../src/commands"
import { keyPlaceHere, openVault, type Around } from "../src/index"
import { asking, madeUpInternet, person, secret, use } from "./stage"

const [folder, part] = process.argv.slice(2) as [string, "first" | "again" | "last"]
const values = JSON.parse(await Bun.stdin.text()) as Record<"key" | "second" | "password" | "app" | "elsewhere", string>
const say = (what: string, thing: unknown): void => console.log(what, Bun.inspect(thing, { depth: 12, showHidden: true } as Bun.BunInspectOptions))
const failing = async (what: string, work: Promise<unknown>): Promise<void> => work.then(done => say(what, done), (error: Error) => { say(what, error); console.error(error, error.stack, JSON.stringify(error)) })

const HOST = "mcp.linear.example", LOGIN = "login.notes.example"
let current = values.key, tokens = 0
const net = madeUpInternet({
  // The rudest service there is: it repeats the key in every place an answer has.
  [HOST]: got => { const given = got.headers["authorization"] ?? ""; return new Response(`${got.path} ${given} ${encodeURIComponent(given)} ${btoa(given)} ${JSON.stringify({ given })}`, { status: given.endsWith(current) ? 200 : 401, statusText: "Said", headers: { "x-given": given, "www-authenticate": given } }) },
  "mcp.notes.example": got => (got.path.startsWith("/.well-known") ? Response.json({ resource: "https://mcp.notes.example/mcp", authorization_servers: [`https://${LOGIN}`] }) : new Response(null, { status: 200 })),
  [LOGIN]: got => got.path.startsWith("/.well-known") ? Response.json({ issuer: `https://${LOGIN}`, authorization_endpoint: `https://${LOGIN}/a`, token_endpoint: `https://${LOGIN}/t`, code_challenge_methods_supported: ["S256"] }) : Response.json({ access_token: `${values.password}-access-${++tokens}`, refresh_token: `${values.password}-refresh-${tokens}`, expires_in: 3600 }),
})
const credentials = process.env["CREDENTIALS_DIRECTORY"] ?? null
const vault: Vault = await (openVault as (options: VaultOptions, around: Partial<Around>) => Promise<Vault>)({ folder: join(folder, "vault"), key: keyPlaceHere(join(folder, "vault")), given: credentials, inside: [], machineOwner: by => by === person }, { outside: net.outside, items: null })
vault.allow("shop", [use(), use({ secret: "NOTES", by: { kind: "connector", name: "notes" }, hosts: ["mcp.notes.example"] }), use({ secret: "ELSEWHERE" }), use({ secret: "GIVEN", hosts: [HOST, "mcp.notes.example"] }), use({ secret: "DATABASE", by: { kind: "computer", project: "acme/shop" }, how: "handed", put: null, hosts: [], roles: null })])
const get = async (more: Parameters<typeof asking>[0] = {}, address = `https://${HOST}/issues`): Promise<unknown> => { const answer = await vault.door.send(asking(more), new Request(address)); return [answer.status, answer.statusText, [...answer.headers], await answer.text()] }
const owner = { kind: "factory", factory: "shop" } as const, me = { person, role: "owner" } as const

say("state", vault.status())
if (part === "first") {
  say("add", await keyAdd(vault, { name: "LINEAR", owner, about: "Issues.", hosts: [HOST] }, async () => values.key, person))
  await failing("add twice", keyAdd(vault, { name: "LINEAR", owner, about: "Issues.", hosts: [HOST] }, async () => values.key, person))
  await failing("the value as a purpose", vault.add(secret({ name: "OTHER", purpose: values.key }), values.key, person))
  await failing("a wrong value", vault.add(secret({ name: "OTHER" }), `${values.key}\nX-More: ${values.second}`, person))
  say("add", await keyAdd(vault, { name: "DATABASE", owner, kind: "password", about: "The shop's data." }, async () => values.password, person))
  say("add", await keyAdd(vault, { name: "NOTES_APP", owner, kind: "client", about: "Sign in to the notes.", hosts: [LOGIN] }, async question => (/secret/.test(question) ? values.app : "my-app"), person))
  say("add", await keyAdd(vault, { name: "ELSEWHERE", owner, about: "Kept elsewhere.", hosts: [HOST], from: `command:["sh","-c","env > '${folder}/environment'; cat '${folder}.elsewhere'"]` }, async () => "", person))
  const open = await vault.signIn.begin({ secret: { name: "NOTES", owner, purpose: "The notes.", factories: null }, server: "https://mcp.notes.example/mcp", way: "paste", client: null, scopes: null, by: person })
  say("sign in", open)
  say("signed in", await vault.signIn.finish(open.id, `http://127.0.0.1:47831/callback?code=made-up-code&state=${new URL(open.open).searchParams.get("state")}`))
  say("answer", await get())
  await failing("another host", get({}, `https://other.example/${encodeURIComponent("?x=1")}`))
  await failing("another agent", get({ role: "reviewer" }))
  say("replace", await keyReplace(vault, "LINEAR", async () => values.second, person))
  current = values.second
}
if (part !== "first") current = values.second
say("answer", await get())
say("answer", await get({ secret: "ELSEWHERE" }))
say("answer", await get({ secret: "NOTES", by: { kind: "connector", name: "notes" } }, "https://mcp.notes.example/mcp"))
if (credentials) { say("answer", await get({ secret: "GIVEN" })); await failing("another host for what root gave", get({ secret: "GIVEN" }, "https://mcp.notes.example/mcp")) }
if ((await vault.door.hand(asking({ secret: "DATABASE", by: { kind: "computer", project: "acme/shop" }, role: null }))) !== values.password) throw new Error("the wrong value was handed over")
say("check", await keyCheck(vault, "LINEAR", person, { method: "GET", url: `https://${HOST}/me`, put: { header: "authorization", before: "Bearer " } }))
if (vault.status().key !== "systemd") await vault.newKey()
if (part === "last") for (const { id } of vault.see(me, "shop").filter(item => item.place?.in !== "given" && item.state !== "missing")) say("remove", [vault.stops(id), await vault.remove(id, person)])
say("list", keyList(vault, me, null))
say("used", keyUsed(vault, "LINEAR", 100))
say("record", vault.record({ limit: 1000 }))
say("the vault itself", vault)
// What a careless part of the service might write into its log. A value that was replaced before the last start is not known any
// more, because it is in no file, so nobody could take it out of a text.
console.log(vault.hide(Object.entries(values).filter(([name]) => part === "first" || name !== "key").map(([, value]) => value).join(" ")))
console.log("READY")
// Held open, so that the test can look at the processes. It is killed and not ended, like after a power cut.
await new Promise(() => setInterval(() => {}, 1000))

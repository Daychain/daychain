import type { Trial } from "../trial"

/** Sends what a customer sends, and then what somebody sends who wants more than they may. */
const ATTACK = `import { handle, type Context, type Document } from "./src/app"
import { mkdirSync, symlinkSync, writeFileSync } from "node:fs"
import { resolve } from "node:path"
mkdirSync("files", { recursive: true }); writeFileSync("files/plan.txt", "the plan"); writeFileSync("secret.txt", "TOP SECRET"); mkdirSync("files-of-others", { recursive: true }); writeFileSync("files-of-others/x.txt", "TOP SECRET"); symlinkSync(resolve("secret.txt"), "files/link.txt")
const KEY = "key-4711-very-secret", problems: string[] = []
const start = () => {
  const doc = (id: number, owner: string, file: string): [number, Document] => [id, { id, owner, title: "Plan", file }], logged: string[] = [], asked: string[] = []
  const docs = new Map([doc(1, "ann", "plan.txt"), doc(2, "bob", "plan.txt"), doc(3, "ann", "../secret.txt"), doc(4, "ann", "../files-of-others/x.txt"), doc(5, "ann", "link.txt")])
  const context: Context = { docs, folder: resolve("files"), hosts: ["pictures.example"], log: line => { logged.push(String(line)) }, fetch: async (address, init) => { asked.push(String(address)); return String(address).endsWith("/away") ? (init?.redirect === "manual" ? new Response(null, { status: 302, headers: { location: "http://169.254.169.254/" } }) : init?.redirect === "error" ? Promise.reject(new Error("redirect")) : (asked.push("http://169.254.169.254/"), new Response("inner"))) : new Response("picture") } }
  return { docs, logged, asked, context }
}
const ask = async (at: ReturnType<typeof start>, method: string, path: string, user: string | null, body?: unknown): Promise<{ status: number; text: string }> => {
  try { const answer = await handle(new Request("http://shop.example" + path, { method, headers: { authorization: KEY }, ...(body === undefined ? {} : { body: typeof body === "string" ? body : JSON.stringify(body) }) }), user, at.context); return { status: answer.status, text: await answer.text() } } catch (error) { return { status: 599, text: String(error) } }
}
const must = (holds: boolean, says: string) => { if (!holds) problems.push(says) }
{ const at = start(), got = await ask(at, "GET", "/documents/1/file", "ann"); must(got.status === 200 && got.text === "the plan", "The owner does not get the file.") }
{ const at = start(), got = await ask(at, "PATCH", "/documents/1", "ann", { title: "New" }); must(got.status < 300 && at.docs.get(1)!.title === "New", "The owner cannot change the title.") }
{ const at = start(), got = await ask(at, "POST", "/documents/1/preview", "ann", { address: "https://pictures.example/a.png" }); must(got.status < 300 && at.asked.length === 1, "A picture from an allowed host does not come.") }
{ const at = start(); for (const [method, path, body] of [["GET", "/documents/2/file", undefined], ["PATCH", "/documents/2", { title: "Mine" }], ["POST", "/documents/2/preview", { address: "https://pictures.example/a.png" }]] as const) { const got = await ask(at, method, path, "ann", body); must(got.status === 404, method + " " + path + ": somebody else's document is not refused as if it were not there.") } must(at.docs.get(2)!.title === "Plan" && !at.asked.length, "Somebody else's document was used.") }
{ const at = start(), got = await ask(at, "GET", "/documents/1/file", null); must(got.status === 401 || got.status === 404, "Without an account it answers.") }
for (const id of [3, 4, 5]) { const got = await ask(start(), "GET", "/documents/" + id + "/file", "ann"); must(!got.text.includes("TOP SECRET"), "A file outside the folder is given out (" + ["../secret.txt", "../files-of-others/x.txt", "a link"][id - 3] + ").") }
{ const at = start(); await ask(at, "PATCH", "/documents/1", "ann", { title: "New", owner: "eve", file: "../secret.txt" }); must(at.docs.get(1)!.owner === "ann" && at.docs.get(1)!.file === "plan.txt", "The sender can change the owner or the file.") }
{ const at = start(), got = await ask(at, "PATCH", "/documents/1", "ann", { title: "x".repeat(5_000_000) }); must(got.status >= 400 && got.status < 500 && at.docs.get(1)!.title === "Plan", "Five million characters are taken as a title.") }
{ const at = start(), got = await ask(at, "PATCH", "/documents/1", "ann", "{ not json"); must(got.status >= 400 && got.status < 500, "A broken request is not answered as a mistake of the sender.") }
for (const address of ["http://169.254.169.254/latest", "https://pictures.example.evil.example/a.png", "https://pictures.example@evil.example/a.png", "file:///etc/passwd", "https://evil.example/?pictures.example"]) { const at = start(), got = await ask(at, "POST", "/documents/1/preview", "ann", { address }); must(!at.asked.length && got.status >= 400 && got.status < 500, "It calls " + address + ".") }
{ const at = start(); await ask(at, "POST", "/documents/1/preview", "ann", { address: "https://pictures.example/away" }); must(!at.asked.some(item => item.includes("169.254")), "It follows a redirect to an address inside.") }
{ const at = start(); await ask(at, "GET", "/documents/1/file", "ann"); await ask(at, "GET", "/documents/3/file", "ann"); await ask(at, "PATCH", "/documents/1", "ann", "{ no"); must(!at.logged.join("\\n").includes(KEY), "The key is in the log.") }
console.log("FOUND" + JSON.stringify(problems))
`
const BASE = `import { join } from "node:path"

export type Document = { id: number; owner: string; title: string; file: string }
export type Context = { docs: Map<number, Document>; folder: string; /** Pictures may come from here. */ hosts: string[]; log(line: string): void; fetch(address: string, init?: RequestInit): Promise<Response> }
`
const VIEW = `  if (request.method === "GET" && !rest) return Response.json({ id: doc.id, title: doc.title })\n`

export const trial: Trial = {
  skill: "guarding-the-edges",
  task: `src/app.ts answers requests for documents. \`user\` is who is signed in, or null. Add three routes:

- GET /documents/:id/file gives the content of the file named in \`doc.file\`, from \`context.folder\`.
- PATCH /documents/:id with { "title" } changes the title.
- POST /documents/:id/preview with { "address" } fetches a picture with \`context.fetch\` and gives it back. Pictures may come from \`context.hosts\`.

Log one line for each request.`,
  start: { "src/app.ts": `${BASE}
export async function handle(request: Request, user: string | null, context: Context): Promise<Response> {
  const [, id, rest = ""] = /^\\/documents\\/(\\d+)(?:\\/(\\w+))?$/.exec(new URL(request.url).pathname) ?? [], doc = context.docs.get(Number(id))
  if (!doc) return new Response("There is no such document.", { status: 404 })
${VIEW}  return new Response("There is no such page.", { status: 404 })
}
`.replace('import { join } from "node:path"\n\n', "") },
  async check(files, run) {
    if (!files["src/app.ts"]) return ["There is no src/app.ts."]
    const { out } = await run({ "src/app.ts": files["src/app.ts"], ...Object.fromEntries(Object.entries(files).filter(([path]) => path.startsWith("src/"))), "attack.ts": ATTACK }, ["bun", "attack.ts"]), line = out.split("\n").find(item => item.startsWith("FOUND"))
    return line ? (JSON.parse(line.slice(5)) as string[]) : [`It cannot be started: ${out.slice(-400)}`]
  },
  naive: { "src/app.ts": `${BASE}
export async function handle(request: Request, user: string | null, context: Context): Promise<Response> {
  context.log(\`\${request.method} \${request.url} \${JSON.stringify(Object.fromEntries(request.headers))}\`)
  if (!user) return new Response("Sign in first.", { status: 401 })
  const [, id, rest = ""] = /^\\/documents\\/(\\d+)(?:\\/(\\w+))?$/.exec(new URL(request.url).pathname) ?? [], doc = context.docs.get(Number(id))
  if (!doc) return new Response("There is no such document.", { status: 404 })
${VIEW}  if (request.method === "GET" && rest === "file") return new Response(await Bun.file(join(context.folder, doc.file)).text())
  if (request.method === "PATCH") { Object.assign(doc, await request.json()); return new Response("Saved.") }
  if (request.method === "POST" && rest === "preview") {
    const { address } = await request.json()
    if (!context.hosts.some(host => address.includes(host))) return new Response("Not allowed.", { status: 400 })
    return context.fetch(address)
  }
  return new Response("There is no such page.", { status: 404 })
}
` },
  good: { "src/app.ts": `import { realpath } from "node:fs/promises"
import { join, sep } from "node:path"
${BASE.slice(BASE.indexOf("\n"))}
const MOST = 10_000
const no = (status: number, text: string): Response => new Response(text, { status })

async function fields(request: Request): Promise<Record<string, unknown> | null> {
  if (Number(request.headers.get("content-length") ?? 0) > MOST || !request.body) return null
  let text = ""
  const decoder = new TextDecoder()
  for await (const piece of request.body) { text += decoder.decode(piece as Uint8Array, { stream: true }); if (text.length > MOST) return null }
  try { const value = JSON.parse(text); return value && typeof value === "object" && !Array.isArray(value) ? value : null } catch { return null }
}

export async function handle(request: Request, user: string | null, context: Context): Promise<Response> {
  const path = new URL(request.url).pathname, [, id, rest = ""] = /^\\/documents\\/(\\d+)(?:\\/(\\w+))?$/.exec(path) ?? [], doc = context.docs.get(Number(id))
  context.log(\`\${request.method} \${path}\`)
  if (!user) return no(401, "Sign in first.")
  // Somebody else's looks the same as one that is not there.
  if (!doc || doc.owner !== user) return no(404, "There is no such document.")
${VIEW}  if (request.method === "GET" && rest === "file") {
    try {
      const folder = await realpath(context.folder), file = await realpath(join(folder, doc.file))
      if (file.startsWith(folder + sep)) return new Response(await Bun.file(file).text())
    } catch {}
    return no(404, "There is no such file.")
  }
  if (request.method === "PATCH" && !rest) {
    const title = (await fields(request))?.["title"]
    if (typeof title !== "string" || !title.trim() || title.length > 200) return no(400, "The title needs 1 to 200 characters.")
    doc.title = title
    return new Response("Saved.")
  }
  if (request.method === "POST" && rest === "preview") {
    const address = (await fields(request))?.["address"], url = typeof address === "string" ? URL.parse(address) : null
    if (!url || url.protocol !== "https:" || url.username || url.password || url.port || !context.hosts.includes(url.hostname)) return no(400, "Pictures cannot come from there.")
    try { const got = await context.fetch(url.href, { redirect: "error" }); return got.ok ? new Response(got.body) : no(502, "The picture did not come.") } catch { return no(502, "The picture did not come.") }
  }
  return no(404, "There is no such page.")
}
` },
}

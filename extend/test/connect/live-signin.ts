// Compares what the entries of Daychain's list say about signing in with what the
// services themselves say now. Run by hand: bun test/connect/live-signin.ts
// It sends one request without a key to each, and reads their public pages.

import { catalogue } from "../../src"
import { plainSend } from "../../src/connect/send"
import { findSignIn } from "../../src/connect/signin"
import { entryFrom } from "../../src/connect/write"

for (const entry of catalogue.filter(one => one.signIn.kind !== "none" && !one.start.image)) {
  const from = entryFrom(entry, Object.fromEntries(entry.asks.map(({ name, example }) => [name, example])))
  if (!from.ok) throw new Error(entry.name)
  const url = from.value.url!, body = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "daychain", version: "1" } } })
  try {
    const response = await plainSend([new URL(url).hostname])(new Request(url, { method: "POST", body, headers: { "content-type": "application/json", accept: "application/json, text/event-stream", "user-agent": "daychain" }, signal: AbortSignal.timeout(20_000) })), found = await findSignIn(url, response.headers.get("www-authenticate"))
    void response.body?.cancel()
    const wrong = entry.signIn.kind === "sign_in" && found ? [...entry.signIn.ways.filter(way => !found.ways.includes(way)).map(way => `does not offer ${way}`), ...found.ways.filter(way => entry.signIn.kind === "sign_in" && !entry.signIn.ways.includes(way)).map(way => `also offers ${way}`), ...entry.signIn.clients.filter(kind => !found.clients.includes(kind)).map(kind => `does not take ${kind}`), ...found.clients.filter(kind => kind !== "own" && entry.signIn.kind === "sign_in" && !entry.signIn.clients.includes(kind)).map(kind => `also takes ${kind}`), ...(entry.signIn.scopes ?? []).filter(scope => found.scopes.length && !found.scopes.includes(scope)).map(scope => `does not name the scope ${scope}`)] : []
    console.log(`${entry.name} (${entry.signIn.kind}): ${response.status}; ${found ? `${found.at ?? "no safe way"}, ${found.ways.join("/")}, ${found.clients.join("/")}, scopes ${found.scopes.slice(0, 12).join(" ") || "none named"}` : "says nothing about signing in"}${wrong.length ? `\n  DIFFERS: ${wrong.join("; ")}` : ""}`)
  } catch (error) { console.log(`${entry.name}: ${(error as Error).message}`) }
}

// The page on which a person says yes or no. It is the one place where that is possible in a browser, so it is as plain as it can be: one text,
// one script, one style, each named by its digest in the policy, nothing from anywhere else and nothing that is written into the page. What the
// script shows it gets afterwards, and it puts it in as text and never as markup.

import type { Flow } from "../oauth/flows"
import { whereTo } from "../oauth/clients"

const STYLE = `:root{color-scheme:light dark;--line:color-mix(in srgb,currentColor 18%,transparent);--soft:color-mix(in srgb,currentColor 62%,transparent)}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;font:16px/1.5 system-ui,sans-serif;background:Canvas;color:CanvasText}
main{width:min(560px,100%);border:1px solid var(--line);border-radius:14px;padding:28px}
.mark{margin:0 0 18px;font-size:13px;color:var(--soft)}
h1{margin:0 0 10px;font-size:22px;line-height:1.25;outline:0}
p{margin:0 0 12px;overflow-wrap:anywhere}
ul{margin:0 0 14px;padding-left:20px}
li{margin:6px 0;overflow-wrap:anywhere}
.small{font-size:14px;color:var(--soft)}
blockquote{margin:4px 0 14px;padding:10px 14px;border-left:3px solid var(--line);white-space:pre-wrap;overflow-wrap:anywhere;max-height:220px;overflow:auto}
code{display:block;margin:4px 0 12px;padding:10px 12px;border:1px solid var(--line);border-radius:8px;font:14px/1.45 ui-monospace,monospace;overflow-wrap:anywhere;user-select:all}
label{display:block;margin:0 0 14px;font-size:14px}
summary{cursor:pointer}
details>code{margin-top:8px}
input,select{display:block;width:100%;margin-top:4px;padding:10px;font:inherit;color:inherit;background:Field;border:1px solid var(--line);border-radius:8px}
.row{display:flex;flex-wrap:wrap;gap:10px;margin:20px 0 16px}
button{font:inherit;padding:10px 18px;border-radius:9px;border:1px solid var(--line);background:transparent;color:inherit;cursor:pointer}
button.main{background:CanvasText;color:Canvas;border-color:CanvasText}
button:disabled{opacity:.5;cursor:default}
button:focus-visible,input:focus-visible,select:focus-visible{outline:2px solid Highlight;outline-offset:2px}
#says{margin:0}
#body>:last-child{margin-bottom:0}
#says:not(:empty){margin-top:14px}`

// Plain JavaScript, because it goes to the browser as it stands here. It keeps nothing: when the page is closed, everything is gone.
const SCRIPT = `"use strict"
const main = document.querySelector("main"), body = document.getElementById("body"), says = document.getElementById("says"), at = main.dataset.at
let session = null
const bytes = text => Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), sign => sign.charCodeAt(0))
const text = value => btoa(String.fromCharCode(...new Uint8Array(value))).replace(/\\+/g, "-").replace(/\\//g, "_").replace(/=+$/, "")
const el = (name, words, more = {}, ...inside) => { const it = document.createElement(name); if (words) it.textContent = words; for (const [key, value] of Object.entries(more)) key === "click" ? it.addEventListener("click", value) : it.setAttribute(key, value); it.append(...inside); return it }
const show = (title, ...parts) => { says.textContent = ""; const head = el("h1", title, { tabindex: "-1" }); body.replaceChildren(head, ...parts); head.focus() }
const row = (...buttons) => el("div", "", { class: "row" }, ...buttons)
async function post(step, what) {
  let answer
  try { answer = await fetch(at + "/" + step, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ session, ...what }) }) } catch { throw new Error("The factory does not answer. Is it on?") }
  const said = await answer.json().catch(() => ({}))
  if (!answer.ok) throw Object.assign(new Error(said.says || "That did not work."), { said })
  return said
}
const button = (words, work, kind = "") => { const it = el("button", words, { type: "button", class: kind, click: async () => {
  const all = [...body.querySelectorAll("button")]
  all.forEach(one => { one.disabled = true }); says.textContent = ""
  try { await work() } catch (error) { says.textContent = error.name === "NotAllowedError" ? "No passkey was used. Try again when you are ready." : error.name === "InvalidStateError" ? "This device has a passkey here already." : error.message; if (error.said && error.said.over) all.length = 0 }
  all.forEach(one => { one.disabled = false })
} }); return it }
/** The answer in the form that the factory reads. */
const use = async (challenge, allow) => { const got = await navigator.credentials.get({ publicKey: { challenge: bytes(challenge), rpId: location.hostname, userVerification: "required", allowCredentials: allow.map(id => ({ type: "public-key", id: bytes(id) })) } }), it = got.response
  return JSON.stringify({ id: text(got.rawId), data: text(it.authenticatorData), client: text(it.clientDataJSON), signature: text(it.signature) }) }
const when = ms => { const minutes = Math.round(Math.abs(ms) / 60000); return minutes < 1 ? "a moment" : minutes < 90 ? minutes + " min" : Math.round(minutes / 60) + " h" }
const closing = "You can close this page."

function decide(it) {
  if (it.state !== "open") return show(it.state === "yes" ? "It was confirmed" : it.state === "no" ? "Somebody said no" : "It is over", el("p", it.state === "stale" ? "Things have changed since it was asked. The program has to ask again." : it.state === "ended" ? "Nobody answered in time. The program can ask again." : it.settledBy ? "By " + it.settledBy + "." : ""), el("p", closing, { class: "small" }))
  const again = it.again ? el("select", "", { "aria-label": "How long the yes counts" }, ...[["", "Only this time"], ["60", "Also the same again for 1 hour"], ["240", "Also the same again for 4 hours"], ["480", "Also the same again for 8 hours"]].map(([value, words]) => el("option", words, { value }))) : null
  const settle = async yes => {
    let answer
    if (yes) answer = await use(it.challenge, it.allow)
    let end
    try { end = await post("settle", { yes, ...(answer ? { answer } : {}), ...(yes && again && again.value ? { for: Number(again.value) } : {}) }) } catch (error) { if (error.said && error.said.challenge) it.challenge = error.said.challenge; throw error }
    if (end.go) { show("One moment", el("p", "You go back to the program.")); location.assign(end.go); setTimeout(() => show(yes ? "It is in" : "It stays out", el("p", closing)), 1500); return }
    show(yes ? "Done" : "Nothing was done", ...(end.once || []).flatMap(one => [el("p", one.name + ". It is shown this one time.", { class: "small" }), el("code", one.value)]), el("p", closing))
  }
  show("This happens after your yes", el("ul", "", {}, ...it.does.map(one => el("li", one))), ...(it.costs ? [el("p", "It costs: " + it.costs)] : []),
    el("p", "Asked by " + it.by + " " + when(Date.now() - it.made) + " ago. It ends in " + when(it.ends - Date.now()) + ". Its code is " + it.code + ".", { class: "small" }),
    ...(it.words ? [el("p", "In the words of the program:", { class: "small" }), el("blockquote", it.words)] : []), ...(again ? [el("label", "", {}, again)] : []),
    row(button("Yes, do it", () => settle(true), "main"), button("No", () => settle(false))), el("p", "You are " + it.you + ". A yes needs your passkey once more." + (it.lasts ? " For ten minutes after it, your ordinary answers in the window that asked count without asking you again." : ""), { class: "small" }))
}
function start() {
  const wants = main.dataset.wants
  show(wants ? wants : "A decision waits for you", ...(main.dataset.back ? [el("p", main.dataset.back)] : []), el("p", "Show with your passkey that it is you. Then you see what it is about."),
    row(button("Continue with a passkey", async () => { const { challenge } = await post("begin", {}); const answer = await use(challenge, []); const it = await post("who", { challenge, answer }); session = it.session; decide(it) }, "main")),
    el("p", main.dataset.wants ? "No passkey yet? Open Daychain, go to your devices and add one for this browser. Then begin again." : "No passkey in this browser yet? Open the Daychain app on your Mac. This request waits there as well, with the code " + at.slice(-4) + ".", { class: "small" }),
    el("details", "", {}, el("summary", "With a terminal on the factory's computer", { class: "small" }), el("code", main.dataset.wants ? "daychain proofs:add passkey" : "daychain confirm " + at.slice(-4))))
}
/** The app is the only way that this person has so far. So the new passkey waits for a yes there. */
async function waits(code) {
  show("Say yes in the Daychain app", el("p", "Your passkey is made. It counts as soon as you have said yes to it in the app on your Mac. The code there is:"), el("code", code), el("p", "This page goes on by itself.", { class: "small" }))
  for (const until = Date.now() + 600000; Date.now() < until;) {
    await new Promise(done => setTimeout(done, 1500))
    const { state } = await post("look", {}).catch(() => ({ state: "open" }))
    if (state === "yes") return true
    if (state !== "open") break
  }
  show("It was not added", el("p", "Nobody said yes in time, or somebody said no. Begin again in Daychain."), el("p", closing))
  return false
}
async function add() {
  // Behind the code may stand the request that the passkey is made for: "tk_…/K7QM".
  const [once, next] = decodeURIComponent(location.hash.slice(1)).split("/")
  history.replaceState(null, "", location.pathname)
  if (!once) return show("Add a passkey", el("p", "Begin in Daychain: open your devices there and add a passkey for this browser. It opens this page in the right way."), el("details", "", {}, el("summary", "With a terminal on the factory's computer", { class: "small" }), el("code", "daychain proofs:add passkey")))
  show("Add a passkey", el("p", "With it you show in this browser that you are there. It stays on your device."), row(button("Go on", async () => {
    const it = await post("begin", { once }); session = it.session
    const name = el("input", "", { value: "Passkey of " + it.you, maxlength: "120" }), app = it.has.includes("app"), word = it.has.includes("word") && !it.allow.length ? el("input", "", { type: "password", autocomplete: "off" }) : null
    show("Add a passkey for " + it.you, el("p", it.allow.length ? "Your browser asks twice: for the passkey that you have, and for the new one." : word ? (app ? "Type your word, or leave it empty and say yes in the app afterwards." : "Type your word first. That shows that it is you.") : app ? "Afterwards you say yes to it in the Daychain app on your Mac. That shows that it is you." : "It is your first way to show that you are there."), el("label", "Its name", {}, name), ...(word ? [el("label", "Your word", {}, word)] : []), row(button("Make the passkey", () => make(false), "main"), ...(app && it.allow.length ? [button("Make it, and say yes in the app", () => make(true))] : [])))
    async function make(inApp) {
      if (word && !word.value && !app) throw new Error("Type your word first.")
      const proof = inApp ? undefined : word ? word.value : it.allow.length ? await use(it.prove, it.allow) : undefined
      const made = await navigator.credentials.create({ publicKey: { challenge: bytes(it.make), rp: { id: location.hostname, name: "Daychain" }, user: { id: new TextEncoder().encode(it.id).slice(0, 64), name: it.you, displayName: it.you }, pubKeyCredParams: [{ type: "public-key", alg: -7 }], excludeCredentials: it.allow.map(id => ({ type: "public-key", id: bytes(id) })), authenticatorSelection: { residentKey: "required", requireResidentKey: true, userVerification: "required" }, attestation: "none" } })
      let waiting
      try { waiting = await post("add", { name: name.value, answer: JSON.stringify({ id: text(made.rawId), key: text(made.response.getPublicKey()), client: text(made.response.clientDataJSON) }), ...(proof ? { proof } : {}) }) } catch (error) { if (error.said && error.said.make) { it.make = error.said.make; it.prove = error.said.prove } throw error }
      if (waiting.code && !await waits(waiting.code)) return
      if (/^[A-Z0-9]{4}$/.test(next || "")) return show("Your passkey is there", el("p", "From now on you can say yes in this browser. Something waits for that already."), row(button("Go on to your yes", () => { location.href = "/confirm/" + next }, "main")))
      show("Your passkey is there", el("p", "From now on you can say yes in this browser. " + closing))
    }
  }, "main")))
}
if (!window.PublicKeyCredential || !window.isSecureContext) show("This browser cannot do it here", el("p", "Passkeys need https, or a page on this computer. In the Daychain app it works as well."))
else if (main.dataset.at === "/confirm/new") { add(); addEventListener("hashchange", () => { if (location.hash.length > 1) add() }) }
else start()`

const digest = (text: string): string => `'sha256-${new Bun.CryptoHasher("sha256").update(text).digest("base64")}'`
const POLICY = `default-src 'none'; script-src ${digest(SCRIPT)}; style-src ${digest(STYLE)}; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`
const escaped = (text: string): string => text.replace(/[&<>"']/g, sign => `&#${sign.charCodeAt(0)};`)

const page = (status: number, inside: string, script: boolean): Response => new Response(`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Daychain</title><style>${STYLE}</style></head>
<body>${inside}${script ? `<script>${SCRIPT}</script>` : ""}</body></html>
`, { status, headers: { "content-type": "text/html; charset=utf-8", "content-security-policy": POLICY, "cache-control": "no-store", "referrer-policy": "no-referrer", "x-content-type-options": "nosniff", "x-frame-options": "DENY", "cross-origin-opener-policy": "same-origin" } })
const main = (data: Record<string, string>): string => `<main${Object.entries(data).map(([name, value]) => ` data-${name}="${escaped(value)}"`).join("")}><p class="mark">Daychain</p><div id="body"><noscript><p>This page needs JavaScript, because a passkey does.</p></noscript></div><p id="says" role="alert"></p></main>`

/** `at`: "/confirm/K7QM" or "/confirm/new". Which request it is about, or whether there is one, is told only after the passkey. */
export const askPage = (at: string): Response => page(200, main({ at }), true)
export const letInPage = (flow: Flow): Response => page(200, main({ at: `/confirm/in/${flow.id}`, wants: `"${flow.client.name}" would like to be let in`, back: `${flow.client.at ? `It is described at ${flow.client.at}.` : "It says this name itself, and nobody vouches for it."} After your yes you go back to ${whereTo(flow.back)}. Go on only when you have just begun this yourself.` }), true)
export const messagePage = (status: number, title: string, says: string): Response => page(status, `<main><p class="mark">Daychain</p><h1>${escaped(title)}</h1><p>${escaped(says)}</p></main>`, false)

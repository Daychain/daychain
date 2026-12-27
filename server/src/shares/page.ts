// How a goal looks to somebody outside. One set of facts, cleaned once, and two forms of it: a page that the factory serves while it may be seen, and a
// file that stands alone. Both show text as text. No amounts of money, no names of people, no file names, no address of the factory.

import type { Output } from "../../../api/contract"
import { redactOutside } from "../../../engine/src/loop/redact"
import type { Millis } from "../protocol"

type Picture = Output<"goals.get">
export type Shown = {
  title: string
  asked: string
  state: string
  /** What was agreed, and whether it was seen working. */
  agreed: { what: string; result: "works" | "does not work" | "not proven" }[]
  updated: Millis
  ends: Millis
}

const STATE: Record<Picture["goal"]["state"], string> = {
  draft: "It is being written down.", contract: "What will be true is being agreed.", planned: "The work is planned.", running: "Agents work on it.", validating: "The finished product is being checked.",
  done: "It is done.", done_with_exceptions: "It is done, except for what stands below as not working.", paused: "It is paused.", canceled: "It was canceled.",
}
const clean = (text: string, most: number): string => { const out = redactOutside(text).replace(/[\u0000-\u0008\u000B-\u001F\u007F-\u009F\u200B-\u200F\u2028-\u202E\u2060-\u206F\uFEFF]/g, ""); return out.length > most ? `${out.slice(0, most - 1)}…` : out }

export function shown(picture: Picture, ends: Millis): Shown {
  const results = new Map((picture.validation?.verdicts ?? []).map(({ assertion, result }) => [assertion, result]))
  return {
    title: clean(picture.goal.title, 200), asked: clean(picture.goal.text, 20_000), state: STATE[picture.goal.state], updated: picture.goal.updated, ends,
    agreed: (picture.contract?.assertions ?? []).map(({ id, title, behaviour }) => {
      const result = results.get(id)
      return { what: clean([title, behaviour].filter(Boolean).join(": "), 1_000), result: result === "pass" ? "works" : result === "fail" ? "does not work" : "not proven" }
    }),
  }
}

const safe = (text: string): string => text.replace(/[&<>"']/g, letter => `&#${letter.charCodeAt(0)};`)
const day = (at: Millis): string => new Date(at).toISOString().slice(0, 10)
const STYLE = "body{font:16px/1.6 system-ui,sans-serif;max-width:42rem;margin:3rem auto;padding:0 1.25rem;color:#1c1c1a;background:#fbfbf9}h1{font-size:1.6rem;line-height:1.25}h2{font-size:1.05rem;margin-top:2rem}p{white-space:pre-wrap;overflow-wrap:anywhere}li{margin:.4rem 0;overflow-wrap:anywhere}small{color:#6b6b66}@media(prefers-color-scheme:dark){body{color:#e9e9e4;background:#191917}small{color:#a3a39b}}"

/** One file without anything from elsewhere: no script, no picture, no address. */
export function asFile(goal: Shown): string {
  const agreed = goal.agreed.map(({ what, result }) => `<li>${safe(what)} <small>(${result})</small></li>`).join("")
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><meta name="viewport" content="width=device-width"><meta name="robots" content="noindex"><title>${safe(goal.title)}</title><style>${STYLE}</style></head><body><h1>${safe(goal.title)}</h1><p>${goal.state}</p><h2>What was asked</h2><p>${safe(goal.asked)}</p>${agreed ? `<h2>What was agreed</h2><ul>${agreed}</ul>` : ""}<p><small>As it was on ${day(goal.updated)}. Meant to be used until ${day(goal.ends)}.</small></p></body></html>\n`
}

export const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="robots" content="noindex"><title>Shown to you</title><link rel="stylesheet" href="/shared/page.css"></head><body><main id="goal"><p id="says">One moment.</p></main><noscript><p>This page needs JavaScript, because it closes when it may not be seen any more.</p></noscript><script src="/shared/page.js"></script></body></html>\n`
export const PAGE_CSS = STYLE
/**
 * Reads the secret from behind the "#", which no server gets, and keeps one connection open. The first line is the goal. When the connection says that
 * it is over, or cannot be made again, the page is emptied.
 */
export const PAGE_JS = `"use strict";
const main = document.getElementById("goal");
let tries = 0, seen = false;
const put = (tag, text, to = main) => { const made = document.createElement(tag); made.textContent = text; to.append(made); return made };
const empty = says => { main.replaceChildren(); put("p", says) };
const over = () => { document.title = "Not shown any more"; empty("This is not shown any more.") };
function show(goal) {
  main.replaceChildren(); document.title = goal.title;
  put("h1", goal.title); put("p", goal.state); put("h2", "What was asked"); put("p", goal.asked);
  if (goal.agreed.length) { put("h2", "What was agreed"); const list = put("ul", ""); for (const { what, result } of goal.agreed) { const line = put("li", what + " ", list); put("small", "(" + result + ")", line) } }
  put("small", "Shown until " + new Date(goal.ends).toLocaleString() + ".");
}
async function open() {
  const id = location.pathname.split("/")[2], secret = location.hash.slice(1);
  const answer = await fetch("/shared/" + id + "/open", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ secret, again: seen }) });
  if (!answer.ok) { if (answer.status >= 500 || answer.status === 429) throw new Error("later"); return over() }
  const reader = answer.body.getReader(), text = new TextDecoder(); let held = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) throw new Error("later");
    held += text.decode(value, { stream: true });
    for (let end; (end = held.indexOf("\\n")) >= 0;) { const line = held.slice(0, end); held = held.slice(end + 1); if (!line) continue; const said = JSON.parse(line); if (said.over) return over(); tries = 0; seen = true; show(said.goal) }
  }
}
const again = () => open().then(() => {}, () => { if (++tries > 5) return empty("The factory does not answer. Load the page again later."); setTimeout(again, 1000 * tries) });
again();
`

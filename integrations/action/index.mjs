// Gives a factory a goal from a workflow on GitHub. One file without packages, so that everybody can read what runs with their workflow.

import { createHash } from "node:crypto"
import { appendFileSync, readFileSync } from "node:fs"

const env = process.env
const input = name => (env[`INPUT_${name.toUpperCase()}`] ?? "").trim()
/** A mistake that a person can put right. Everything else is a fault in this file. */
class Stop extends Error {}
const stop = message => { throw new Stop(message) }

/** GitHub reads commands from what a step prints. A line that begins like one is made harmless. */
const say = text => console.log(String(text).replace(/^(\s*)::/gm, "$1: :"))
const output = (name, value) => { const end = `end_${createHash("sha256").update(`${value}${env.GITHUB_RUN_ID}${name}`).digest("hex")}`; if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, `${name}<<${end}\n${value}\n${end}\n`) }
/** Text of agents for a page: no mentions, no pictures, no links and no HTML, only what it says. */
export const harmless = text => String(text).replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g, "").replace(/@/g, "@\u200b").replace(/[\\`*_{}[\]()#+!|~]/g, "\\$&").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\b(https?):\/\//gi, "$1\\://")

export function duration(typed) {
  const found = /^(\d+(?:\.\d+)?)(s|m|h)$/.exec(typed)
  return found ? Number(found[1]) * { s: 1_000, m: 60_000, h: 3_600_000 }[found[2]] : stop(`at-most is a time such as 45m or 5h, not ${JSON.stringify(typed)}.`)
}

function addressOf(typed) {
  let url
  try { url = new URL(typed) } catch { stop(`factory is not an address: ${JSON.stringify(typed)}.`) }
  // The answer is a sign-in, so it never goes over a line that others can read. This computer is allowed for trying it out.
  if (url.protocol !== "https:" && !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)) stop("The address of the factory has to begin with https://.")
  if (url.username || url.password) stop("Leave names and passwords out of the address.")
  return url.origin
}

/** The title and the text. An issue is taken only when it got a label, because everybody can write an issue and only people of the project can put a label on it. */
export function wishOf(event, typed) {
  if (typed.title) return { title: typed.title, text: typed.text }
  if (event?.issue && event.action === "labeled") return { title: String(event.issue.title), text: typed.text || String(event.issue.body ?? "") }
  return stop(event?.issue ? "Without a title, this starts only when an issue gets a label: `on: { issues: { types: [labeled] } }`. Everybody can write an issue, and only people of the project can put a label on it." : "title is missing. What should be true when it is done?")
}

const base = { say, now: () => Date.now(), sleep: ms => new Promise(done => setTimeout(done, ms)) }

/** Everything the factory is asked. The sign-in holds for an hour, so it is made anew when it is over. */
export function factoryAt(origin, o = base) {
  let token = null
  async function signIn() {
    if (!env.ACTIONS_ID_TOKEN_REQUEST_URL) stop("GitHub gives this workflow no identity. Add `permissions: { id-token: write }` to the job.")
    const url = new URL(env.ACTIONS_ID_TOKEN_REQUEST_URL)
    url.searchParams.set("audience", `${origin}/mcp`)
    const given = await fetch(url, { headers: { authorization: `Bearer ${env.ACTIONS_ID_TOKEN_REQUEST_TOKEN}` }, signal: AbortSignal.timeout(20_000) })
    if (!given.ok) stop(`GitHub gave no identity (${given.status}).`)
    const { value } = await given.json()
    // From here on GitHub writes *** in its place, should anything ever print it.
    console.log(`::add-mask::${value}`)
    const answer = await fetch(`${origin}/oauth/token`, { method: "POST", redirect: "error", signal: AbortSignal.timeout(20_000), body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:token-exchange", subject_token: value, subject_token_type: "urn:ietf:params:oauth:token-type:jwt" }) })
    const body = await answer.json().catch(() => ({}))
    if (!answer.ok || !body.access_token) stop(`The factory did not let this workflow in${body.error_description ? `: ${body.error_description}` : ` (${answer.status}).`} An owner lets it in with: daychain programs:create --kind action --trusts '{"repository":"${env.GITHUB_REPOSITORY}","workflow":"${(env.GITHUB_WORKFLOW_REF ?? "").replace(/^[^/]+\/[^/]+\//, "").replace(/@.*$/, "")}"}'`)
    console.log(`::add-mask::${body.access_token}`)
    token = body.access_token
  }
  return async function call(method, path, { body, key, query, tries = 6 } = {}) {
    const url = new URL(`${origin}/api/v1${path}`)
    for (const [name, value] of Object.entries(query ?? {})) if (value !== undefined) url.searchParams.set(name, String(value))
    let signed = false
    for (let turn = 1; ; turn++) {
      if (!token) { await signIn(); signed = true }
      let answer
      // The same key: when an answer is lost on the way, asking again never does it twice.
      try { answer = await fetch(url, { method, redirect: "error", signal: AbortSignal.timeout(60_000), headers: { authorization: `Bearer ${token}`, accept: "application/json", "user-agent": "daychain-action", ...(body ? { "content-type": "application/json" } : {}), ...(key ? { "idempotency-key": key } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) }) } catch (error) {
        if (turn >= tries) stop(`The factory at ${origin} does not answer.`)
        await o.sleep(Math.min(60_000, 2_000 * 2 ** turn))
        continue
      }
      const data = await answer.json().catch(() => null)
      if (answer.status === 401 && !signed) { token = null; continue }
      if ((answer.status >= 502 || answer.status === 429 || data?.code === "running") && turn < tries) { await o.sleep(Math.min(60_000, Number(answer.headers.get("retry-after")) * 1_000 || 2_000 * 2 ** turn)); continue }
      if (!answer.ok) stop(data?.detail ? `${data.detail} ${data.next ?? ""}`.trim() : `The factory answered with ${answer.status}.`)
      return { status: answer.status, data }
    }
  }
}

/** The goal and how it ended. */
export async function giveGoal(call, wish, o = base) {
  const { project, wait, atMost } = wish, body = { project, title: wish.title, text: wish.text, ...(wish.budget === null ? {} : { budgetUsd: wish.budget }) }
  // One run of a workflow gives one goal, however often it is run again.
  const key = `action-${createHash("sha256").update(JSON.stringify([env.GITHUB_REPOSITORY, env.GITHUB_RUN_ID, env.GITHUB_JOB, body])).digest("hex").slice(0, 40)}`, until = o.now() + atMost
  const { project: _in, ...rest } = body, made = await call("POST", `/projects/${encodeURIComponent(project)}/goals`, { key, body: rest })
  const waitFor = async (of, till) => {
    for (let said = ""; ; ) {
      const seconds = Math.max(0, Math.min(45, Math.ceil((until - o.now()) / 1_000))), { data } = await call("GET", "/events/wait", { query: { of, project, until: till, seconds } })
      if (data.words && data.words !== said) { said = data.words; o.say(said) }
      if (data.reached || seconds === 0) return data
    }
  }
  let goal = made.data
  if (made.status === 202) {
    const ask = made.data
    o.say(`A person has to say yes first: daychain confirm ${ask.code}`)
    for (const line of ask.does ?? []) o.say(`  ${line}`)
    if (!wait) return { goal: "", state: "needs-yes", words: `A person has to say yes first. The code is ${ask.code}.` }
    const end = await waitFor(ask.code, "done")
    if (!end.reached) return { goal: "", state: "needs-yes", words: `Nobody has said yes yet. The code is ${ask.code}.` }
    const { data } = await call("GET", `/asks/${encodeURIComponent(ask.id)}`)
    if (data.state !== "yes" || !data.result?.id) return { goal: "", state: "failed", words: end.words }
    goal = data.result
  }
  o.say(`The goal is ${goal.id}.`)
  if (!wait) return { goal: goal.id, state: "started", words: `The factory works on ${goal.id}.` }
  // A question does not end it: people answer in their own time, and the work goes on.
  const end = await waitFor(goal.id, "done")
  return { goal: goal.id, state: end.reached ? (end.state === "failed" ? "failed" : "done") : end.state === "needs-you" ? "needs-you" : "waiting", words: end.words }
}

const TITLES = { started: "The factory has begun", done: "Done", failed: "It did not work out", "needs-you": "It needs a person", "needs-yes": "A person has to say yes first", waiting: "Still at work" }
export const report = (end, project) => [`### Daychain: ${TITLES[end.state]}`, "", `Project ${harmless(project)}${end.goal ? `, goal ${harmless(end.goal)}` : ""}`, "", ...harmless(end.words).split("\n").map(line => `> ${line}`), ""].join("\n")

async function main() {
  const origin = addressOf(input("factory")), project = input("project") || stop("project is missing."), typed = input("budget-usd"), budget = typed === "" ? null : Number(typed)
  if (budget !== null && !(budget > 0)) stop(`budget-usd is an amount in dollars, not ${JSON.stringify(typed)}.`)
  let event = null
  try { event = JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, "utf8")) } catch { /* Started by hand or by a clock: then the title is given. */ }
  const wish = { project, ...wishOf(event, { title: input("title"), text: input("text") }), budget, wait: input("wait") !== "false", atMost: duration(input("at-most") || "2h") }
  const end = await giveGoal(factoryAt(origin), wish)
  for (const name of ["goal", "state", "words"]) output(name, end[name])
  if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, report(end, project))
  if (input("comment") === "true") {
    const number = event?.issue?.number ?? event?.pull_request?.number
    if (!number) say("There is no issue to write into.")
    else {
      const answer = await fetch(`${env.GITHUB_API_URL ?? "https://api.github.com"}/repos/${env.GITHUB_REPOSITORY}/issues/${number}/comments`, { method: "POST", headers: { authorization: `Bearer ${input("github-token")}`, accept: "application/vnd.github+json", "content-type": "application/json" }, body: JSON.stringify({ body: report(end, project) }), signal: AbortSignal.timeout(20_000) })
      if (!answer.ok) say(`The comment could not be written (${answer.status}). The workflow needs \`permissions: { issues: write }\`.`)
    }
  }
  if (end.state === "failed") process.exitCode = 1
}

if (env.GITHUB_ACTIONS === "true" && process.argv[1]?.endsWith("index.mjs")) main().catch(error => {
  console.log(`::error::${(error instanceof Stop ? error.message : `A fault in this action: ${error?.message}`).replaceAll("%", "%25").replaceAll("\r", "%0D").replaceAll("\n", "%0A")}`)
  process.exitCode = 1
})

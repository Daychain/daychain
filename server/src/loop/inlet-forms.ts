// What other services send, as what reports.ts can make a report of. Each reader takes the few things that it knows and leaves the rest. Nothing in here
// decides what a report counts for: all of it is from outside, whoever says that they sent it.
//
// A message that something is over, or that all is well, is no report. It is said in the list of what came in, and nothing is noted.

import { sha256 } from "../../../engine/src/text"
import { quote } from "./words"

export type Form = "plain" | "github" | "sentry" | "standard"
export const FORMS: readonly Form[] = ["plain", "github", "sentry", "standard"]
/** The fields that sent() of reports.ts reads. `same`: what this one thing is called there, so that the next message about it only counts. */
export type Flat = { title: string; text?: string; severity?: string; kind?: string; same?: string; stack?: string; version?: string; hole?: true }
/** `says`: why nothing is noted, when there is nothing to note. */
export type Came = { type: string; reports: Flat[]; says: string }

type Fields = Record<string, unknown>
/** So many things out of one message, and so many fields of one. */
const THINGS = 20, FIELDS = 50
const OVER = "It says that something is over or works. Nothing was noted."
const fields = (value: unknown): Fields => (typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Fields) : {})
const many = (value: unknown): unknown[] => (Array.isArray(value) ? value.slice(0, THINGS) : [])
const word = (value: unknown): string => (typeof value === "string" ? value.trim() : typeof value === "number" || typeof value === "boolean" ? String(value) : "")
const pick = (of: Fields, ...names: string[]): string => names.map(name => (Object.hasOwn(of, name) ? word(of[name]) : "")).find(Boolean) ?? ""
const first = (text: string): string => text.split(/\r?\n/).map(line => line.trim()).find(Boolean) ?? ""
const nothing = (type: string, says: string): Came => ({ type, reports: [], says })
const one = (type: string, report: Flat): Came => ({ type, reports: [report], says: "" })
/** Only what somebody really said. */
const given = (report: Flat): Flat => Object.fromEntries(Object.entries(report).filter(([, value]) => value !== "" && value !== undefined)) as Flat

// ── What came over the line ──────────────────────────────────────────────────

/** `wrote`: it is a form that somebody filled in. */
export type Body = { value: unknown; wrote: boolean }
export async function bodyIn(raw: Buffer, type: string | null): Promise<Body> {
  const kind = (type ?? "").split(";")[0]!.trim().toLowerCase(), text = raw.toString("utf8")
  const found = (pairs: Iterable<[string, unknown]>): Fields => Object.fromEntries([...pairs].slice(0, FIELDS).map(([name, value]) => [name, typeof value === "string" ? value : "a file, which was not kept"]))
  if (kind === "multipart/form-data") try { return { value: found((await new Response(new Uint8Array(raw), { headers: { "content-type": type! } }).formData()) as unknown as Iterable<[string, unknown]>), wrote: true } } catch { return { value: text, wrote: false } }
  // curl calls everything a form that is given without a word about it.
  if (/^\s*[[{]/.test(text)) try { return { value: JSON.parse(text), wrote: false } } catch { /* a text that begins like that */ }
  if (kind !== "application/x-www-form-urlencoded" || !/^[^\s=&]+=/.test(text)) return { value: text, wrote: false }
  const pairs = found(new URLSearchParams(text)), inside = word(pairs["payload"])
  // GitHub and a few others put their JSON into a form.
  if (inside.startsWith("{")) try { return { value: JSON.parse(inside), wrote: false } } catch { /* a field with that name */ }
  return { value: pairs, wrote: true }
}

export function came(form: Form, headers: Headers, body: Body): Came {
  if (form === "github") return github(headers.get("x-github-event") ?? "", fields(body.value))
  if (form === "sentry") return sentry(headers.get("sentry-hook-resource") ?? "", fields(body.value))
  return form === "standard" ? standard(fields(body.value)) : plain(body.value, body.wrote)
}

// ── Anything: a monitor, a form of a website, curl ───────────────────────────

const TITLE = ["title", "summary", "subject", "message", "msg", "text", "description", "error", "body"], TEXT = ["text", "body", "message", "description", "details", "msg"]
const KEPT = ["kind", "severity", "same", "dedupe", "fingerprint", "stack", "version", "release"]
/** The words of monitors for "it works again". Not looked for in `state`, which in a form is where somebody lives. */
const isOver = (status: string): boolean => /^(resolved|up|ok|okay|recovered|healthy|operational|success|succeeded|passed|closed)$/i.test(status)

function plain(value: unknown, wrote: boolean): Came {
  if (typeof value === "string") return value.trim() ? one("report", { title: first(value), text: value.trim() }) : nothing("report", "There was nothing in it.")
  if (Array.isArray(value)) { const all = many(value).map(item => plain(item, wrote)); return { type: "report", reports: all.flatMap(({ reports }) => reports).slice(0, THINGS), says: all[0]?.says || "There was nothing in it." } }
  const all = fields(value), status = pick(all, "status")
  if (Array.isArray(all["alerts"])) return alerts(many(all["alerts"]).map(fields), pick(all, "title"))
  if (typeof all["heartbeat"] === "object") return monitor(fields(all["monitor"]), word(fields(all["heartbeat"])["status"]) === "1", pick(fields(all["heartbeat"]), "msg") || pick(all, "msg"))
  if (pick(all, "monitorFriendlyName")) return monitor({ name: all["monitorFriendlyName"], url: all["monitorURL"] }, pick(all, "alertType") === "2" || isOver(pick(all, "alertTypeFriendlyName")), pick(all, "alertDetails"))
  if (isOver(status)) return nothing("report", OVER)
  const from = TITLE.find(name => pick(all, name)), name = pick(all, "name"), title = from ? first(pick(all, from)) : [name, status].filter(Boolean).join(": ")
  const main = TEXT.find(name => pick(all, name) && (name !== from || pick(all, name) !== title))
  const rest = Object.entries(all).slice(0, FIELDS).flatMap(([name, value]) => { const says = word(value) || (typeof value === "object" && value !== null ? JSON.stringify(value) : ""); return !says || name === main || (name === from && main !== from) || KEPT.includes(name) ? [] : [`${name}: ${says}`] })
  if (!title && !rest.length) return nothing("report", "There was nothing in it.")
  const text = [main ? pick(all, main) : "", rest.join("\n")].filter(Boolean).join("\n\n")
  return one("report", given({
    title, text, severity: pick(all, "severity"), kind: pick(all, "kind"), stack: pick(all, "stack"), version: pick(all, "version", "release"),
    // Two people who both write "A question" ask two things. A machine that says the same line again means the same.
    same: pick(all, "same", "dedupe", "fingerprint") || (wrote || pick(all, "email", "subject") ? `words:${sha256(`${title}\n${text}`).slice(0, 24)}` : ""),
  }))
}
/** Prometheus and Grafana. */
function alerts(all: Fields[], title: string): Came {
  const firing = all.filter(alert => !isOver(pick(alert, "status")))
  if (!firing.length) return nothing("alert", OVER)
  return { type: "alert", says: "", reports: firing.map(alert => { const says = fields(alert["annotations"]), label = fields(alert["labels"]), name = pick(label, "alertname"); return given({ title: pick(says, "summary", "title") || name || title, text: pick(says, "description", "message"), same: `alert:${name}:${pick(alert, "fingerprint")}` }) }) }
}
/** Uptime Kuma and UptimeRobot. */
function monitor(what: Fields, up: boolean, says: string): Came {
  const name = pick(what, "name", "url") || "Something that is watched"
  return up ? nothing("monitor", OVER) : one("monitor", given({ title: `${name} does not answer`, text: [says, pick(what, "url")].filter(Boolean).join("\n"), same: `monitor:${pick(what, "id") || name}` }))
}

// ── GitHub ───────────────────────────────────────────────────────────────────

const FAILED = /^(failure|timed_out|startup_failure|error)$/
function github(event: string, all: Fields): Came {
  const action = pick(all, "action"), type = [event, action].filter(Boolean).join(".") || "message", main = pick(fields(all["repository"]), "default_branch")
  if (event === "ping") return nothing(type, "GitHub said hello. The address and the key are right.")
  /** A run on the branch of somebody who is still working on it is no fault of the project. */
  const run = (what: string, of: Fields, branch: string, commit: string): Came => {
    const how = pick(of, "conclusion", "state"), name = pick(of, "name", "context") || pick(fields(of["app"]), "name") || "A run"
    if (!how || how === "pending") return nothing(type, "It has not ended yet. Nothing was noted.")
    if (!FAILED.test(how)) return nothing(type, OVER)
    if (main && branch && branch !== main) return nothing(type, `It failed on the branch ${quote(branch, 60)}, which is not the main one. Nothing was noted.`)
    return one(type, given({ title: `${what} ${quote(name, 100)} failed`, text: [pick(fields(of["output"]), "title", "summary") || pick(of, "description", "display_title"), pick(of, "html_url", "target_url")].filter(Boolean).join("\n"), same: `${what}:${name}`, version: commit }))
  }
  if (event === "workflow_run") { const of = fields(all["workflow_run"]); return run("The workflow", of, pick(of, "head_branch"), pick(of, "head_sha")) }
  if (event === "check_run") { const of = fields(all["check_run"]), suite = fields(of["check_suite"]); return run("The check", of, pick(suite, "head_branch"), pick(of, "head_sha")) }
  if (event === "status") return run("The check", all, many(all["branches"]).map(branch => pick(fields(branch), "name")).find(name => name === main) ?? pick(fields(many(all["branches"])[0]), "name"), pick(all, "sha"))
  if (event === "deployment_status") { const of = fields(all["deployment_status"]), at = fields(all["deployment"]); return run("Going live at", { ...of, name: pick(of, "environment") }, "", pick(at, "sha")) }
  if (event === "issues" && /^(opened|reopened)$/.test(action)) { const of = fields(all["issue"]); return one(type, given({ title: pick(of, "title"), text: pick(of, "body"), same: `issue:${pick(of, "number")}` })) }
  if (/^(dependabot|code_scanning|secret_scanning)_alert$/.test(event) && /^(created|reopened|appeared_in_branch|reintroduced)$/.test(action)) {
    const of = fields(all["alert"]), hole = fields(of["security_advisory"]), rule = fields(of["rule"]), kind = pick(of, "secret_type_display_name", "secret_type")
    return one(type, given({ title: pick(hole, "summary") || pick(rule, "description") || (kind ? `A key stands in the repository: ${kind}` : "GitHub found a hole in security"), text: [pick(hole, "description"), pick(of, "html_url")].filter(Boolean).join("\n"), same: `${event}:${pick(of, "number")}`, hole: true }))
  }
  return nothing(type, `Nothing is made of ${quote(type, 60)}. Failed runs, new issues and alerts are noted.`)
}

// ── Sentry ───────────────────────────────────────────────────────────────────

const LEVELS: Record<string, string> = { fatal: "2", error: "2", warning: "1", info: "0", debug: "0" }
function sentry(resource: string, all: Fields): Came {
  const action = pick(all, "action"), type = [resource, action].filter(Boolean).join(".") || "error", data = fields(all["data"])
  if (resource === "installation") return nothing(type, "Sentry said hello. The address and the key are right.")
  if (resource === "metric_alert") {
    const rule = fields(fields(data["metric_alert"])["alert_rule"]), name = pick(data, "description_title") || pick(rule, "name")
    return isOver(action) ? nothing(type, OVER) : one(type, given({ title: name || "A number at Sentry is out of its limits", text: [pick(data, "description_text"), pick(data, "web_url")].filter(Boolean).join("\n"), same: `alert:${pick(rule, "id") || name}` }))
  }
  // An issue there is opened and closed. An error and an alert are single events of one.
  if (resource === "issue" && !/^(created|unresolved)$/.test(action)) return nothing(type, action === "resolved" ? OVER : `Nothing is made of ${quote(type, 60)}. New errors are noted, and those that came back.`)
  // The older way of Sentry sends the same things without the envelope.
  const issue = fields(data["issue"]), event = [data["event"], data["error"], all["event"]].map(fields).find(found => Object.keys(found).length) ?? {}, about = fields(issue["metadata"])
  const thrown = fields(many(fields(event["exception"])["values"]).at(-1)), named = (of: Fields): string => [pick(of, "type"), pick(of, "value")].filter(Boolean).join(": ")
  const title = pick(issue, "title") || pick(event, "title") || named(thrown) || pick(all, "message", "culprit") || named(about)
  if (!title) return nothing(type, "There was no error in it that can be read.")
  // The place where it happened stands last, and what is not of the project itself says little.
  const trace = fields(thrown["stacktrace"])["frames"], frames = (Array.isArray(trace) ? trace.slice(-THINGS).reverse() : []).map(fields), own = frames.filter(({ in_app }) => in_app === true)
  const where = (own.length ? own : frames).map(frame => `at ${pick(frame, "function") || "?"} (${pick(frame, "filename", "module") || "?"}:${pick(frame, "lineno") || "?"})`)
  const link = pick(issue, "web_url", "permalink") || pick(event, "web_url") || pick(all, "url"), id = pick(issue, "id") || pick(event, "issue_id") || pick(all, "id")
  return one(type, given({ title, text: [pick(issue, "culprit") || pick(event, "culprit") || pick(all, "culprit"), link].filter(Boolean).join("\n"), stack: where.length ? [title, ...where, ...(link ? [link] : [])].join("\n") : "", severity: LEVELS[pick(issue, "level") || pick(event, "level") || pick(all, "level")] ?? "", version: pick(event, "release"), same: id ? `issue:${id}` : "" }))
}

// ── Standard Webhooks ────────────────────────────────────────────────────────

function standard(all: Fields): Came {
  const type = pick(all, "type", "eventType", "event") || "message", inside = fields(all["data"])
  if (/[._](resolved|recovered|closed|ok|up|succeeded|success|passed)$/i.test(type)) return nothing(type, OVER)
  const found = plain(Object.keys(inside).length ? inside : Object.fromEntries(Object.entries(all).filter(([name]) => !["type", "timestamp"].includes(name))), false)
  if (!found.reports.length) return found.says === OVER ? { ...found, type } : one(type, { title: type })
  return { ...found, type, reports: found.reports.map(report => (report.title ? report : { ...report, title: type })) }
}

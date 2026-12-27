// Finds operations by the words somebody uses. No model: the words of the catalogue, their beginnings, how rare each is, and a small list of
// words that people say and the catalogue does not.

import { all, commandName, isBuilt, operation, type Name } from "../operations"

/** Said by people, and what it is called here. Keys and values are compared after `stem`. */
const SAID = new Map(Object.entries({
  undo: "undo back revert", revert: "undo back", rollback: "roll back release", again: "again retry", redo: "retry again", rerun: "retry run again", repeat: "retry again", restart: "restart start again",
  stop: "stop pause cancel", halt: "pause stop", hold: "pause hold", freeze: "pause", abort: "cancel stop", kill: "stop cancel", continue: "resume go", unpause: "resume",
  delete: "remove deletes", erase: "remove deletes forget", drop: "cancel drops", trash: "remove", archive: "archive", disable: "switch off pause", enable: "switch on", turn: "switch",
  cost: "spending cost", spend: "spending cost", spent: "spending cost", money: "spending cost dollars", price: "spending cost price", bill: "spending cost", budget: "limits spend budget", expensive: "spending cost", usage: "spending used usage", tokens: "spending tokens",
  approve: "approve yes", accept: "approve accept yes", confirm: "settle yes confirm", agree: "agree yes", permit: "allow approve", reject: "reject back dismiss", decline: "dismiss settle no", refuse: "reject dismiss",
  who: "agents people records", working: "agents list now", busy: "agents does now", worker: "agents worker", team: "people agents", member: "people", user: "people person", colleague: "people invites", invite: "invites", share: "shares",
  login: "accounts sign_in signed", signin: "accounts sign_in signed", password: "secrets proofs word", key: "secrets keys", credential: "secrets", apikey: "secrets keys", token: "tokens sign secrets", env: "secrets settings",
  deploy: "releases go_live live customers", ship: "releases go_live live", publish: "publishing releases go_live", production: "releases live customers", launch: "releases go_live", pr: "publishing pull request", pullrequest: "publishing pull request", github: "publishing forge", merge: "merges merge", diff: "diff lines change", patch: "diff change files", code: "diff change code", review: "changes findings judge remark",
  test: "checks validations run tests", verify: "verify validations check", screenshot: "proof pictures", picture: "proof pictures", evidence: "proof", video: "proof recordings", log: "logs log records", logs: "logs log", error: "trouble wrong faults findings", bug: "findings faults signals report", broken: "trouble doctor wrong", problem: "trouble doctor wrong", health: "doctor health", debug: "doctor why",
  schedule: "automations time itself", cron: "automations time itself", weekly: "automations", nightly: "automations", daily: "day automations", trigger: "automations", recurring: "automations",
  notify: "notices webhooks told", notification: "notices told", alert: "notices told", slack: "connectors add service", webhook: "webhooks", mcp: "connectors tool", integration: "connectors", connect: "connectors connect", plugin: "plugins", extension: "plugins", skill: "skills parts skill", tool: "connectors tool",
  chat: "chats orchestrator says", talk: "message says chats", tell: "message tells", ask: "questions chats says", reply: "answer message", comment: "comments remark", note: "memory notes issues", remember: "memory remember", lesson: "improvements lesson memory", learn: "improvements learned", knowledge: "memory",
  history: "records record list", audit: "records record", activity: "events records happens", changed: "since changed events", news: "since events", new: "create since", make: "create makes", add: "create add adds", start: "create start", begin: "create begins", plan: "plans plan", see: "shows get list", look: "shows get", show: "shows get", open: "open list", waiting: "waiting questions", stuck: "why waits blocked", blocked: "why waits before", why: "why", faster: "models routing", model: "models providers routing model", switch: "switch change", rename: "rename name", config: "settings setting", configure: "settings change", preference: "settings", option: "settings", limit: "limits limit", quota: "limits used", backup: "backups copy", restore: "restore back", update: "updates newer change", upgrade: "updates upgrade newer", version: "updates version about",
  install: "install plugins", repo: "projects repository", repository: "projects repository publishing", project: "projects project", feature: "goals create goal", idea: "goals wishes goal", work: "goals work", job: "jobs long", permission: "programs autonomy allow", access: "programs people", handoff: "hand_over hands", handover: "hand_over hands", takeover: "take_over", summary: "status words", progress: "status goals", report: "status report", overview: "status", state: "status state", doing: "status does now",
  decide: "decisions settled", decided: "decisions settled", block: "stop shuts", ban: "stop shuts", did: "records", waits: "questions asks list list decide", every: "automations create", monday: "automations", morning: "automations", night: "automations", wrong: "trouble wrong", running: "status list now runs", good: "outcomes well", quality: "outcomes well", raise: "set change limits", increase: "set change limits", lower: "set change limits", off: "pause switch", sandbox: "agents closed computer", container: "computers closed computer", server: "webhooks address factory", address: "webhooks address",
}))
const QUIET = new Set("a an the of to for in on at by it its is are was be been do does did i me my we our you your what which that this these those there and or not no so with from into can could should would will want need please how much many some any all let have has had get gets got if when where then than as about out up off over more most one thing something them they their".split(" "))

/** The beginning that a word shares with its other forms. */
export const stem = (word: string): string => {
  const cut = word.replace(/(?:ies)$/, "y").replace(/(?:sses)$/, "ss").replace(/([^s])s$/, "$1")
  return cut.length > 5 ? cut.replace(/(?:ing|ed)$/, "").replace(/([bdgmnprt])\1$/, "$1") : cut
}
const wordsIn = (text: string): string[] => text.toLowerCase().replace(/([a-z])['’]s\b/g, "$1").split(/[^a-z0-9]+/).filter(Boolean)

/** What people call something that the catalogue says in other words. As much worth as the name. */
const ALSO: Partial<Record<Name, string>> = {
  "improvements.list": "what should be fixed better next first improve product improvements", "improvements.set": "repair fix improve things automatically by itself repairing", "issues.list": "github issues read", "issues.connect": "connect github issues",
  "signals.report": "something is broken wrong does not work bug problem complain report", "issues.switch": "github issues on off write there", "issues.preview": "github issues texts show before", "improvements.sort": "several many at once put aside understood",
  "questions.correct": "take back my answer that I gave", "validations.list": "proof proven shown passed failed agreed behaviours of a goal work",
  // Until one can write to anybody, only an agent at work hears something, and `agents.message` is what tells it.
  ...(isBuilt(operation("messages.post")) ? { "messages.post": "message say tell ask write talk send reply to an agent colleague person somebody room channel", "messages.list": "read messages what was said in a room channel", "messages.get": "what became of my wish message answer" } : {}),
  // It has what each goal cost, and is the only one that has it until the money can be split by goal.
  ...(isBuilt(operation("spending.split")) ? {} : { "goals.list": "each goal cost per goal" }),
}
/** Of two that fit as well, the one that people have words for is meant, in the order from above. */
const meant = Object.keys(ALSO), usual = (name: Name): number => (name in ALSO ? meant.indexOf(name) : meant.length)
type Known = { name: Name; words: Map<string, number> }
/** How much a word counts by where it stands: the name most, then the sentence, then the rest. */
const index: Known[] = all.map(([name, it]) => {
  const words = new Map<string, number>(), add = (text: string, weight: number): void => { for (const word of wordsIn(text)) { const key = stem(word); if (!QUIET.has(word)) words.set(key, Math.max(words.get(key) ?? 0, weight)) } }
  add(ALSO[name] ?? "", 2.6); add(it.more ?? "", 0.6); add(Object.keys(it.in.properties ?? {}).join(" "), 0.7); add(it.undo ?? "", 0.3)
  add(it.does.split(".").slice(1).join("."), 1); add(it.does.split(".")[0]!, 1.8)
  add(`${commandName(name)} ${it.command.short ?? ""}`, 2); add(name.split(".")[1]!, 2.6); add(name.split(".")[0]!, 2.6)
  return { name, words }
})
const seen = new Map<string, number>()
for (const { words } of index) for (const word of words.keys()) seen.set(word, (seen.get(word) ?? 0) + 1)
const rare = (word: string): number => Math.log(1 + index.length / (1 + (seen.get(word) ?? 0)))

/** The best first. Without words: all of them, in the order of the catalogue. */
export function findOperations(words: string | null, o: { among: readonly Name[]; area?: string; effect?: "reads" | "changes" }): { name: Name; score: number }[] {
  const among = new Set(o.among), fits = index.filter(({ name }) => among.has(name) && (!o.area || name.startsWith(o.area)) && (!o.effect || operation(name).effect === o.effect))
  const text = words?.trim().toLowerCase().replace(/\b(log|sign) in\b/g, "$1in") ?? "", given = wordsIn(text), said = given.filter(word => !QUIET.has(word) || SAID.has(word))
  if (!given.length) return fits.map(({ name }) => ({ name, score: 0 }))
  // What was said counts fully, what it means here a little less. Two words that mean the same count more than one.
  const wanted = new Map<string, number>(), want = (word: string, weight: number): void => { const key = stem(word); wanted.set(key, Math.min(1.5, (wanted.get(key) ?? 0) + weight)) }
  for (const word of said) {
    if (!QUIET.has(word)) want(word, 1)
    for (const other of (SAID.get(word) ?? SAID.get(stem(word)) ?? "").split(/[ _]/).filter(Boolean)) want(other, 0.75)
  }
  const asName = text.replace(/[\s:.]+/g, ".").replaceAll("-", "_")
  return fits.map(({ name, words: known }) => {
    let score = name === text || name === asName || commandName(name) === text ? 100 : 0, met = 0
    for (const [word, weight] of wanted) {
      let best = known.get(word) ?? 0
      // Half a word finds it as well: "autom" is on its way to "automations".
      if (!best && word.length > 3) for (const [other, value] of known) if (other.startsWith(word) || (other.length > 3 && word.startsWith(other))) best = Math.max(best, value * 0.7)
      if (best) { met++; score += best * weight * rare(word) }
    }
    // Whether it works yet counts for nothing here. Something else that works is not what was asked for.
    return { name, score: score * (1 + 0.1 * (met - 1)) }
  }).filter(it => it.score > 0).sort((a, b) => b.score - a.score || usual(a.name) - usual(b.name) || (a.name < b.name ? -1 : 1))
}

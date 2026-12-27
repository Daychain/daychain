// What an operation says about itself, for somebody who has never seen its name. The catalogue is written for four readers at
// once: the names of other operations, commands and headers in it are for the other three.

import { isName, needs, operation, waitsFor, type Name } from "../../../api/operations"

/** Its sentence without the full stop, as it stands in a list. With which other operation it goes is for a program. */
export const sayOf = (name: Name): string => operation(name).does.replace(/\.$/, "").replace(/,? (?:with|by|see) (?:the text that )?[a-z]+\.[a-z_]+(?: showed)?$/, "")
const large = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1)

/** The first word of a sentence, as the word on a button: "Gives" is "Give". */
const bare = (verb: string): string => verb.replace(/ies$/, "y").replace(/(ch|sh|ss|x|o)es$/, "$1").replace(/([^s])s$/, "$1")

/** Buttons whose sentence does not shorten by itself. */
const PRESS: Partial<Record<Name, string>> = {
  "updates.install": "Change over to this version", "updates.go_back": "Go back to the version before", "backups.create": "Make a copy now", "backups.set_word": "Make a recovery word", "backups.open_keys": "Open the keys", "backups.check": "Try this copy out", "backups.restore": "Put the factory back to this copy",
  "factory.rename": "Rename the factory", "factory.restart": "Start it again", "factory.change_settings": "Change these settings", "projects.setup": "Send the answers", "projects.place": "Say where it is", "projects.restore": "Take it back out",
  "projects.remove": "Delete this project", "products.open": "Open the product", "products.close": "Close it", "products.remark": "Say what is wrong", "work.pause": "Pause the work", "work.resume": "Let work go on", "work.hand_over": "Hand it over",
  "work.take": "Take it out", "work.return": "Give it back", "goals.change": "Change the goal", "goals.finish": "Accept it and end the goal", "goals.resume": "Let the goal go on", "contracts.propose": "Propose it", "contracts.agree": "Agree to exactly this",
  "plans.approve": "Say yes to the plan", "plans.reject": "Send the plan back", "tasks.change": "Change the task", "tasks.split": "Split the task", "tasks.depend": "Set what it waits for", "tasks.assign": "Give it to this model",
  "attempts.forget": "Delete the text", "agents.message": "Tell it", "agents.take_over": "Take over", "agents.give_back": "Give it back", "changes.approve": "Say yes to this change", "changes.send_back": "Send it back", "changes.undo": "Take the change back",
  "merges.approve": "Take it into the project", "comments.add": "Write the remark", "comments.settle": "It is dealt with", "validations.run": "Check it all again", "findings.settle": "Settle the finding", "checks.run": "Run the check", "publishing.connect": "Connect it",
  "publishing.open": "Open a pull request", "publishing.settle": "Look at it again", "releases.prepare": "Put a release together", "releases.word": "Change the lines", "releases.go_live": "Put it live", "releases.refuse": "Do not put it live",
  "releases.roll_back": "Go back to the one before", "places.look": "Look at the server", "places.create": "Make the place", "places.change": "Change the place", "places.start": "Let it go on", "places.allow_alone": "Allow exactly this", "places.remove": "Close it for good",
  "domains.add": "Give it this address", "domains.check": "Look at the entries", "domains.remove": "Take the address away", "copies.create": "Make a copy now", "copies.check": "Try this copy out", "copies.restore": "Put this copy back",
  "questions.answer": "Send the answer", "questions.correct": "Change the answer", "questions.assign": "Give the question to them", "questions.remind": "Remind them", "questions.put_aside": "Put it aside", "chats.create": "Begin a conversation",
  "chats.send": "Say it", "chats.stop": "Stop the answer", "chats.change": "Change the conversation", "chats.branch": "Begin a new one from there", "chats.queue": "Put them in this order", "proposals.confirm": "Say yes to it", "proposals.dismiss": "Say no to it",
  "messages.post": "Say it", "messages.change": "Change the message", "messages.remove": "Delete the message", "messages.react": "Put the sign on it", "messages.read": "I have read up to here", "channels.create": "Make the channel", "channels.change": "Change the channel",
  "channels.join": "Go in", "channels.leave": "Go out", "shares.create": "Make a link", "shares.end": "End the link", "notices.change": "Change my notices", "notices.mute": "Be quiet about it", "notices.read": "I have seen them", "me.look": "I have seen it all",
  "people.assign": "Let them decide", "invites.create": "Make an invite", "invites.approve": "Let the device in", "tokens.create": "Make a sign-in", "tokens.revoke": "End the sign-in", "devices.sign_out": "Sign the device out", "programs.create": "Let it in",
  "programs.change": "Change what it may do", "programs.give": "Allow it this", "programs.renew": "Give it a new sign-in", "programs.stop": "Shut it out", "programs.start": "Let it in again", "providers.test": "Ask whether it answers", "accounts.sign_in": "Start the sign-in",
  "providers.add": "Add it", "models.name": "Give it this name", "models.try": "Try the model", "routing.set": "Use these models", "breakers.reset": "Try it again now", "parts.create": "Make it", "parts.change": "Change it", "parts.eject": "Copy it to my files",
  "parts.upgrade": "Change the files over", "parts.test": "Try it out", "scorers.run": "Let it judge", "benchmarks.run": "Run it", "imports.add": "Build on it", "imports.remove": "Stop building on it", "autonomy.set": "Set it", "settings.set": "Change the setting",
  "settings.reset": "Set it back", "limits.set": "Set the limit", "limits.give": "Set the limit", "approvals.give": "Say yes to exactly this", "approvals.withdraw": "Take the yes back", "automations.create": "Make the automation", "automations.pause": "Let it rest",
  "automations.resume": "Let it run again", "automations.run": "Run it once", "inlets.create": "Make the address", "signals.report": "Report it", "issues.create": "Make an issue of it", "issues.connect": "Connect them", "issues.change_key": "Use this key", "issues.switch": "Switch it", "issues.write_again": "Let it write there again", "improvements.later": "Not now", "improvements.repaired": "It was repaired", "improvements.keep_here": "Say where it may go", "improvements.set": "Let them begin this way", "issues.link": "Tie them together", "issues.sync": "Take over what changed",
  "improvements.edit": "Change the improvement", "improvements.start": "Make a goal of it now", "improvements.decline": "Put it aside", "improvements.open": "Bring it back", "improvements.place": "Put it there", "improvements.join": "They are the same",
  "improvements.unjoin": "Take them apart", "lessons.propose": "Look for lessons", "lessons.adopt": "Take the lesson over", "lessons.measure": "Compare before and after", "lessons.retire": "Take it out of use", "connectors.add": "Connect it",
  "connectors.change": "Change the connection", "connectors.test": "Try it", "connectors.allow": "Allow exactly this", "connectors.remove": "Take it away", "plugins.install": "Take over exactly this", "plugins.update": "Change over to it", "plugins.switch": "Switch it",
  "plugins.remove": "Take it away", "wishes.add": "Say it", "wishes.build": "Let the factory make it", "wishes.settle": "Settle it", "wishes.undo": "Take it out again", "library.save": "Keep the words", "library.use": "Fill it in", "secrets.prepare": "Write it down",
  "secrets.change": "Change what it is for", "secrets.sign_in": "Sign in", "secrets.test": "Try whether it works", "secrets.remove": "Delete the secret", "memory.write": "Write it down", "memory.adopt": "Take it over", "memory.dispute": "Say that it is wrong",
  "memory.restore": "Bring it back", "memory.retire": "Take it out of use", "records.export": "Write the file", "webhooks.create": "Tell this address", "webhooks.change": "Change the webhook", "webhooks.renew": "Give it a new key", "webhooks.send_again": "Send it again",
  "webhooks.remove": "Tell it nothing more", "calls.run": "Do all of it", "jobs.stop": "Stop it",
}

/** What the button of an operation says: what happens, and never only "yes". */
export function pressOf(name: Name): string {
  const it = operation(name)
  if (it.gives === "file") return "Save the file"
  if (it.effect === "reads") return "Look it up"
  if (PRESS[name]) return PRESS[name]
  const [verb = "", ...rest] = it.does.split(/[,.:;]/)[0]!.split(" ")
  const short = [bare(verb), ...rest].join(" ").replace(/ (?:that|which|so that|who|and|or) .*$/, "")
  return short.length > 3 && short.length <= 40 ? short : "Do it"
}

/** Whether a sentence is for somebody at a terminal or for a program. */
const DEEP = /`|\bheader\b|\bsocket\b|\bcall(?:s|ed)?\b(?! costs)|\bPOST\b|standard input|\bdigest\b|\bthe command\b|\bdaychain\b [a-z]+:|Standard Webhooks|\bterminal\b|\bjob's result\b|known agent programs|headings|\bbytes\b|base64|SHA-256|hh:mm|\bthe code "|\bids?\b|no sign-in|answers at once|when this answers|client contract|^They go when/i
/** The name of a field or a header. Firms write themselves like that too. */
const CODED = /(?<!\b(?:Git|Open))(?<=[a-z])[A-Z]|\b[a-z]+_[a-z]+\b/
const NAMED = /\b([a-z]+\.[a-z]+(?:_[a-z]+)*)\b/g
const namesIn = (text: string): string[] => [...text.matchAll(NAMED)].map((found) => found[1]!)
const deep = (sentence: string): boolean => DEEP.test(sentence) || CODED.test(sentence) || namesIn(sentence).some((name) => isName(name) || /^(?:autonomy|budgets|limits)\./.test(name))

/** The sentences of the service, one by one. A full stop inside a word or a number ends none. */
const sentencesIn = (text: string): string[] => text.split(/(?<=[.!?])\s+(?=[A-Z0-9"`])/).filter(Boolean)

/** What else one has to know: in plain words, and beside it what only somebody at a terminal or a program needs. */
export function moreOf(name: Name): { plain: string; deep: string } {
  const all = sentencesIn(operation(name).more ?? "")
  return { plain: all.filter((each) => !deep(each)).join(" "), deep: all.filter(deep).join(" ") }
}

/** Words that say nothing by themselves about a field. */
const FILLING = new Set("a an the of or and to in on by as at for from with it its this that these those one ones only which what who whose whether is are be does do can has have when where how more also some any yes no new existing chosen your list name use used".split(" "))
const wordsIn = (text: string): string[] => (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).map((word) => word.replace(/(?:es|s)$/, ""))
/** Whether a sentence says more than the label above it: "The goal." below "Goal" does not. */
const adds = (label: string, sentence: string): boolean => {
  if (/^Left (?:out|empty)\b|^Empty:/.test(sentence)) return true
  const known = new Set([...wordsIn(label), ...[...FILLING].flatMap(wordsIn)])
  return new Set(wordsIn(sentence).filter((word) => !known.has(word))).size >= 2
}

/** The help of a field: what its label does not say already. "Null", "false" and "left out" are for programs. */
export function helpOf(text: string, label = ""): string {
  return sentencesIn(text)
    .filter((each) => !/^(?:Null|False|True)\b|^[a-z]+: /.test(each) && !deep(each.replace(/, by its id\b/, "")) && adds(label, each.replace(/, by its id\b/, "")))
    .map((each) => each.replace(/^Left out: /, "Left empty: ").replace(/^Empty: /, "Left empty: ").replace(/, by its id\b/, "").replace(/\bLeft out only\b/, "Left empty only").replace(/\bLeft out where\b/, "Left empty where"))
    .join(" ")
}

/** Why a person is asked, and when, without the names of settings. */
const plainly = (text: string): string => text.replace(/the setting autonomy\.\w+ says ask/g, "your factory is set to ask a person here").replace(/^It goes with [\w.]+$/, "A program could keep something from its person")
export function askedOf(name: Name): { why: string; when: string | null; never: boolean } | null {
  const it = operation(name).person
  return it ? { why: large(plainly(it.why.replace(/\.$/, ""))), when: it.when ? plainly(it.when) : null, never: it.ask === false } : null
}

export type Back = { is: "nothing" } | { is: "never"; why: string } | { is: "by"; name: Name } | { is: "yes" }
/** How it is taken back. */
export function backOf(name: Name): Back {
  const it = operation(name)
  if (it.effect === "reads") return { is: "nothing" }
  if (it.final) return { is: "never", why: it.final }
  return it.undo && it.undo !== name && isName(it.undo) ? { is: "by", name: it.undo } : { is: "yes" }
}

/** What the service still needs before it can do this, a sentence for each. Empty when it works. */
export const waitingFor = (name: Name): string[] => [...new Set(waitsFor(operation(name)).map((id) => needs[id].says))]

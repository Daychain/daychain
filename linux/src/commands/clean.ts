// Takes secrets out of lines of a log: those that this server keeps for the factory, and whatever has the form of one.

import { hideInText } from "../../../engine/src/computer/secrets"

const HIDDEN = "[hidden]"
/** A shorter value would take ordinary words out of the lines. */
const LEAST = 6

/** Colours, and characters that nobody sees or that turn the reading direction around. They go first: with one of them inside, a secret does not look like one. */
const COLOUR = /\x1b(?:\[[0-?]*[ -/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\)?)/g
const UNSEEN = /[\p{Cc}\p{Default_Ignorable_Code_Point}\u2028-\u202E\uFFF9-\uFFFB]/gu
const seen = (text: string): string => text.replace(COLOUR, "").replace(UNSEEN, letter => (letter === "\n" ? "\n" : letter === "\t" ? "  " : ""))

const BASIC = /\b(Basic\s+)([A-Za-z0-9+/_-]{4,}={0,2})/gi, RANDOM = /(?<![\w+/=.-])[A-Za-z0-9+/]{48,}={0,2}(?![\w+/=.-])/g
const isRandom = (run: string): boolean => run.length >= 48 && !run.startsWith("/") && /[a-z]/.test(run) && /[A-Z]/.test(run) && /\d/.test(run)
/** What stands in the first pair of brackets is no secret and stays. */
const FORMS = [
  /-----BEGIN [A-Z ]*PRIVATE KEY(?: BLOCK)?-----.*/gs,
  /\b(?:sk|pk|rk|gh[pousr]|github_pat|glpat|npm|pypi|whsec|xox[abeoprs]|AKIA|ASIA|AIza|hf|dc)[-_]?[A-Za-z0-9_-]{16,}/g,
  /\b(Bearer\s+)\S+/gi,
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g,
  // A code for the app.
  /\b[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}\b/g,
  // A sign-in in an address, and what follows a name that says what it is.
  /(?<![a-z0-9+.-])([a-z][a-z0-9+.-]*:\/\/)[^\s/@"'<>]+(?=@)/gi,
  /([?&](?:code|state|sig|signature|key|token)=)[^\s"'&]+/gi,
  /((?:api[_-]?key|access[_-]?key|private[_-]?key|token|password|passwd|passphrase|secret|authorization)["']?\s*[=:]\s*["']?)[^\s"',}]{6,}/gi,
]
const withoutForms = (text: string): string => FORMS.reduce((left, form) => left.replace(form, (_, lead) => `${typeof lead === "string" ? lead : ""}${HIDDEN}`), text
  // "Basic" is also a word. What follows it is a sign-in when a name and a password are in it.
  .replace(BASIC, (all, lead: string, value: string) => (Buffer.from(value, "base64").includes(":") ? lead + HIDDEN : all)))
  .replace(RANDOM, run => (isRandom(run) ? HIDDEN : run))

const BEGIN = /-----BEGIN [A-Z ]*PRIVATE KEY/, END = /-----END [A-Z ]*PRIVATE KEY/, OF_A_KEY = /^[A-Za-z0-9+/]+={0,2}$/
/** A private key takes many lines, of which the first or the last ones may lie outside of what was asked for. */
function ofKeys(lines: string[]): Set<number> {
  const found = new Set<number>()
  let inside = false
  lines.forEach((line, i) => {
    if (BEGIN.test(line)) inside = true
    else if (END.test(line)) inside = false
    if (OF_A_KEY.test(line) && (inside || found.has(i - 1) || isRandom(line))) found.add(i)
  })
  for (let i = lines.length - 2; i >= 0; i--) if (OF_A_KEY.test(lines[i]!) && (found.has(i + 1) || END.test(lines[i + 1]!))) found.add(i)
  return found
}

export function withoutSecrets(known: string[], lines: string[]): string[] {
  const hide = hideInText(known.flatMap(value => [value.trim(), ...value.split(/\r?\n/)]).filter(value => value.length >= LEAST && !value.startsWith("-----"))), shown = lines.map(seen), keys = ofKeys(shown)
  return shown.map((line, i) => (keys.has(i) ? HIDDEN : withoutForms(hide(line))))
}

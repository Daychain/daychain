// Outside text is cleaned harder than our own before it is stored or shown to a
// model: besides secrets with a known form, everything that is named as one and
// every address goes. publish/scan.ts knows the forms.
//
// Strangers choose these texts and their length. So no pattern here may start
// anew at every letter of a long word: each one takes a word as a whole, whether
// something is in it or not, and its time grows with the text and no faster.

import { redact as withoutSecrets } from "../secrets"

type Rule = [RegExp, string | ((found: string) => string)]

/** A token of three parts, the first of which begins like one. Its parts are looked at one by one, because it can stand behind other words. */
function withoutTokens(run: string): string {
  const parts = run.split(".")
  for (let at = 0; at + 1 < parts.length; at++) {
    const from = parts[at]!.search(/(?<!\w)eyJ/)
    if (from >= 0 && parts[at]!.length - from >= 11 && parts[at + 1]!.length >= 8) return [...parts.slice(0, at), `${parts[at]!.slice(0, from)}[token removed]`, ...parts.slice(at + 3)].join(".")
  }
  return run
}

const NAMED: Rule[] = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g, "[private key removed]"],
  [/[\w-]+(?:\.[\w-]*)*/g, (run) => (run.includes("eyJ") ? withoutTokens(run) : run)],
  // Shorter than a real key, because outside text is often cut.
  [/\b(?:(?:sk|pk|rk|whsec)[-_][\w-]{16,}|(?:gh[pousr]_|github_pat_|npm_)\w{20,}|A(?:KIA|SIA)[A-Z0-9]{16})/g, "[key removed]"],
  [/\b(bearer|basic)\s+[\w.~+/=-]{8,}/gi, "$1 [removed]"],
  [/[a-z0-9+.-]+(?::\/\/[^\s/@:]+:[^\s/@]+@)?/gi, (run) => (run.endsWith("@") ? `${run.slice(0, run.indexOf("://") + 3)}[removed]@` : run)],
  [/((?:password|passwd|pwd|secret|token|api[-_ ]?key|access[-_ ]?key|authorization|cookie|session[-_ ]?id)["']?\s*[:=]\s*)(?:"[^"\n]*"|'[^'\n]*'|[^\s"',;&}]+)/gi, "$1[removed]"],
  [/[\w.+-]+(?:@[\w-]+(?:\.[\w-]+)+)?/g, (run) => (run.includes("@") ? "[address removed]" : run)],
]

export const redactOutside = (text: string): string => withoutSecrets(NAMED.reduce((clean, [pattern, instead]) => (typeof instead === "string" ? clean.replace(pattern, instead) : clean.replace(pattern, instead)), text))

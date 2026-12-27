// Recognises keys and passwords in text that others will read. What is found is
// named by its kind and never repeated.
//
// This is the only list of what keys look like. computer/secrets.ts takes it over
// and adds what only begins like one.
//
// Strangers choose some of these texts and their length. So a rule may not start
// anew at every letter of a long word: its time grows with the text and no faster.

/** `around`: known by what stands beside it, not by its own form. `ordinary`: made-up ones are ordinary in the tests of a product, so no change is refused for them. */
type Rule = { rule: string; match: RegExp; value?: (found: RegExpMatchArray) => boolean; around?: true; ordinary?: true }
const RULES: Rule[] = [
  { rule: "private-key", match: /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY(?: BLOCK)?-----/g },
  { rule: "aws-access-key", match: /\b(?:AKIA|ASIA|ABIA|ACCA)[A-Z2-7]{16}\b/g },
  { rule: "github-token", match: /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{50,})/g },
  { rule: "gitlab-token", match: /\bglpat-[A-Za-z0-9_-]{20,}/g },
  { rule: "slack-token", match: /\bxox[abeoprs]-[A-Za-z0-9-]{20,}/g },
  { rule: "slack-webhook", match: /hooks\.slack\.com\/services\/T[A-Z0-9]+\/B[A-Z0-9]+\/[A-Za-z0-9]{20,}/g },
  { rule: "ai-provider-key", match: /\bsk-(?:ant-|proj-|or-|svcacct-)?[A-Za-z0-9_-]{32,}/g, value: ([all]) => entropy(all) > 3.5 },
  { rule: "google-api-key", match: /\bAIza[A-Za-z0-9_-]{35}/g },
  { rule: "stripe-key", match: /\b[rs]k_live_[A-Za-z0-9]{20,}/g },
  { rule: "npm-token", match: /\bnpm_[A-Za-z0-9]{36}\b/g },
  { rule: "pypi-token", match: /\bpypi-[A-Za-z0-9_-]{30,}/g, ordinary: true },
  { rule: "stripe-test-key", match: /\b[rs]k_test_[A-Za-z0-9]{16,}/g, ordinary: true },
  // Starts only where such a text can begin, so "-eyJ-eyJ-eyJ" is not tried again from every "eyJ".
  { rule: "signed-token", match: /(?<![A-Za-z0-9_-])eyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*/g, ordinary: true },
  // No scheme is longer. Without an end to it "a-a-a-a" would be read again from every "a".
  { rule: "password-in-url", around: true, match: /\b[a-z][a-z0-9+.-]{0,30}:\/\/[^\s:/@'"<>${}]+:([^\s:/@'"<>${}]{8,})@/gi, value: ([, password]) => entropy(password!) > 3 },
  {
    rule: "assigned-secret",
    around: true,
    match: /(?:secret|token|passw(?:or)?d|api[_-]?key|access[_-]?key|private[_-]?key)["'\]]?\s*(?::|=|:=|=>)\s*["'`]([A-Za-z0-9+/_=.-]{20,})["'`]/gi,
    value: ([, value]) => /\d/.test(value!) && entropy(value!) > 4,
  },
]

/** Bits per character. Words and placeholders stay low, random keys do not. */
function entropy(text: string): number {
  const counts = new Map<string, number>()
  for (const char of text) counts.set(char, (counts.get(char) ?? 0) + 1)
  return -[...counts.values()].reduce((sum, n) => sum + (n / text.length) * Math.log2(n / text.length), 0)
}

/** Whether something in it has the form of a key, wherever it stands. */
export const hasKeyForm = (text: string): boolean => RULES.some(({ around, match, value }) => !around && [...text.matchAll(match)].some((found) => value?.(found) ?? true))

/** Where a text holds something that looks like a secret, and of which kind. `shown`: it is only shown, so that nothing is lost when more goes. */
export function secretsIn(text: string, shown = false): { rule: string; at: number; length: number }[] {
  return RULES.filter(({ ordinary }) => shown || !ordinary).flatMap(({ rule, match, value }) => [...text.matchAll(match)].filter((found) => value?.(found) ?? true).map((found) => ({ rule, at: found.index, length: found[0].length })))
}

/** Replaces anything that looks like a secret. For text that is shown, not for deciding what may leave. */
export function redact(text: string): string {
  let out = ""
  let at = 0
  for (const found of secretsIn(text, true).sort((a, b) => a.at - b.at)) {
    if (found.at < at) {
      at = Math.max(at, found.at + found.length)
      continue
    }
    out += `${text.slice(at, found.at)}[secret removed: ${found.rule}]`
    at = found.at + found.length
  }
  return out + text.slice(at)
}

/** The same for every text in a record. */
export function redactAll<T>(value: T): T {
  if (typeof value === "string") return redact(value) as T
  if (Array.isArray(value)) return value.map(redactAll) as T
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, redactAll(item)])) as T
  return value
}

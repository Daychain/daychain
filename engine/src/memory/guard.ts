// Decides whether a text may be stored for others to read. Git never forgets,
// so this runs before anything is written, and when it cannot decide it refuses.
// The answer never repeats what it found.

import { bytes } from "../text"

export type GuardRefusal = { reason: "secret" | "too_large"; detail: string }
export type Guard = (text: string) => GuardRefusal | null

export type GuardOptions = {
  maxBytes: number
  /** Names and phrases that must stay out of memory. Read on every check; when reading fails, everything is refused. */
  privateTerms: () => string[]
}

const SCAN_AT_MOST = 1024 * 1024

// Every repetition that something has to follow has an upper bound. Without one,
// a long hostile text takes minutes instead of milliseconds.
const KEYS: [string, RegExp][] = [
  ["a private key", /-----BEGIN [A-Z0-9 ]*PRIVATE KEY( BLOCK)?-----|\bAGE-SECRET-KEY-1[0-9A-Z]{20,}|\bPuTTY-User-Key-File-/],
  ["an AWS key", /\b(AKIA|ASIA|ABIA|ACCA)[0-9A-Z]{16}\b/],
  ["a GitHub token", /\b(gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})/],
  ["a GitLab token", /\bgl(pat|ptt|rt|dt)-[A-Za-z0-9_-]{16,}/],
  ["a Slack token", /\b(xox[abeoprs]-[A-Za-z0-9-]{10,}|xapp-[0-9A-Za-z-]{10,})|hooks\.slack\.com\/services\/T\w+\/B\w+\/\w+/],
  ["a payment provider key", /\b[srp]k_(live|test)_[A-Za-z0-9]{10,}|\bwhsec_[A-Za-z0-9+/=]{16,}/],
  ["a model provider key", /\bsk-(ant-|proj-|or-|svcacct-)?[A-Za-z0-9_-]{16,}/],
  ["a Google key", /\bAIza[0-9A-Za-z_-]{30,}|\bya29\.[0-9A-Za-z_-]{20,}|\bGOCSPX-[0-9A-Za-z_-]{20,}/],
  ["a package registry token", /\b(npm_[A-Za-z0-9]{30,}|pypi-[A-Za-z0-9_-]{30,}|rubygems_[0-9a-f]{40,}|dckr_pat_[A-Za-z0-9_-]{20,})/],
  ["a service token", /\b(hf_[A-Za-z0-9]{30,}|SG\.[\w-]{16,100}\.[\w-]{16,}|dop_v1_[0-9a-f]{40,}|\d{8,10}:AA[\w-]{30,}|shp(at|ss|ca)_[0-9a-f]{30,}|ops_eyJ[\w-]{20,})/],
  ["a signed web token", /\beyJ[A-Za-z0-9_-]{8,1000}\.eyJ[A-Za-z0-9_-]{8,}/],
  ["a password inside an address", /[a-z0-9+.-]:\/\/[^\s:/@]{0,200}:(?!\$?\{|<|\*{1,50}@)[^\s:/@]{3,200}@/i],
  ["an authorisation header", /\b(bearer|basic)\s+(?=[\w.~+/-]{0,200}\d)[\w.~+/-]{20,}=*/i],
]

const HOME = /(?<![\w.])(\/(Users|home|Volumes)\/[^\s/'"`)]+|\/root\/|~\/)|\b[A-Za-z]:\\{1,2}[Uu]sers\\{1,2}[^\s\\]|%USERPROFILE%/

/** Names whose value is a secret whatever it looks like, unless it is clearly a stand-in. */
const SECRET_NAME = /(pass(word|wd|phrase)?|secret|token|api[_-]?key|access[_-]?key|private[_-]?key|credential|auth|cookie|session[_-]?id|\bpwd)s?$/i
const ASSIGNMENT = /([A-Za-z][\w.-]{0,80})["'`]?(?:\s{0,8}(?::=|=>|[:=])\s{0,8}|\s{1,8}is\s{1,8})["'`]?([^\s"'`,;)}\]]{1,1000})/g
const STAND_IN = /^([<$%{[*]|x{3,}|\.{3}|process\.|env\.|os\.|import\.|your|example|changeme|redacted|null|none|true|false|undefined|string|number|boolean)/i
/** Names that carry a public digest: long and random, but no secret. */
const DIGEST_NAME = /(sha\d*|commit|revision|rev|digest|hash|checksum|integrity|etag|blob|tree|id|ref)$/i

export function createGuard(options: GuardOptions): Guard {
  return text => {
    try {
      const size = bytes(text)
      const tooLarge = { reason: "too_large" as const, detail: `This is ${Math.ceil(size / 1024)} KB. The limit is ${Math.floor(options.maxBytes / 1024)} KB, so keep the point and refer to the rest.` }
      if (size > Math.max(options.maxBytes, SCAN_AT_MOST)) return tooLarge
      // Look-alike characters and invisible marks could otherwise split a key.
      const plain = text.normalize("NFKC").replace(/\p{Cf}/gu, "")
      for (const [name, pattern] of KEYS) if (pattern.test(plain)) return secret(`This contains what looks like ${name}.`)
      if (hasSecretAssignment(plain)) return secret("This gives a value to something that looks like a password, key or token.")
      if (HOME.test(plain)) return secret("This contains a path on someone's own machine. Use a path inside the repository.")
      const low = plain.toLowerCase()
      for (const term of options.privateTerms()) {
        if (typeof term !== "string") throw new Error("A private term is not text.")
        const wanted = term.normalize("NFKC").trim().toLowerCase()
        if (wanted && low.includes(wanted)) return secret("This contains a name or phrase that is marked private for this project.")
      }
      // Last, so that "too large" also means nothing private was found.
      return size > options.maxBytes ? tooLarge : null
    } catch {
      return secret("I could not check this for secrets and private names, so I did not store it.")
    }
  }
}

const secret = (detail: string): GuardRefusal => ({ reason: "secret", detail })

function hasSecretAssignment(text: string): boolean {
  for (const [, name, value] of text.matchAll(ASSIGNMENT)) {
    if (STAND_IN.test(value!)) continue
    const mixed = /\d/.test(value!) && /[A-Za-z]/.test(value!)
    if (SECRET_NAME.test(name!) && value!.length >= 8 && (mixed || entropy(value!) >= 3.5) && !/[()]/.test(value!)) return true
    // A long random value is suspicious under any name except a digest's.
    if (/^[A-Za-z0-9+/_=-]{24,}$/.test(value!) && mixed && /[a-z]/.test(value!) && /[A-Z]/.test(value!) && entropy(value!) >= 4.2 && !DIGEST_NAME.test(name!)) return true
  }
  return false
}

/** Bits per character. Prose and identifiers stay near 3 to 4; random keys go above. */
function entropy(text: string): number {
  const counts = new Map<string, number>()
  for (const character of text) counts.set(character, (counts.get(character) ?? 0) + 1)
  let bits = 0
  for (const count of counts.values()) bits -= (count / text.length) * Math.log2(count / text.length)
  return bits
}

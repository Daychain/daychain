// Recognises values that should never be written down, and hides known secrets in output.

import { hasKeyForm } from "../secrets.ts"

/** Shorter than the real ones of ../secrets.ts: what only begins like a key has no place in a setting either. */
const beginnings = [
  /\bsk-[A-Za-z0-9_-]{16,}/,
  /\b[sr]k_live_[A-Za-z0-9]{16,}/,
  /\bgh[pousr]_[A-Za-z0-9]{20,}/,
  /\bgithub_pat_[A-Za-z0-9_]{20,}/,
  /\bglpat-[A-Za-z0-9_-]{16,}/,
  /\bnpm_[A-Za-z0-9]{30,}/,
  /\bxox[abeoprs]-[A-Za-z0-9-]{10,}/,
  /\b(AKIA|ASIA)[A-Z0-9]{16}\b/,
  /\bAIza[A-Za-z0-9_-]{30,}/,
]
/** Settings are written with an underscore and headers with a dash: API_KEY and x-api-key. */
const secretName = /(^|[_-])(PASSWORD|PASSWD|PASSPHRASE|SECRET|TOKEN|CREDENTIALS?|(API|ACCESS|PRIVATE|SECRET|ENCRYPTION|SIGNING)[_-]?KEY)([_-]BASE)?$/i
const urlPassword = /^[a-z][a-z0-9+.-]*:\/\/[^/\s:@]*:[^/\s@]+@(\[[^\]]*\]|[^/:?\s]*)/i
const localHosts = new Set(["localhost", "127.0.0.1", "[::1]"])

export function looksSecret(value: string): boolean {
  return beginnings.some((pattern) => pattern.test(value)) || hasKeyForm(value)
}

/** True when a plain setting carries something that belongs in `secrets`. */
export function looksSecretSetting(name: string, value: string): boolean {
  if (looksSecret(value)) return true
  if (secretName.test(name) && !/^(|true|false|\d{1,6})$/i.test(value)) return true
  const host = urlPassword.exec(value)?.[1]
  if (host !== undefined && !localHosts.has(host.toLowerCase())) return true
  return looksRandom(value)
}

/** Long unbroken strings that look generated: hexadecimal, or mixed letters and digits. */
function looksRandom(value: string): boolean {
  if (/^[0-9a-f]{32,}$/i.test(value)) return true
  if (!/^[A-Za-z0-9+/_=-]{32,}$/.test(value) || !/[0-9]/.test(value) || !/[a-z]/.test(value) || !/[A-Z]/.test(value)) return false
  return new Set(value).size >= 20 && value.split("/").length <= 3
}

/** More names than in a setting of our own: whatever is behind one of these is not shown to anybody. */
const moreNames = /[_-](PASS|PWD)$|PASSWORD$/i
const namesSecret = (name: string): boolean => {
  const last = name.split(".").at(-1)!.replace(/([a-z0-9])([A-Z])/g, "$1_$2")
  return secretName.test(last) || moreNames.test(last)
}
/** Where a value begins that has a name. Each of them takes a long word as a whole. */
const assigned = [
  // PASSWORD = "…", password: …, "apiKey": "…", TOKEN: str = "…", 'x' => '…'
  /(?<![\w.-])([\w.-]+)["'\]]{0,2}[ \t]*(?::[ \t]*[\w.[\]|]{1,40}[ \t]*=|=>|:=|[:=])[ \t]*/g,
  // getenv("DB_PASSWORD", "…")
  /(?:get|getenv|env|environ)\([ \t]*["']([\w.-]+)["'][ \t]*,[ \t]*/g,
  // ${DB_PASSWORD:-…}
  /\$\{(\w+):?[-=]/g,
]
const assignedInSettings = [
  // "- name: DB_PASSWORD" with "value: …" below it
  /\bname["']?[ \t]*[:=][ \t]*["']?([\w.-]+)["']?,?\s*["']?value["']?[ \t]*[:=][ \t]*/g,
  /<([\w.-]+)>/g,
  /^[ \t]*(?:ENV|export|setenv)[ \t]+([\w.-]+)[ \t]+/gm,
]
const quoted = /"((?:[^"\\\n]|\\.)*)"|'((?:[^'\\\n]|\\.)*)'|`([^`\n]*)`/y
/** Says where the value comes from, or that there is none. A value behind it, as in ${NAME:-value}, is one. */
const noValue = /^(?:|true|false|yes|no|on|off|null|nil|none|undefined|\d{1,6}|\$\w*|\$\([\w. -]+\)|\$?\{\{?[\w. -]+(?::?\?[^}]*)?\}{1,2}|%\w+%|<[^<>]*>|\*+|\.{3}|\w*(?:env|environ|vault|secrets)[.([].*|(?:op|vault):\/\/.*)$/i

/**
 * Where a text gives a value to something that is named like a secret. For text that
 * is shown: something that is no secret may go with it. `settings`: the text is a file
 * with settings. There a value stands without quotes as well. In code that is mostly
 * the name of something else.
 */
export function namedSecrets(text: string, settings: boolean): { at: number; length: number }[] {
  const found = new Map<number, number>()
  for (const pattern of settings ? [...assigned, ...assignedInSettings] : assigned) {
    let read = 0
    for (const match of text.matchAll(pattern)) {
      const name = match[1]!, at = match.index + match[0].length
      // What stands inside of a value goes with it. So no line is read to its end more than once.
      if (match.index < read || !namesSecret(name)) continue
      quoted.lastIndex = at
      const inQuotes = quoted.exec(text)
      if (inQuotes) {
        const value = (inQuotes[1] ?? inQuotes[2] ?? inQuotes[3])!
        // Several words in code are a label, and another such name is a field.
        const said = (!settings && /\s/.test(value) && !/phrase/i.test(name)) || (/^[a-z_-]+$/i.test(value) && namesSecret(value))
        if (!said && !noValue.test(value)) found.set(at + 1, value.length)
        continue
      }
      // NAME=value is how a shell writes it, also in a script or in what somebody wrote about it.
      const braces = match[0].startsWith("${"), shell = /^[A-Z][A-Z0-9_]*$/.test(name) && match[0].endsWith("=")
      if (!settings && !shell && !braces) continue
      const line = text.indexOf("\n", at), end = line < 0 ? text.length : line, rest = text.slice(at, end)
      const value = braces ? /^[^}]*/.exec(rest)![0] : settings ? rest.replace(/[ \t]#.*$/, "").replace(/<\/.*$/, "").trimEnd().replace(/[,;]$/, "") : /^[^\s"'`(){}<>;,|&]*/.exec(rest)![0]
      read = braces || !settings ? at + value.length : end
      if (settings && /^[|>][+-]?\d?$/.test(value)) found.set(end + 1, below(text, match.index, end) - end - 1)
      else if (!noValue.test(value)) found.set(at, value.length)
      else read = 0
    }
  }
  let covered = 0
  return [...found].sort(([a], [b]) => a - b).flatMap(([at, length]) => {
    if (length <= 0 || at + length <= covered) return []
    covered = at + length
    return [{ at, length }]
  })
}
/** Where a value ends that stands in the lines below its name, further in than that. */
function below(text: string, name: number, end: number): number {
  const deep = (row: string): number => /^[ \t]*/.exec(row)![0].length
  const own = deep(text.slice(text.lastIndexOf("\n", name - 1) + 1, name + 1))
  let last = end
  while (last < text.length) {
    const stop = text.indexOf("\n", last + 1), to = stop < 0 ? text.length : stop, row = text.slice(last + 1, to)
    if (row.trim() && deep(row) <= own) break
    last = to
  }
  return last
}

const replacement = "[hidden]"

/** The ways a secret is commonly written: as it is, in an address, in JSON, in HTML and in base64. */
function spellings(secret: string): string[] {
  const inAddress = encodeURIComponent(secret)
  const inHtml = secret.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
  // In base64 the letters depend on what comes before, so there are three forms.
  // The first and last letters also hold bits of the neighbours and are left out.
  const inBase64 = [0, 1, 2].flatMap((before) => {
    const bytes = Buffer.concat([Buffer.alloc(before), Buffer.from(secret)])
    const text = bytes.toString("base64").slice(Math.ceil((before * 8) / 6), Math.floor((bytes.length * 8) / 6))
    return [text, text.replaceAll("+", "-").replaceAll("/", "_")]
  })
  return [
    secret,
    inAddress, inAddress.replaceAll("%20", "+"), inAddress.replace(/%[0-9A-F]{2}/g, (code) => code.toLowerCase()),
    JSON.stringify(secret).slice(1, -1),
    inHtml, inHtml.replaceAll('"', "&quot;"),
    ...inBase64,
  ]
}

/** Replaces every known secret in a whole text. */
export function hideInText(secrets: string[]): (text: string) => string {
  const needles = [...new Set(secrets.filter(Boolean).flatMap(spellings))].sort((a, b) => b.length - a.length)
  return (text) => needles.reduce((result, needle) => result.replaceAll(needle, replacement), text)
}

/** Replaces every known secret in a stream, including one split across two chunks. */
export function hideSecrets(secrets: string[]) {
  // Latin-1 maps each byte to one character, so any bytes survive the round trip.
  const needles = [...new Set(secrets.flatMap(spellings))]
    .map((secret) => Buffer.from(secret).toString("latin1"))
    .sort((a, b) => b.length - a.length)
  let pending = ""
  return {
    push(chunk: Buffer): Buffer {
      if (needles.length === 0) return chunk
      const text = needles.reduce((result, needle) => result.replaceAll(needle, replacement), pending + chunk.toString("latin1"))
      const held = Math.max(...needles.map((needle) => startedAtEnd(text, needle)))
      pending = text.slice(text.length - held)
      return Buffer.from(text.slice(0, text.length - held), "latin1")
    },
    end(): Buffer {
      const rest = pending
      pending = ""
      return Buffer.from(rest, "latin1")
    },
  }
}

/** How many characters at the end of `text` could be the start of `needle`. */
function startedAtEnd(text: string, needle: string): number {
  let length = Math.min(needle.length - 1, text.length)
  while (length > 0 && !needle.startsWith(text.slice(text.length - length))) length--
  return length
}

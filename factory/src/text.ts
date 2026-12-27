// Writes settings the way a person would: short, one thing a line. And knows what
// nobody can see in a text.

/**
 * Characters that are invisible or turn a text around. What emoji and some scripts
 * need is left alone where it belongs: a picture sign after a picture, a joiner
 * after a letter that joins.
 */
export const HIDDEN = new RegExp([
  "[^\\P{Default_Ignorable_Code_Point}\\u200c\\u200d\\ufe0e\\ufe0f]", "[\\u2800\\ufff9-\\ufffb]", "[^\\P{Cc}\\t\\n\\r]",
  "(?<!\\p{Extended_Pictographic}|\\p{Emoji_Modifier})[\\ufe0e\\ufe0f](?!\\u20e3)",
  "(?<=^|[\\u0000-\\u007f\\p{Script=Latin}\\p{Script=Greek}\\p{Script=Cyrillic}\\p{Script=Han}\\u200c\\u200d])[\\u200c\\u200d]",
].join("|"), "gu")
export const hides = (text: string): boolean => text.search(HIDDEN) >= 0

/** On one line, for the places where a line of its own could be taken for Daychain's. */
export const flat = (text: string): string => text.replace(/\s*[\r\n\u2028\u2029]+\s*/g, " ")

const UNSEEN = new RegExp(`${HIDDEN.source}|[\\p{Cc}\\p{Co}\\u2028\\u2029]`, "gu")
/** Text from a file, so that it cannot be taken for Daychain's own words and nothing in it stays hidden. */
export const quote = (text: string): string => JSON.stringify(text).replace(UNSEEN, hidden => [...hidden].map(char => `\\u{${char.codePointAt(0)!.toString(16)}}`).join(""))
/** A name out of a file. Only an ordinary one goes without quotes. */
export const label = (name: string): string => (/^[A-Za-z@][\w@/:.-]{0,80}$/.test(name) ? name : quote(name))

/** 7.5 as "$7.50", and 20 as "$20". */
export const money = (amount: number): string => `$${Number.isInteger(amount) || !Number.isInteger(Number((amount * 100).toFixed(6))) ? amount : amount.toFixed(2)}`

const PLAIN = /^[A-Za-z][\w@/.-]*( [\w@/.-]+)*$/, WORDS = /^(true|false|null|yes|no|on|off|y|n)$/i

/** A name or a text. It gets quotes where it could be read as something else. */
export const word = (text: string): string => (PLAIN.test(text) && !WORDS.test(text) ? text : JSON.stringify(text))

/** One word of a command, as a shell takes it. */
export const quoted = (part: string): string => (/^[\w@%+=:,./-]+$/.test(part) ? part : `'${part.replaceAll("'", "'\\''")}'`)
/** A command as one line. */
export const lineOf = (command: readonly string[]): string => (command[0] === "sh" && command[1] === "-c" && command.length === 3 ? command[2]! : command.map(quoted).join(" "))
/** The other way round, as a person types it. Plain words become a list; anything that needs a shell gets one. */
export const wordsOf = (line: string): string[] => (/^[\w@%+=:,./ -]+$/.test(line.trim()) ? line.trim().split(/ +/) : ["sh", "-c", line.trim()])

/** On one line. */
export function flow(value: unknown): string {
  if (typeof value === "string") return word(value)
  if (Array.isArray(value)) return `[${value.map(flow).join(", ")}]`
  if (typeof value !== "object" || value === null) return String(value)
  const parts = Object.entries(value).filter(([, item]) => item !== undefined).map(([key, item]) => `${word(key)}: ${flow(item)}`)
  return parts.length ? `{ ${parts.join(", ")} }` : "{}"
}
/** On one line while it fits, otherwise one line for each part. */
export function block(key: string, value: unknown, indent = ""): string[] {
  const line = `${indent}${word(key)}: ${flow(value)}`
  if (line.length <= 120 || typeof value !== "object" || value === null) return [line]
  if (Array.isArray(value)) return [`${indent}${word(key)}:`, ...value.map(item => `${indent}  - ${flow(item)}`)]
  return [`${indent}${word(key)}:`, ...Object.entries(value).filter(([, item]) => item !== undefined).flatMap(([name, item]) => block(name, item, `${indent}  `))]
}

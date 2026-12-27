// The one line of a talk between colleagues that people see. It is for somebody who does not program, so the program looks whether it can be
// read without knowing the work: no ids, no paths, no names from the code. docs/messages.md, section 6.

import type { Patch } from "../contract"
import { oneLine } from "../text"
import { linesOf } from "./box"
import { TALK_LIMITS } from "./types"

/** What makes a line one for colleagues, with how to say it back to whoever wrote it. */
const SIGNS: [RegExp, string][] = [
  [/\b[TGQF]\d+\b|\bVAL-[A-Z\d]|\bF-[TG]\d/i, "the number of a task or a point"],
  [/(?:[\w@.-]+\/)+[\w@.-]+\.\w+|(?:^|\s)\.{0,2}\/\w|\b[\w-]+\.(?:[cm]?[jt]sx?|json|ya?ml|toml|css|s[ac]ss|html?|md|txt|py|rb|go|rs|java|kt|swift|php|sql|sh|lock|c|h|cpp|cs)\b/i, "the name of a file"],
  [/[`{}<>;|\\]|\w\(\)|=>|::|&&|==|\$\w|\b--\w|\b\w+_\w+\b|\b[a-z]+[A-Z]\w*|\b[A-Z][a-z]+[A-Z]\w*/, "a sign or a name from the code"],
]
/** Names that customers know as well, although they are written like code. */
const KNOWN = /\b(?:iPhone|iPad|iOS|macOS|iCloud|iDEAL|eBay|GitHub|GitLab|PayPal|YouTube|WhatsApp|LinkedIn|TikTok|OpenAI|ChatGPT|JavaScript|WordPress|PostNL|DuckDuckGo|FaceTime|OneDrive|PowerPoint|QuickBooks)\b/g
/** Names that the change gives to things, as long as they are no ordinary words. */
const NAMED = /\b(?:class|interface|type|enum|struct|func|function|def|const|let|var|fn)\s+([A-Za-z_$][\w$]{3,})/g
const namesIn = (patch: Patch | null): string[] => (patch ? [...new Set([...patch.text.matchAll(NAMED)].map(([, name]) => name!).filter(name => /^[A-Z]/.test(name) || /[-_$\d]|[a-z][A-Z]/.test(name)))] : [])
/** A name with a capital letter at the beginning of a line can be an ordinary word. */
const holds = (line: string, name: string): boolean => new RegExp(`(?<=\\S.*)(?<![\\w$])${name.replaceAll("$", "\\$")}(?![\\w$])`).test(line)

/** What such a line looks like. A small model once sent the example itself, so it is no line of its own. */
export const EXAMPLE = "An old voucher is still accepted"

/** What is wrong with a line for people, or null. */
export function lineFault(line: string, patch: Patch | null = null): string | null {
  const plain = lineOf(line)
  if (!plain) return "It is empty."
  if (plain.replace(/\.$/, "") === EXAMPLE) return "It is only the example."
  if (plain.length > TALK_LIMITS.lineChars) return `It has ${plain.length} characters, and ${TALK_LIMITS.lineChars} fit.`
  for (const [sign, what] of SIGNS) { const found = sign.exec(plain.replace(KNOWN, "it")); if (found) return `"${oneLine(found[0].trim(), 40)}" is ${what}.` }
  const named = namesIn(patch).find(name => holds(plain, name))
  return named ? `"${named}" is a name from the code.` : null
}

/** It is shown in quotation marks and on one line. */
export const lineOf = (line: string): string => oneLine(linesOf(line).join(" "), 400).replace(/^["“'\s]+|["”'\s]+$/g, "").replace(/["“”]/g, "'")

/** What stands there when nobody found a line that people can read. */
export const plainLine = (title: string, what: "sent back" | "a question"): string => `${oneLine(lineOf(title), TALK_LIMITS.lineChars - what.length - 2)}: ${what}`

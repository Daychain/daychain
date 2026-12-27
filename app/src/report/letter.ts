// What a report says, as one text. The window shows these lines and sends these lines: nothing is added on the way.

import { secretsIn } from "../../../engine/src/secrets"
import type { Kind } from "./where"

export type Facts = {
  /** Null: the factory did not say it. */
  version: string | null
  /** "in Chrome 148", or "in the app 0.7.0 on macOS 15.2". */
  through: string
  /** The name of the page as every factory has it, never of what is on it. */
  page: string
  window: string
  /** The last lines of the app itself, when somebody ticked that. */
  lines: readonly string[]
}
export type Letter = { kind: Kind; title: string; text: string }

/** What goes along beside the words, a sentence each. The list in the window is this list. */
export const factLines = ({ version, through, page, window }: Facts): string[] => [`Daychain ${version ?? "of a version that is not known"}, ${through}`, page, window]

const MOST = 200
/** What it is called in a list: how it begins. No sign is added, so it stands in the text letter for letter. */
function begins(words: string): string {
  const first = words.split("\n")[0]!.trim()
  if (first.length <= MOST) return first
  const cut = first.slice(0, MOST)
  return cut.slice(0, cut.lastIndexOf(" ") > MOST / 2 ? cut.lastIndexOf(" ") : MOST).trim()
}

export function letterOf(words: string, kind: Kind, facts: Facts): Letter {
  const said = words.trim()
  const lines = facts.lines.length ? ["", "The last lines of the app itself:", ...facts.lines] : []
  return { kind, title: begins(said), text: [said, "", ...factLines(facts), ...lines].join("\n") }
}

/** More than this takes no factory. */
export const ROOM = 20_000

// ── The lines of the app itself ──────────────────────────────────────────────

/** A path, an address, a computer with a name. */
const PLACE = /(?:^|[\s"'`(=:])(?:~|\.{1,2})?[\\/][^\s\\/]|[a-z]:\\|\w[\\/]\w|:\/\/|@|\b[\w-]+\.[a-z]{2,}\b/i

/**
 * Those lines were written for somebody who repairs the app, and can name anything. One with a key, a place on this
 * computer, an address, or a name from the factory in it stays here as a whole: a line that is half taken away says nothing.
 */
export function cleanLines(lines: readonly string[], names: readonly string[]): string[] {
  const private_ = names.map((name) => name.trim().toLowerCase()).filter((name) => name.length > 1)
  return lines.filter((line) => line.trim() && !PLACE.test(line) && !secretsIn(line).length && !private_.some((name) => line.toLowerCase().includes(name)))
}

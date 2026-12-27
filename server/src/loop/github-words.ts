// Every text that goes to a tracker is made here, from what Loop.textFor lets out and from fixed sentences, and nowhere else. No model writes any of
// it. What people and agents wrote is set as plain text: it names nobody, closes nothing, loads no picture and makes no link.

import { MARK } from "../../../engine/src/publish/forge"
import { plain } from "../../../engine/src/publish/walkthrough"
import { secretsIn } from "../../../engine/src/secrets"
import { sha256 } from "../../../engine/src/text"
import { washed } from "./public"
import type { PublicText } from "./types"
import { listed, oneLine } from "./words"

type Open = Extract<PublicText, { ok: true }>
/** GitHub takes 256 letters for a title and 65,536 for a text. Nobody reads that much. */
const TITLE = 200, LINE = 300, POINTS = 30
const GAP = "\u200b"

/** Hidden lines at the top. The first says that a factory wrote it, the second which text it is, so that it is found again after a lost answer. */
export const markOf = (kind: "remark" | "improvement", salt: string, number: number): string => `<!-- daychain:${kind}:${sha256(JSON.stringify([salt, kind, number])).slice(0, 32)} -->`

/** Why a text has to stay here. Null: it may go. The list cleans its words already; this is the second lock on the same door, and it opens for nothing. */
export function slipped(text: string): string | null {
  if (secretsIn(text).length) return "Its words seem to hold a key or a password."
  const { found } = washed(text, { people: [], words: [] }, text.length + 1)
  return found.length ? `Its words name ${listed(found.slice(0, 3))}.` : null
}
const lockAll = (text: Open): string | null => [text.title, text.sentence, ...text.proof].map(slipped).find(why => why !== null) ?? null

export type Written = { ok: true; title: string; text: string } | { ok: false; why: string }

/** Our comment under an issue. `with_`: the issue of the improvement that this one is part of. */
export function remarkText(text: PublicText, o: { mark: string; with_: number | null; change: string | null }): Written {
  if (!text.ok) return text
  const why = lockAll(text)
  if (why) return { ok: false, why }
  // The first line says when and how, the others are what was seen.
  const [proven, ...points] = text.proof.slice(0, POINTS + 1).map(point => plain(point, LINE))
  return { ok: true, title: "", text: [
    `${MARK}\n${o.mark}`,
    `**${plain(text.says, LINE)}**${o.with_ === null ? "" : ` It is handled together with #${o.with_}.`}`,
    text.sentence ? plain(text.sentence, LINE) : "",
    [proven ?? "", points.map(point => `- ${point}`).join("\n")].filter(Boolean).join("\n\n"),
    // Only a change that is on the main branch there can be opened by whoever reads this.
    o.change ? `[The change](${o.change})` : "",
    "A program writes this comment and changes it when something happens. It does not read answers.",
  ].filter(Boolean).join("\n\n") }
}

/** A new issue for an improvement that was found here. */
export function issueText(text: PublicText, mark: string): Written {
  if (!text.ok) return text
  const why = lockAll(text)
  if (why) return { ok: false, why }
  const title = oneLine(text.title, TITLE).replace(/@/g, `@${GAP}`).replace(/#(?=\d)/g, `#${GAP}`)
  if (!title) return { ok: false, why: "It has no title yet." }
  return { ok: true, title, text: [`${MARK}\n${mark}`, text.sentence ? plain(text.sentence, LINE) : "", "This was found while the project was made, by Daychain, the program that works on it."].filter(Boolean).join("\n\n") }
}

/** The same text, also when the tracker changed how lines end. */
export const sameText = (one: string, other: string): boolean => one.replace(/\r\n?/g, "\n").trim() === other.replace(/\r\n?/g, "\n").trim()

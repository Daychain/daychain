// What a closed computer or a colleague wrote, made fit to be shown. It is text and nothing else. The engine takes keys out
// before it sends anything, because only it knows them; this looks a second time, for everything that has the shape of one.

import { secretsIn } from "../../../engine/src/secrets"

export type Span = readonly [from: number, to: number]

export const HIDDEN = "[a key, not shown]"

/** A private key goes on below its first line. One that is cut off goes on to the end. */
const BLOCK = /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY(?: BLOCK)?-----[\s\S]*?(?:-----END (?:[A-Z0-9]+ )*PRIVATE KEY(?: BLOCK)?-----|$)/g
const LAST = /-----END (?:[A-Z0-9]+ )*PRIVATE KEY(?: BLOCK)?-----/g
/** Where a private key begins of which only the end is here: a terminal shows its last lines, and the first one is gone by then. */
function beginOf(text: string, end: number): number {
  let from = text.lastIndexOf("\n", end - 1) + 1
  while (from > 1) {
    const start = text.lastIndexOf("\n", from - 2) + 1
    if (!/^[A-Za-z0-9+/= \t\r]+$/.test(text.slice(start, from - 1))) break
    from = start
  }
  return from
}
/** `API_KEY=...`, as a file of settings and a printed environment have it. Without quotes no other rule knows it. */
const NAMED = /^[ \t]*(?:export[ \t]+|set[ \t]+|\$env:)?[A-Z0-9_]*(?:SECRET|TOKEN|PASSWORD|PASSWD|KEY|CREDENTIAL)[A-Z0-9_]*[ \t]*[=:][ \t]*(?!["']?(?:\$|<|process\.|\*{3}))(\S{8,})/gm
const SENT = /\b(?:bearer|basic|token)[ \t]+(?=[A-Za-z0-9+/_=.-]*\d)([A-Za-z0-9+/_=.-]{16,})/gi

/** Where a text holds something that looks like a key or a password, in its order and never one over the other. */
export function keysIn(text: string): Span[] {
  const found: Span[] = [...text.matchAll(BLOCK)].map(({ index, 0: all }) => [index, index + all.length])
  for (const { index, 0: all } of text.matchAll(LAST)) if (!found.some(([from, to]) => from <= index && index < to)) found.push([beginOf(text, index), index + all.length])
  for (const { at, length } of secretsIn(text)) found.push([at, at + length])
  for (const rule of [NAMED, SENT]) for (const { index, 0: all, 1: value } of text.matchAll(rule)) found.push([index + all.length - value!.length, index + all.length])
  const spans: [number, number][] = []
  for (const [from, to] of found.sort((a, b) => a[0] - b[0])) {
    const last = spans.at(-1)
    if (last && from <= last[1]) last[1] = Math.max(last[1], to)
    else spans.push([from, to])
  }
  return spans
}

/** The text without what looks like a key. */
export function hide(text: string): string {
  let out = ""
  let at = 0
  for (const [from, to] of keysIn(text)) {
    out += text.slice(at, from) + HIDDEN
    at = to
  }
  return out + text.slice(at)
}

/** Signs without a shape. Some turn the order of the letters around, so that a line reads other than it is. */
const UNSEEN = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u061C\u200B\u200E\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/g

/** Text of somebody else as it can stand on a screen. */
export const shown = (text: string): string => hide(text.replace(/\r\n?/g, "\n").replace(UNSEEN, ""))

/** Somebody's own words in quotation marks. Those that are in it already become the inner ones. */
export const quoted = (text: string): string => `“${text.replace(/“/g, "‘").replace(/”/g, "’")}”`

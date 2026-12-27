// Which licence something has, and what that means in one sentence. A licence that
// does not allow a copy keeps a part out; a missing one is said on the card.

import { type Files, textOf } from "../../factory/src/files"

export type Licence = { name: string | null; says: string; /** False when it forbids what taking over does. */ allows: boolean }

const FREE = "You may use and change it. Its licence comes along with it."
const SHARE = "You may use and change it. Whoever passes it on has to do that under the same licence."
/** In this order: some of them name another one in their text. */
const KNOWN: [name: string, text: RegExp, short: RegExp, says: string][] = [
  ["AGPL-3.0", /GNU AFFERO GENERAL PUBLIC LICENSE/i, /^AGPL/i, SHARE],
  ["LGPL", /GNU LESSER GENERAL PUBLIC LICENSE/i, /^LGPL/i, SHARE],
  ["GPL", /GNU GENERAL PUBLIC LICENSE/i, /^GPL/i, SHARE],
  ["MPL-2.0", /Mozilla Public License/i, /^MPL/i, SHARE],
  ["CC-BY-NC", /Attribution-NonCommercial/i, /^CC[- ]BY[- ]NC/i, "Only for use that earns no money."],
  ["CC-BY-SA-4.0", /Attribution-ShareAlike/i, /^CC[- ]BY[- ]SA/i, SHARE],
  ["CC0-1.0", /CC0 1\.0 Universal/i, /^CC0/i, "Everything is allowed."],
  ["CC-BY-4.0", /Creative Commons Attribution|Attribution 4\.0 International/i, /^CC[- ]BY/i, "You may use and change it, and have to name its maker. That is done in its header."],
  ["Apache-2.0", /Apache License\s*,?\s*Version 2\.0/i, /^Apache/i, FREE],
  ["MIT", /Permission is hereby granted, free of charge/i, /^MIT/i, FREE],
  ["ISC", /Permission to use, copy, modify,? and\/or distribute this software/i, /^ISC/i, FREE],
  ["BSD", /Redistribution and use in source and binary forms/i, /^BSD/i, FREE],
  ["Unlicense", /This is free and unencumbered software/i, /^Unlicense/i, "Everything is allowed."],
]
export const LICENCE_FILE = /^(LICEN[CS]E|COPYING)([._-][\w.-]*)?$/i

/** From the files of one folder. Null when none of them is a licence. */
export function licenceIn(files: Files, folder: string): (Licence & { file: string }) | null {
  const prefix = folder ? `${folder}/` : "", all = [...files.keys()].filter(path => path.startsWith(prefix) && LICENCE_FILE.test(path.slice(prefix.length))).sort()
  const read = all.map(file => ({ file, ...ofText(textOf(files.get(file)!) ?? "") }))
  return read.find(item => item.allows && item.name) ?? read[0] ?? null
}
function ofText(text: string): Licence {
  const found = KNOWN.find(([, sign]) => sign.test(text))
  if (found) return { name: found[0], says: found[3], allows: true }
  if (/all rights reserved/i.test(text) || /may not[\s\S]{0,200}\b(copy|copies|reproduce|distribute)/i.test(text)) return { name: "all rights reserved", says: "It may not be copied.", allows: false }
  return { name: null, says: "It has a licence of its own that Daychain does not know. Read it before you use this.", allows: true }
}
/** From what a manifest or a header says. */
export function licenceNamed(short: string | null): Licence | null {
  if (!short) return null
  // "Apache-2.0 AND CC-BY-4.0": the one that asks for the most is explained.
  const parts = short.trim().split(/ (?:AND|OR|WITH) /)
  if (parts.length > 1 && parts.length < 5) { const all = parts.map(part => licenceNamed(part.replace(/[()]/g, ""))).filter(item => item !== null), most = all.find(item => !item.allows) ?? all.find(item => item.says !== FREE) ?? all[0]; return most ? { ...most, name: most.allows ? short.trim().slice(0, 60) : most.name } : null }
  const found = KNOWN.find(([, , sign]) => sign.test(short.trim()))
  if (found) return { name: found[0], says: found[3], allows: true }
  return /proprietary|unlicensed|all rights reserved/i.test(short) ? { name: "all rights reserved", says: "It may not be copied.", allows: false } : null
}
export const NO_LICENCE: Licence = { name: null, says: "No licence was found, so nobody has said that you may use it. Ask whoever made it.", allows: true }

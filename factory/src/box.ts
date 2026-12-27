// What the program carries: the factory in the box and the projects to begin from.

import { folder } from "./carried" with { type: "macro" }
import type { LockedSource } from "./contract"
import { type Files, folderDigest } from "./files"

export const version = "0.1.0"

const files = (texts: Record<string, string>): Files => new Map(Object.entries(texts).map(([path, text]) => [path, new TextEncoder().encode(text)]))

/** packs/daychain. */
export const boxFiles: Files = files(folder("packs/daychain"))
/** packs/starters, each in a folder of its name. */
export const starterFiles: Files = files(folder("packs/starters"))

export const box: LockedSource = { alias: null, source: "github.com:daychain/daychain", path: "packs/daychain", ref: `v${version}`, commit: null, digest: folderDigest(boxFiles) }

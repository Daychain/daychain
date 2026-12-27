// What the service, the command, the app and the interface for outside agents use.
// contract.ts says what each function promises.

import type { ExtendModule, LiveTool } from "../contract"
import { allowed as allowedOf, differences as differencesOf } from "./connect/pin"
import { own, registry } from "./connect/lists"
import { collections, deepseek } from "../plugins"

// ── Connectors ───────────────────────────────────────────────────────────────

export { catalogue, entryOf } from "./catalogue"
export { readEntry, type EntryFault } from "./connect/entry"
export { searchCatalogue } from "./connect/lists"
export { openConnectors, sameConnectors } from "./connect/run"
export { fetchImage, sealedContainers, sweep } from "./connect/sealed"
export { signInFor } from "./connect/signin"
export { tryConnector, usesOfTrial } from "./connect/try"
export { uses } from "./connect/uses"
export { addConnector, connectorsFolder, entryFrom, removeConnector } from "./connect/write"

export const differences: ExtendModule["differences"] = (pin, texts, live) => {
  const kept = new Map(texts.map((tool: LiveTool) => [tool.digest as string, tool.whole]))
  return differencesOf(pin, live, digest => kept.get(digest) ?? null)
}
export const allowed: ExtendModule["allowed"] = connector => allowedOf([connector])
/** What comes with Daychain is always there. A list of others only when the owner has turned it on. */
export const lists: ExtendModule["lists"] = ({ folder, on }) => [own, collections, ...(on.includes("mcp-registry") ? [registry()] : []), ...(on.includes("deepseek-harness") ? [deepseek(folder)] : [])]

// ── Plugins and skills, and a factory that extends itself ────────────────────

export { add, look, removePart, updates } from "../plugins"
export { openGrow } from "../grow"
export { BOX } from "../box"
export { card } from "./card"

// ── All of it for one running factory ────────────────────────────────────────

export { openExtend } from "./whole"
// The engine is a process of its own. It takes only extendOver() of ./line, which brings nothing else with it.
export { serveExtend } from "./bridge"

// ── Settings ─────────────────────────────────────────────────────────────────

export { changeSetting, explain, findSettings, page } from "./settings"
export { settingOf, settings } from "../settings"

// ── What the commands do, for every way in ───────────────────────────────────

export * as commands from "./commands"

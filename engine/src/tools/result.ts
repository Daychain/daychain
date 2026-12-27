import type { ToolResult } from "../contract.ts"

/** Thrown when a session asks for something its grant does not allow. The server records it as a denial. */
export class Denied extends Error {}

export const good = (text: string, more: string | null = null): ToolResult => ({ ok: true, text, more })
export const bad = (text: string): ToolResult => ({ ok: false, text, more: null })

// Markdown with a block of YAML at the top, the form memory records and skills share.

export type Parsed = { ok: true; meta: Record<string, unknown>; body: string } | { ok: false; problem: string }

export function parseFrontmatter(text: string): Parsed {
  const block = /^\uFEFF?---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(text)
  if (!block) return { ok: false, problem: "It does not start with a block of details between two --- lines." }
  if (block[1]!.length > 32 * 1024) return { ok: false, problem: "The details at the top are too long to read." }
  try {
    const meta = Bun.YAML.parse(block[1]!)
    if (meta === null || typeof meta !== "object" || Array.isArray(meta)) return { ok: false, problem: "The details at the top are not a list of names and values." }
    return { ok: true, meta: { ...meta }, body: text.slice(block[0].length).replace(/^\s*\n/, "").trimEnd() }
  } catch (error) {
    return { ok: false, problem: `The details at the top cannot be read: ${error instanceof Error ? error.message : String(error)}` }
  }
}

/** Every value is written as JSON, which YAML reads as is, so no title or path can break the block. */
export function writeFrontmatter(meta: Record<string, unknown>, body: string): string {
  const rows = Object.entries(meta).filter(([, value]) => value !== null && value !== undefined)
  return `---\n${rows.map(([name, value]) => `${/^[\w-]+$/.test(name) ? name : JSON.stringify(name)}: ${plain(value)}`).join("\n")}\n---\n\n${body.trim()}\n`
}

/** Leaves quotes off where they add nothing, because people read and edit these files. */
const plain = (value: unknown) => (typeof value === "string" && /^[A-Za-z][\w:.-]*\w$/.test(value) && !/^(true|false|null|yes|no|on|off)$/i.test(value) ? value : JSON.stringify(value))

// The pages of the app. The service serves them from a folder, so they are laid out in one for as long as it runs.

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { carry } from "./carry" with { type: "macro" }

export const pages: Record<string, string> = await carry("app/dist")

/** Gives the folder. It goes when this process ends. */
export function layOut(): string {
  const root = mkdtempSync(join(tmpdir(), "daychain-pages-"))
  process.on("exit", () => rmSync(root, { recursive: true, force: true }))
  for (const [path, base64] of Object.entries(pages)) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), Buffer.from(base64, "base64"))
  }
  return root
}

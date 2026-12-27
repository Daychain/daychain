// Opens a line of a change in the editor of this computer. Editors listen to an address of their own. The service does not
// say where a project lies on the disk, so a person says it once, and only this device keeps it.

import { inApp } from "../../../shell/ui/calls"
import { copy } from "../actions"

export type Editor = "vscode" | "cursor" | "windsurf" | "zed" | "idea"
export type Desk = { editor: Editor; /** The folder of the project on this computer. */ folder: string }

const slashes = (path: string): string => path.replaceAll("\\", "/")
/** Each part by itself, so that no sign of a file name becomes a part of the address. */
const safe = (path: string): string => path.split("/").map(encodeURIComponent).join("/").replace(/^([A-Za-z])%3A/, "$1:")

export const EDITORS: Record<Editor, { name: string; address: (file: string, line: number) => string }> = {
  vscode: { name: "Visual Studio Code", address: (file, line) => `vscode://file/${safe(file)}:${line}` },
  cursor: { name: "Cursor", address: (file, line) => `cursor://file/${safe(file)}:${line}` },
  windsurf: { name: "Windsurf", address: (file, line) => `windsurf://file/${safe(file)}:${line}` },
  zed: { name: "Zed", address: (file, line) => `zed://file/${safe(file)}:${line}` },
  idea: { name: "IntelliJ, WebStorm and the others of JetBrains", address: (file, line) => `idea://open?file=${encodeURIComponent(`/${file}`)}&line=${line}` },
}

export const isDesk = (value: unknown): value is Desk | null => {
  const it = value as Desk | null
  return it === null || (typeof it === "object" && typeof it.folder === "string" && Object.hasOwn(EDITORS, it.editor))
}
/** A whole path from the top of the disk, on a Mac, on Linux or on Windows. */
export const isFolder = (text: string): boolean => /^(\/|[A-Za-z]:[\\/])/.test(text.trim()) && !slashes(text).split("/").includes("..")

/** The path comes from a change that somebody else wrote. One that leads out of the project is never opened. */
export function addressOf({ editor, folder }: Desk, path: string, line: number): string | null {
  const parts = slashes(path).split("/")
  if (!isFolder(folder) || !path || path.startsWith("/") || /^[A-Za-z]:/.test(path) || /[\0-\x1f]/.test(path) || parts.includes("..") || parts.includes(".")) return null
  return EDITORS[editor].address(`${slashes(folder.trim()).replace(/\/+$/, "").replace(/^\/+/, "")}/${parts.join("/")}`, Math.max(1, Math.floor(line)))
}

/**
 * The window of the desktop app opens no other programs, so there the place is copied: every editor takes it in the box
 * that opens a file.
 */
export const opensEditors = (): boolean => !inApp()

export function openAt(desk: Desk | null, path: string, line: number): void {
  const address = opensEditors() && desk ? addressOf(desk, path, line) : null
  if (!address) return void copy(`${path}:${line}`, "The place in the file")
  // A link and not a new window: that would leave an empty one behind.
  const link = document.createElement("a")
  link.href = address
  link.click()
}

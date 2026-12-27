// Looks for a value everywhere it could have been left: in every file of a folder,
// in a text, in the list of processes and in their environment.

import { lstatSync, readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"

/** The ways in which a value can stand somewhere. More than `hide` knows, because here nothing may be missed. */
export function forms(value: string): string[] {
  const bytes = Buffer.from(value), base64 = [0, 1, 2].map(before => Buffer.concat([Buffer.alloc(before), bytes]).toString("base64").slice(Math.ceil((before * 8) / 6), Math.floor(((before + bytes.length) * 8) / 6)))
  return [...new Set([value, encodeURIComponent(value), JSON.stringify(value).slice(1, -1), bytes.toString("hex"), bytes.toString("hex").toUpperCase(), Buffer.from(value, "utf16le").toString("latin1"), [...value].reverse().join(""), ...base64, ...base64.map(text => text.replaceAll("+", "-").replaceAll("/", "_"))])]
}
/** The names of the values that stand in the text. */
export const inText = (text: string, values: Record<string, string>): string[] => Object.entries(values).filter(([, value]) => forms(value).some(form => text.includes(form))).map(([name]) => name)

export function inFolder(folder: string, values: Record<string, string>): string[] {
  return readdirSync(folder, { recursive: true, encoding: "utf8" }).flatMap(name => {
    const file = join(folder, name)
    // On a machine that is in use, a file can be gone by now, and a link leads to a file that is searched under its own name.
    const read = (): string => { try { return lstatSync(file).isFile() ? readFileSync(file, "latin1") : "" } catch { return "" } }
    return inText(`${name}\n${read()}`, values).map(found => `${name}: ${found}`)
  })
}

/** Every process that this user can see, with its words and its environment. */
export function processes(): string {
  if (process.platform !== "linux") return Bun.spawnSync(["/bin/ps", "eww", "-A", "-o", "pid,command"]).stdout.toString()
  return readdirSync("/proc").filter(name => /^\d+$/.test(name)).flatMap(pid => ["cmdline", "environ"].map(what => { try { return `${pid} ${readFileSync(`/proc/${pid}/${what}`, "latin1").replaceAll("\0", " ")}` } catch { return "" } })).join("\n")
}

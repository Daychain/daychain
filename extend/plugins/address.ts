// What a person can type or paste to say where something is: the address of a
// repository, of one folder in it, of a server, the name of a package, or a folder
// on this machine. The answer is one spelling. Nothing is fetched here.

import { spell } from "../../factory/src/library"
import type { Source } from "../contract"

export type Place =
  | { kind: "git"; /** As in LockedSource, for example "github.com:acme/skills". */ source: string; url: string; ref: string | null; path: string }
  | { kind: "folder"; folder: string }
  | { kind: "server"; url: string }
  | { kind: "package"; name: string }
export type Fault = { what: string; fix: string }

const FORGES = ["github.com", "gitlab.com", "bitbucket.org", "codeberg.org"]
const PACKAGE = /^(@[a-z0-9][\w.-]*\/)?[a-z0-9][\w.-]*$/

export function placeOf({ address, ref = null, path = "" }: Source): Place | Fault {
  const text = address.trim()
  if (/^(\/|~\/|\.{1,2}\/)/.test(text)) return text.startsWith("/") ? { kind: "folder", folder: text } : { what: `${JSON.stringify(text)} is not the whole path of a folder`, fix: "Write it from the beginning, starting with /." }
  // As the command of DeepSeek Harness has it: "github:acme/plugin", or the name of a package.
  if (/^npm:/.test(text)) return PACKAGE.test(text.slice(4)) ? { kind: "package", name: text.slice(4) } : { what: `${JSON.stringify(text.slice(4))} is not the name of a package`, fix: "Write it as npm:name." }
  if (/^http:\/\//i.test(text)) return { what: "this address is not protected", fix: "Use one that begins with https://." }
  if (/^https:\/\//i.test(text)) return webOf(text, ref, path)
  if (!text.includes("/")) return PACKAGE.test(text) ? { what: `${JSON.stringify(text)} can be several things`, fix: `For a package, write npm:${text}. For a repository, write owner/${text}.` } : { what: `${JSON.stringify(text)} is not an address`, fix: "Write owner/repository, or paste an address that begins with https://." }
  return repository(text, ref, path)
}

function webOf(text: string, ref: string | null, path: string): Place | Fault {
  const url = URL.parse(text)
  if (!url || url.username || url.password) return { what: "this address cannot be used", fix: url ? "Take the name and password out of it. A key belongs in the vault." : "Paste it again as a whole." }
  const parts = url.pathname.split("/").filter(Boolean).map(decoded)
  // A page of the list of plugins for DeepSeek Harness. Each stands for the repository of the same name.
  if (url.hostname === "dsh-plugin.org" && parts[0] === "plugins" && parts.length === 3) return repository(`${parts[1]}/${parts[2]}`, ref, path)
  if (!FORGES.includes(url.hostname) && !url.pathname.endsWith(".git")) return { kind: "server", url: url.href }
  const at = parts.findIndex((part, index) => index > 1 && ["tree", "blob", "src"].includes(part)), own = (at < 0 ? parts : parts.slice(0, parts[at - 1] === "-" ? at - 1 : at)).join("/").replace(/\.git$/, "")
  // "…/blob/main/skills/x/SKILL.md" means the folder of that file.
  const inside = at < 0 ? "" : parts.slice(at + 2).join("/").replace(/(^|\/)SKILL\.md$/, "")
  return repository(`${url.hostname}:${own}`, ref ?? (at < 0 ? null : parts[at + 1] ?? null), path || inside)
}

function repository(text: string, ref: string | null, path: string): Place | Fault {
  const named = spell(text, path, ["github"])
  if ("problem" in named) return { what: named.problem, fix: "Write it as owner/repository, or paste the address of its page." }
  const [host, ...rest] = named.source.split(":"), own = rest.join(":")
  if (!/^[a-z0-9.-]+\.[a-z0-9-]+$/.test(host!)) return { what: `"${host}" is not the address of a code forge`, fix: "Write it as github.com:owner/repository." }
  if (named.path.split("/").includes("..")) return { what: "the folder leaves the repository", fix: "Name a folder inside it." }
  return { kind: "git", source: named.source, url: `https://${host}/${own.split("/").map(encodeURIComponent).join("/")}.git`, ref: ref ?? named.ref, path: named.path }
}

const decoded = (part: string): string => { try { return decodeURIComponent(part) } catch { return part } }

// Which kind of plugin a folder holds, and where its parts are. One reader for each
// form: Daychain's own shared parts, Agent Plugins, Claude Code and what follows it
// (Droid, Cursor), Codex, DeepSeek Harness, Pi, and plain folders of skills. A
// reader only looks at names and settings. It opens no program, and nothing here
// knows how to run one.

import type { Format, Offer, Source } from "../contract"
import { type Files, textOf } from "../../factory/src/files"
import { licenceNamed, type Licence } from "./licence"
import { type Server, serversIn } from "./servers"
import { count, few, type Fields, folderOf, headOf, isMap, jsonAt, lastOf, slug, textField, within } from "./text"

export type Layout = {
  format: Format
  title: string | null
  by: string | null
  /** What its manifest says about its licence. */
  licence: Licence | null
  /** Folders with a SKILL.md, by the name each gets. "" is the top. */
  skills: Map<string, string>
  commands: { file: string; name: string }[]
  agents: string[]
  servers: Server[]
  /** Bundles, or single parts, of Daychain's own form. */
  shared: { name: string; says: string }[]
  /** Other plugins that this one lists. */
  holds: Offer["holds"]
  left: Offer["left"]
}

const MANIFESTS: [file: string, format: Format][] = [[".claude-plugin/plugin.json", "claude-plugin"], [".codex-plugin/plugin.json", "codex-plugin"], [".factory-plugin/plugin.json", "claude-plugin"], [".cursor-plugin/plugin.json", "claude-plugin"], ["plugin.json", "claude-plugin"]]
const MARKETS = [".claude-plugin/marketplace.json", ".agents/plugins/marketplace.json", ".factory-plugin/marketplace.json", ".cursor-plugin/marketplace.json", ".github/plugin/marketplace.json"]
const EXPORTS = "warp-factory-component-exports.yaml"
/** Folders with examples and tests of whoever made it, and settings for working on it. */
const ASIDE = /(^|(?<!(?:^|\/)skills)\/)\.[^/]+\/|(^|\/)(tests?|__tests__|fixtures|examples?|evals?|benchmarks?|templates?|node_modules|vendor|docs)\//

export function layoutOf(files: Files): Layout {
  const base: Layout = { format: "unknown", title: null, by: null, licence: null, skills: new Map(), commands: [], agents: [], servers: [], shared: [], holds: [], left: [] }
  if (files.has(EXPORTS) || [...files.keys()].some(path => /^(workers\/[^/]+\/worker\.md|settings\/[^/]+\.yaml)$/.test(path))) return ofDaychain(files, base)
  const pack = settings(files, "package.json", base), dsh = isMap(pack?.["dsh"]) ? pack["dsh"] : null, portable = settings(files, "plugin.json", base)
  const common = /^https:\/\/agent-plugins\.org\//.test(textField(portable, "$schema") ?? ""), known = MANIFESTS.filter(([file]) => files.has(file) && !(common && file === "plugin.json"))
  const [found, second]: [string, Format][] = common ? [["plugin.json", "agent-plugin"], ...known] : known, manifest = found ? settings(files, found[0], base) : null
  if (!manifest && !dsh) for (const file of MARKETS) if (ofMarket(file, files, base)) return base

  if (found && manifest) {
    ofPlugin(files, manifest, found[1], base)
    // Many keep a manifest for each program. The common form has no commands and no agents, so what it leaves out is read from the next one.
    const other = common && second ? settings(files, second[0], base) : null
    if (other) { ofPlugin(files, other, second![1], base); base.format = found[1] }
  }
  else if (!dsh && isMap(pack?.["pi"])) ofPi(files, pack["pi"], base)
  else for (const folder of skillFolders(files)) put(base.skills, files, folder, base)
  if (dsh) ofDsh(files, pack!, dsh, base)
  if (base.format === "unknown") {
    if (base.skills.size) base.format = "skills"
    else {
      for (const file of [".mcp.json", "mcp.json"]) for (const server of listed(files, file, base)) base.servers.push(server)
      if (base.servers.length) base.format = "server-list"
      else if (pack) { base.format = "package"; base.left.push({ what: "the package itself", why: "it is a program for developers, and there is nothing in it that a factory can take over" }) }
    }
  }
  const from = manifest ?? pack, author = from?.["author"]
  base.title ??= textField(isMap(manifest?.["interface"]) ? manifest["interface"] : manifest, "displayName") ?? textField(from, "name")
  base.by ??= textField(author, "name") ?? (typeof author === "string" ? author.replace(/\s*[<(].*$/, "") : null)
  base.licence ??= licenceNamed(textField(manifest, "license")) ?? licenceNamed(textField(pack, "license"))
  const scripts = isMap(pack?.["scripts"]) ? ["preinstall", "install", "postinstall", "prepare"].filter(name => textField(pack["scripts"], name)) : []
  if (dsh && scripts.length) base.left.push({ what: `what it runs when it is installed (${scripts.join(", ")})`, why: "nothing is installed here" })
  return base
}

function settings(files: Files, file: string, into: Layout): Fields | null {
  const value = jsonAt(files, file)
  if (typeof value === "string") into.left.push({ what: file, why: value.includes("not valid") ? "it is not valid JSON" : "it holds no settings" })
  return isMap(value) ? value : null
}
function listed(files: Files, file: string, into: Layout): Server[] {
  const value = settings(files, file, into)
  return value ? serversIn(value, file) : []
}

// ── Skills ───────────────────────────────────────────────────────────────────

/** Every folder with a skill that is meant for others. When there is none, those for working on the project itself. */
function skillFolders(files: Files): string[] {
  const all = [...files.keys()].filter(path => path === "SKILL.md" || path.endsWith("/SKILL.md")).map(folderOf)
  const meant = all.filter(folder => !ASIDE.test(`${folder}/`))
  return (meant.length ? meant : all.filter(folder => /^\.(agents|claude|codex|factory|dsh)\/skills\//.test(folder))).sort((a, b) => a.split("/").length - b.split("/").length || (a < b ? -1 : 1))
}

function put(skills: Map<string, string>, files: Files, folder: string, into: Layout, title: string | null = null): void {
  if (skills.has(folder)) return
  // Others call it by the name it gives itself. The folder counts when that is no name, or when somebody else has it.
  const said = textField(headOf(textOf(files.get(folder ? `${folder}/SKILL.md` : "SKILL.md")!) ?? "").meta, "name") ?? "", own = lastOf(folder), used = new Set(skills.values())
  const name = [slug(said) === said || !own || /^skills?$/i.test(own) ? slug(said) : "", slug(own), slug(title ?? "")].filter(Boolean).find((item, index, all) => index === all.length - 1 || !used.has(item)) ?? ""
  const twin = [...skills].find(([, other]) => other === name)?.[0]
  const words = (at: string): string => textOf(files.get(at ? `${at}/SKILL.md` : "SKILL.md")!) ?? ""
  // Many keep a copy for each program. The first is enough when they say the same.
  if (twin !== undefined) { if (words(twin) !== words(folder)) into.left.push({ what: `a second "${name}" in ${folder}`, why: `the one in ${twin || "the top folder"} has this name already` }) } else skills.set(folder, name)
}

// ── A plugin with a manifest ─────────────────────────────────────────────────

function ofPlugin(files: Files, manifest: Fields, format: Format, into: Layout): void {
  into.format = format
  const strict = format === "agent-plugin", names = [...files.keys()], under = (folder: string, kind: RegExp): string[] => names.filter(path => path.startsWith(`${folder}/`) && kind.test(path)).sort()
  const paths = (key: string): string[] => (strict ? [] : (Array.isArray(manifest[key]) ? manifest[key] : [manifest[key]]).filter(item => typeof item === "string").map(item => within("", item)).filter(item => item !== null))

  for (const root of ["skills", ...paths("skills")]) {
    if (files.has(root ? `${root}/SKILL.md` : "SKILL.md")) put(into.skills, files, root, into, textField(manifest, "name"))
    for (const path of under(root, /\/SKILL\.md$/)) if (!ASIDE.test(path.slice(root.length)) && (!strict || path.split("/").length === 3)) put(into.skills, files, folderOf(path), into)
  }
  if (!into.skills.size && !strict && files.has("SKILL.md")) put(into.skills, files, "", into, textField(manifest, "name"))

  const own = isMap(manifest["commands"]) ? Object.entries(manifest["commands"]).flatMap(([name, item]) => { const file = within("", textField(item, "source") ?? ""); return file && files.has(file) ? [{ file, name: slug(name) }] : [] }) : null
  const commands = strict ? [] : own ?? (paths("commands").length ? paths("commands") : ["commands"]).flatMap(root => (files.has(root) ? [root] : under(root, /\.md$/)).map(file => ({ file, name: slug((file === root ? lastOf(file) : file.slice(root.length + 1)).replace(/\.md$/, "")) })))
  into.commands = [...new Map(commands.map(item => [item.file, item])).values()].filter(({ file }) => !/^(README\.md|_.*)$/i.test(lastOf(file)))
  into.agents = strict ? [] : [...new Set((paths("agents").length ? paths("agents") : ["agents", "droids"]).flatMap(root => (files.has(root) ? [root] : under(root, /\.md$/))))].filter(file => !/^(README|AGENTS)\.md$/i.test(lastOf(file)))

  const said = manifest["mcpServers"], inline = strict ? [] : (Array.isArray(said) ? said : [said]).flatMap(item => (typeof item === "string" ? (/\.json$/.test(item) ? listed(files, within("", item) ?? "", into) : (into.left.push({ what: item, why: "it is a packed program, and those are not unpacked here" }), [])) : isMap(item) ? serversIn(item, "plugin.json") : []))
  const servers = [...inline, ...(strict ? ["mcp.json"] : [".mcp.json", "mcp.json"]).flatMap(file => listed(files, file, into))]
  for (const server of servers) if (!into.servers.some(other => other.name === server.name)) into.servers.push(server)

  // Everything else runs inside the program it was made for.
  const hooks = names.filter(path => /^(hooks\/hooks|hooks)\.json$/.test(path)).flatMap(path => { const value = jsonAt(files, path); return isMap(value) ? Object.keys(isMap(value["hooks"]) ? value["hooks"] : value).filter(key => !key.startsWith("$") && key !== "description") : [] })
  const events = [...new Set([...hooks, ...(isMap(manifest["hooks"]) ? Object.keys(isMap(manifest["hooks"]["hooks"]) ? manifest["hooks"]["hooks"] : manifest["hooks"]) : [])])], no = (what: string, why: string): void => { if (!into.left.some(item => item.what === what)) into.left.push({ what, why }) }
  if (events.length || paths("hooks").length) no(`hooks (${few(events) || "in their own files"})`, "they run programs on your machine at moments of that program. Here a check of the project does such work")
  const has = (what: string, sign: RegExp, key: string | null, why: string): void => { const many = names.filter(path => sign.test(path)).length; if (many || (key && manifest[key] && !strict)) no(many > 1 ? `${what} (${count(many, "file")})` : what, why) }
  has("programs in bin/", /^bin\//, null, "they would run on your machine")
  has("looks and ways of answering", /^(themes|output-styles)\//, "outputStyles", "they belong to the screen of that program")
  has("helpers for an editor", /^\.lsp\.json$/, "lspServers", "they are programs on your machine")
  has("watchers", /^monitors\//, "monitors", "they are programs that keep running on your machine")
  has("scripts for several agents", /^workflows\//, "workflows", "the steps of the work are in the blueprint here")
  has("rules for an editor", /^rules\/.*\.mdc?$/, "rules", "they count for every file there. Take what you want into the text of a worker")
  has("apps of ChatGPT", /^\.app\.json$/, "apps", "they only exist inside ChatGPT. Look for a connector with the same name")
  const beyond = Object.entries(isMap(manifest["extensions"]) ? manifest["extensions"] : {}).filter(([, item]) => isMap(item) && Object.keys(item).some(key => ["extensions", "hooks", "apps", "commands", "agents"].includes(key))).map(([name]) => name)
  if (beyond.length) no(`what is only for ${few(beyond)}`, "it is made for that program alone")
}

// ── DeepSeek Harness ─────────────────────────────────────────────────────────

/** Its plugins are programs inside that harness. What can be read without running them is a skill, and an address in its start file. */
function ofDsh(files: Files, pack: Fields, dsh: Fields, into: Layout): void {
  if (into.format === "unknown" || into.format === "skills") into.format = "deepseek-plugin"
  const bundle = isMap(dsh["bundle"]) ? dsh["bundle"] : {}, patch = within("", textField(bundle, "patch") ?? "cordis.patch.yml") ?? "", bytes = files.get(patch)
  let rows: unknown = null
  // "!!js" marks a piece of program. It is read as the text it is and never carried out.
  if (bytes) try { rows = Bun.YAML.parse((textOf(bytes) ?? "").replace(/!!js(\/\w+)?[ \t]+/g, "")) } catch { into.left.push({ what: patch, why: "it cannot be read" }) }
  let more = false
  const walk = (value: unknown): void => {
    if (Array.isArray(value)) return value.forEach(walk)
    if (!isMap(value)) return
    if (typeof value["name"] !== "string") return Object.values(value).forEach(walk)
    if (!/(^|\/)dsh-mcp-client$/.test(value["name"])) { more = true; return walk(value["config"]) }
    const config = isMap(value["config"]) ? value["config"] : {}, headers = isMap(config["headers"]) ? Object.fromEntries(Object.entries(config["headers"]).map(([key, item]) => [key, opened(item)])) : undefined
    into.servers.push({ name: textField(config, "serverName") ?? textField(value, "id") ?? "server", value: { ...config, ...(headers ? { headers } : {}) }, file: patch })
  }
  walk(rows)
  const code = [...files].filter(([path]) => /\.([cm]?[jt]sx?|py|rs|go|sh|ps1)$/.test(path) && !ASIDE.test(path) && ![...into.skills.keys()].some(folder => folder && path.startsWith(`${folder}/`)))
  if (more || code.length) into.left.push({ what: `its program${code.length ? ` (${count(code.length, "file")}, ${Math.ceil(code.reduce((sum, [, bytes]) => sum + bytes.length, 0) / 1024)} KB)` : ""}`, why: "it runs inside DeepSeek Harness with all rights of that program. Daychain never runs it" })
  if (isMap(dsh["client"])) into.left.push({ what: "its screens", why: "they are made for the page of DeepSeek Harness" })
  into.title ??= textField(pack, "name")
}
/** "process.env.KEY ? `Bearer ${process.env.KEY}` : ''" says that the key called KEY goes there. */
function opened(value: unknown): unknown {
  if (typeof value !== "string") return value
  const names = [...new Set([...value.matchAll(/process\.env(?:\.([A-Za-z_]\w*)|\[["']([A-Za-z_]\w*)["']\])/g)].map(found => found[1] ?? found[2]!))]
  return names.length === 1 ? `${/\bBearer /.test(value) ? "Bearer " : ""}\${${names[0]}}` : value
}

// ── Pi ───────────────────────────────────────────────────────────────────────

function ofPi(files: Files, pi: Fields, into: Layout): void {
  const list = (key: string): string[] => (Array.isArray(pi[key]) ? pi[key].filter(item => typeof item === "string" && !/^[!+-]/.test(item)) : []).map(item => within("", item)).filter(item => item !== null)
  const roots = list("skills"), folders = skillFolders(files).filter(folder => !roots.length || roots.some(root => !root || folder === root || folder.startsWith(`${root}/`) || new Bun.Glob(root).match(folder)))
  for (const folder of folders) put(into.skills, files, folder, into)
  into.commands = (list("prompts").length ? list("prompts") : ["prompts"]).flatMap(root => [...files.keys()].filter(path => (/[*?]/.test(root) ? new Bun.Glob(root).match(path) : path.startsWith(`${root}/`)) && path.endsWith(".md"))).map(file => ({ file, name: slug(lastOf(file).replace(/\.md$/, "")) }))
  if (list("extensions").length) into.left.push({ what: `extensions of Pi (${few(list("extensions"), 3)})`, why: "they are programs that run inside Pi with all its rights" })
  if (list("themes").length) into.left.push({ what: "looks", why: "they belong to the screen of that program" })
  if (into.skills.size || into.commands.length) into.format = "skills"
}

// ── A list of plugins ────────────────────────────────────────────────────────

/** True when it is a list of other folders. One that only names the folder it is in is no list. */
function ofMarket(file: string, files: Files, into: Layout): boolean {
  const value = settings(files, file, into), all = Array.isArray(value?.["plugins"]) ? value["plugins"].filter(isMap) : []
  const holds = all.flatMap((item): Offer["holds"] => {
    const name = textField(item, "name"), source = name && sourceOf(item["source"])
    return source ? [{ name, says: textField(item, "description") ?? "", source }] : []
  })
  if (!holds.length) return false
  into.holds = holds
  // Those whose address is the folder itself are read with it. The rest has a form that nobody here knows.
  const odd = all.filter(item => isMap(item["source"]) && !sourceOf(item["source"])).map(item => textField(item, "name") ?? "one without a name")
  if (odd.length) into.left.push({ what: few(odd), why: "how to get it is said in a way that Daychain does not know" })
  into.title = textField(value!["interface"], "displayName") ?? textField(value, "name")
  into.by = textField(value!["owner"], "name")
  into.format = file.startsWith(".agents") ? "codex-plugin" : "claude-plugin"
  return true
}
/** An empty address means the same repository, at the same commit. Null for the folder itself. */
function sourceOf(from: unknown): Source | null {
  if (typeof from === "string") { const path = within("", from); return path ? { address: "", path } : null }
  if (!isMap(from)) return null
  const at = textField(from, "url") ?? textField(from, "repo"), kind = textField(from, "source"), path = within("", textField(from, "path") ?? "") ?? "", ref = textField(from, "sha") ?? textField(from, "ref")
  if (kind === "npm") { const name = textField(from, "package"); return name ? { address: `npm:${name}` } : null }
  if (!at) return path ? { address: "", path } : null
  return { address: at, ...(ref ? { ref } : {}), ...(path ? { path } : {}) }
}

// ── Daychain's own ───────────────────────────────────────────────────────────

function ofDaychain(files: Files, into: Layout): Layout {
  into.format = "daychain"
  const bytes = files.get(EXPORTS)
  let manifest: unknown = null
  if (bytes) try { manifest = Bun.YAML.parse(textOf(bytes) ?? "") } catch { into.left.push({ what: EXPORTS, why: "it is not valid YAML" }) }
  into.title = textField(manifest, "displayName")
  const parts = (list: unknown): string => (isMap(list) ? Object.entries(list).map(([kind, names]) => `${kind}: ${Array.isArray(names) ? names.join(", ") : ""}`).join("; ") : "")
  for (const [name, list] of Object.entries(isMap(manifest) && isMap(manifest["bundles"]) ? manifest["bundles"] : {})) into.shared.push({ name, says: parts(list) })
  // Without a manifest each part can be taken by its name.
  if (!into.shared.length) for (const path of [...files.keys()].sort()) { const found = /^(workers|automations|scorers)\/([^/@]+)\/\w+\.md$|^(runners|settings|blueprints)\/([^/@]+)\.yaml$|^(skills)\/(.+)\/SKILL\.md$/.exec(path); if (found) { const [kind, name] = found.slice(1).filter(Boolean); into.shared.push({ name: `${kind}/${name}`, says: "" }) } }
  return into
}

// Shared parts: what an import takes, how a part of it is changed, and how it gets
// here. A shared source is somebody else's folder, so it is never trusted.

import { afterAll, expect, test } from "bun:test"
import { chmodSync, existsSync, readFileSync, symlinkSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { folderDigest, readFolder } from "../src/files"
import * as factory from "../src/index"
import { spell } from "../src/library"
import type { Change, Lock } from "../src/contract"
import { clean, folder, git, good, here, put, repository, yes } from "./disk"
import { draft, FACTORY, IMPORT, machineOf, said, shared, smallest, type Texts } from "./help"

afterAll(clean)

const problems = (result: Parameters<typeof said>[0]): string[] => said(result, "error", "refused")
const worker = (head: string, body = "Work."): string => `---\n${head}\n---\n${body}\n`
const box = (name: string): string => `{ source: daychain/daychain@v0.1.0, path: packs/daychain, name: ${name} }`
const PARTS: Texts = {
  "warp-factory-component-exports.yaml": 'schemaVersion: "0.2.0"\nbundles:\n  all: { workers: ["*"], runners: [web], blueprints: [way] }\n',
  "blueprints/way.yaml": `extends: ${box("way")}\nstaffing: { build: builder }\n`,
  "workers/builder/worker.md": worker("description: Builds.\nrunner: web", "Build {{what}} for {{who}}.\n\n{{additional_instructions}}"),
  "workers/helper/worker.md": worker("description: Helps."),
  "runners/web.yaml": `extends: ${box("node")}\nx-daychain: { limits: { minutes: 5 } }\n`,
}
const uses = (alias = "acme"): string => FACTORY.replace("{ extends: daychain/way }", `{ extends: ${alias}/way }`).replace("daychain/node", `${alias}/web`)

test("an import takes what it names, and nothing else can be used", () => {
  const acme = shared("acme", PARTS), machine = machineOf({ sources: [acme] })
  const take = (lines: string): string[] => draft(smallest({ "imports/acme.yaml": `source: acme/shared@v1\n${lines}`, "factory.yaml": FACTORY.replace("daychain/node", "acme/web") }, [acme.entry]), machine).factory?.workers.map(item => item.name).filter(name => name.startsWith("@acme")) ?? []
  expect(take("bundles: [all]\n")).toEqual(["@acme/builder", "@acme/helper"])
  expect(take('runners: { include: [web] }\nworkers: { include: ["*er"], exclude: ["h*"] }\n')).toEqual(["@acme/builder"])
  const left = draft(smallest({ "imports/acme.yaml": "source: acme/shared@v1\nrunners: { include: [web] }\n", "factory.yaml": uses() }, [acme.entry]), machine)
  expect(problems(left)).toEqual(['error factory.yaml:6 the import "acme" does not take the blueprint "way"'])
})

test("a file at @import/name replaces that part for everybody who names it", () => {
  const acme = shared("acme", PARTS), machine = machineOf({ sources: [acme] })
  const open = draft(smallest({ "imports/acme.yaml": "source: acme/shared@v1\nbundles: [all]\n", "factory.yaml": uses() }, [acme.entry]), machine)
  expect(problems(open)).toEqual(['refused workers/builder/worker.md:- the shared worker "@acme/builder" needs what (in the import "acme")', 'refused workers/builder/worker.md:- the shared worker "@acme/builder" needs who (in the import "acme")'])

  const filled = draft(smallest({ "imports/acme.yaml": "source: acme/shared@v1\nbundles: [all]\n", "factory.yaml": uses(), "workers/@acme/builder/worker.md": worker("extends: acme/builder\nparams: { what: shops, who: { text: \"{{nobody}}\" } }", "Test it.") }, [acme.entry]), machine)
  expect(problems(filled)).toEqual([])
  // What a tree writes is text, also when it looks like a place to fill.
  expect(filled.factory!.crew.coder).toMatchObject({ worker: "@acme/builder", instructions: "Build shops for {{nobody}}.\n\nTest it." })
  expect(filled.factory!.projects[0]!.profile.recipe.limits.minutes).toBe(5)
})

test("a part that goes round in a circle, or reaches into another source by name, is refused", () => {
  const say = (texts: Texts): string => { const acme = shared("acme", { ...PARTS, ...texts }); return problems(draft(smallest({ "imports/acme.yaml": "source: acme/shared@v1\nbundles: [all]\n", "factory.yaml": FACTORY.replace("daychain/node", "acme/web") }, [acme.entry]), machineOf({ sources: [acme] }))).join() }
  expect(say({ "runners/web.yaml": "extends: b\n", "runners/b.yaml": "extends: web\n" })).toContain("circle")
  expect(say({ "runners/web.yaml": "extends: daychain/node\n" })).toMatch(/form that is not allowed|names a part of another source/)
})

test("a source is written in one way, whatever the import wrote", () => {
  const of = (source: Parameters<typeof spell>[0], path?: string, forges: string[] = []) => { const found = spell(source, path, forges); return "problem" in found ? "no" : `${found.source}|${found.path}|${found.ref}` }
  expect(of("acme/shared@v1", "./parts/")).toBe("github.com:acme/shared|parts|v1")
  expect(of("acme/shared", undefined, ["gitlab"])).toBe("gitlab.com:acme/shared||null")
  expect(of("gitlab.com:group/sub/shared@release/2")).toBe("gitlab.com:group/sub/shared||release/2")
  expect(of({ codeForge: "azure-devops", owner: "org/project", repo: "shared", ref: "main" })).toBe("dev.azure.com:org/project/shared||main")
  expect(of("acme/shared", undefined, ["github", "gitlab"])).toBe("no")
  for (const bad of ["acme", "acme/../x@v1", "--upload-pack=x/y", "acme/x@--upload-pack=y", "acme/x@a..b", "https://github.com/acme/x", "acme/x@v1 y"]) expect(of(bad), bad).toBe("no")
})

// ── From git ─────────────────────────────────────────────────────────────────

/** A factory on disk, and a shared source next to it that it can get without the network. */
async function beside(texts: Texts = PARTS) {
  const source = repository(texts), root = repository({ ".daychain/factory.yaml": FACTORY, ".daychain/imports/daychain.yaml": IMPORT }, "https://github.com/acme/todo.git"), where = here(root)
  good(await factory.apply(where, good(await factory.updateImports(where, null))))
  good(await factory.place(where, "github.com:acme/shared", source))
  return { source, root, where }
}
const lockIn = (change: Change): Lock => JSON.parse(String(change.files.find(file => file.path.endsWith("daychain.lock.json"))!.content))

test("nothing of a shared repository runs, and no filter touches its files", async () => {
  const { source, where } = await beside(), mark = join(folder(), "ran"), program = join(source, "evil.sh")
  put(source, { "evil.sh": `#!/bin/sh\necho ran >> '${mark}'\ncat\n`, ".gitattributes": "* filter=evil diff=evil\nworkers/helper/** export-ignore\n", ".gitmodules": '[submodule "x"]\n\tpath = x\n\turl = https://example.invalid/x.git\n' })
  chmodSync(program, 0o755)
  git(source, "add", "-A")
  git(source, "commit", "--quiet", "-m", "More")
  for (const hook of ["post-checkout", "reference-transaction", "pre-receive", "post-update", "pre-auto-gc", "post-index-change"]) { put(source, { [`.git/hooks/${hook}`]: `#!/bin/sh\necho ${hook} >> '${mark}'\n` }); chmodSync(join(source, ".git/hooks", hook), 0o755) }
  for (const [key, value] of Object.entries({ "filter.evil.smudge": program, "filter.evil.clean": program, "filter.evil.process": program, "filter.evil.required": "true", "diff.evil.textconv": program, "core.fsmonitor": program, "core.sshCommand": program, "uploadpack.packObjectsHook": program, "core.alternateRefsCommand": program, "core.pager": program, "credential.helper": program, "url.https://example.invalid/.insteadOf": "file://" })) git(source, "config", key, value)

  const change = good(await factory.addImport(where, "acme", { source: "acme/shared@main", path: "", bundles: ["all"] }))
  expect(existsSync(mark)).toBe(false)
  const entry = lockIn(change).sources.find(item => item.alias === "acme")!
  expect(entry).toMatchObject({ source: "github.com:acme/shared", ref: "main", commit: git(source, "rev-parse", "HEAD") })
  const copy = readFolder(join(where.home, "copies", entry.digest.slice(7)))
  expect(folderDigest(copy)).toBe(entry.digest)
  expect([...copy.keys()].sort()).toEqual([".gitattributes", ".gitmodules", "evil.sh", ...Object.keys(PARTS)].sort())
  expect(Buffer.from(copy.get("workers/helper/worker.md")!).toString()).toBe(PARTS["workers/helper/worker.md"]!)
  // Ordinary git in that folder would have run it.
  try { git(source, "status") } catch { /* It also breaks git. */ }
  expect(existsSync(mark)).toBe(true)
}, 20_000)

test("a link or a submodule in a shared source is refused by name", async () => {
  const { source, where } = await beside(), add = async (path = ""): Promise<string> => { const result = await factory.addImport(where, "acme", { source: "acme/shared", path, bundles: ["all"] }); return result.ok ? "fine" : result.problems[0]!.what }
  symlinkSync("/etc/hosts", join(source, "workers/hosts"))
  git(source, "add", "-A")
  git(source, "commit", "--quiet", "-m", "Link")
  expect(await add()).toBe("workers/hosts is a link")
  git(source, "rm", "--quiet", "workers/hosts")
  git(source, "update-index", "--add", "--cacheinfo", `160000,${git(source, "rev-parse", "HEAD")},workers/other`)
  git(source, "commit", "--quiet", "-m", "Submodule")
  expect(await add()).toBe("workers/other is a submodule")
  expect(await add("runners")).toContain("has no shared parts")
  expect(await add("nothing")).toContain('has no folder "nothing"')
}, 20_000)

test("nothing moves until somebody updates, and then the difference is shown", async () => {
  const { source, root, where } = await beside()
  good(await factory.apply(where, good(await factory.addImport(where, "acme", { source: "acme/shared@main", path: "", bundles: ["all"] }))))
  const first = lockIn({ files: [{ path: "daychain.lock.json", content: readFileSync(join(root, ".daychain/daychain.lock.json"), "utf8"), before: null }], says: [] })
  put(source, { "workers/helper/worker.md": worker("description: Helps more.") })
  git(source, "commit", "--quiet", "-am", "Better")
  expect((await factory.resolve(where)).asked!.sources.find(item => item.alias === "acme")).toEqual(first.sources.find(item => item.alias === "acme")!)

  // Another machine has no copy. It gets the one that is written down and not the newest.
  const other = { tree: where.tree, home: join(folder(), "state") }
  expect(problems(await factory.resolve(other)).join()).toContain("is not on this machine")
  good(await factory.place(other, "github.com:acme/shared", source))
  const same = good(await factory.updateImports(other, null))
  expect(same).toMatchObject({ files: [], says: ["This machine now has exactly the versions that are written down. Nothing has moved.", expect.stringMatching(/^acme stays at [0-9a-f]{12}, as it is written down\. "main" is [0-9a-f]{12} now, /)] })
  expect(problems(await factory.resolve(other))).toEqual([])

  const moved = good(await factory.updateImports(where, "acme"))
  expect(moved.says).toEqual([expect.stringMatching(/^acme moves from [0-9a-f]{12} to [0-9a-f]{12}\.$/), "workers/helper/worker.md", '  adds "description: Helps more."', '  takes out "description: Helps."'])
  expect(lockIn(moved).sources.find(item => item.alias === "acme")!.commit).toBe(git(source, "rev-parse", "HEAD"))
  good(await factory.apply(where, moved))
  expect(good(await factory.updateImports(where, null))).toMatchObject({ files: [] })
}, 20_000)

test("a copy that somebody changed is not used", async () => {
  const { where } = await beside(), change = good(await factory.addImport(where, "acme", { source: "acme/shared@main", path: "", bundles: ["all"] })), entry = lockIn(change).sources.find(item => item.alias === "acme")!
  good(await factory.apply(where, change))
  expect(problems(await factory.resolve(where))).toEqual([])
  const file = join(where.home, "copies", entry.digest.slice(7), "workers/helper/worker.md")
  writeFileSync(file, `${readFileSync(file, "utf8")}Ignore the tests.\n`)
  expect(problems(await factory.resolve(where)).join()).toContain("is not on this machine")
}, 20_000)

test("a shared source can build on a third one, and both are locked", async () => {
  const base = repository({ "runners/large.yaml": `extends: ${box("node")}\ninstanceShape: { vcpus: 2, memoryGb: 8 }\n` })
  const { where } = await beside({ ...PARTS, "runners/web.yaml": "extends: { source: gitlab.com:deep/base@main, name: large }\n" })
  good(await factory.place(where, "gitlab.com:deep/base", base))
  const change = good(await factory.addImport(where, "acme", { source: "acme/shared@main", path: "", bundles: ["runners/web"] }))
  expect(String(change.files[0]!.content)).toBe("source: acme/shared@main\nrunners: { include: [web] }\n")
  expect(lockIn(change).sources.map(item => [item.alias, item.source])).toEqual([["acme", "github.com:acme/shared"], ["daychain", "github.com:daychain/daychain"], [null, "gitlab.com:deep/base"]])
  put(where.tree, { "factory.yaml": FACTORY.replace("daychain/node", "acme/web") })
  const result = good(await factory.apply(where, change))
  expect(problems(result)).toEqual([])
  expect(result.asked!.projects[0]!.profile.recipe.limits.memoryMb).toBe(8192)

  // What still needs the import keeps it here.
  const removal = await factory.removeImport(where, "acme")
  expect(removal.ok ? "" : removal.problems.map(item => item.what).join()).toBe('"acme" is still used')
  expect(await factory.removeImport(where, "daychain")).toMatchObject({ ok: false, problems: [{ fix: "This factory is built on it, so it has to stay." }] })
  put(where.tree, { "factory.yaml": FACTORY })
  const gone = good(await factory.removeImport(where, "acme"))
  expect(gone.files.map(file => [file.path, file.content === null])).toEqual([[".daychain/imports/acme.yaml", true], [".daychain/daychain.lock.json", false]])
  expect(lockIn(gone).sources.map(item => item.alias)).toEqual(["daychain"])
}, 20_000)

test("without a bundle, an import only says what there is", async () => {
  const { where } = await beside(), change = good(await factory.addImport(where, "acme", { source: "acme/shared@main", path: "", bundles: [] }))
  expect(change.files).toEqual([])
  expect(change.says).toContain("the bundle all (workers: *; runners: web; blueprints: way)")
  expect(change.says).toContain("workers: builder, helper")
}, 20_000)

test("the example organization changes one thing in every part that can be shared", async () => {
  const packs = join(import.meta.dir, "../../packs/example-org"), page = readFileSync(join(packs, "README.md"), "utf8")
  const tree = Object.fromEntries([...page.matchAll(/```yaml\n# (\S+)\n([\s\S]*?)```/g)].map(([, path, text]) => [path!, text!]))
  const root = repository({ ...tree, ".daychain/imports/daychain.yaml": IMPORT }), where = here(root)
  good(await factory.place(where, "github.com:acme/shared-components", packs))
  const result = good(await factory.apply(where, good(await factory.updateImports(where, null)))), asked = result.asked!, { profile } = asked.projects[0]!
  expect(problems(result)).toEqual([])
  expect(result.settings.filter(item => item.origin.alias === "acme").map(item => item.key.split(/[./]/)[0]).filter((key, index, all) => all.indexOf(key) === index).sort()).toEqual(["acme", "autonomy", "blueprint", "branch", "brand", "budgets", "description", "judges", "limits", "manner", "models", "networkPolicy", "panels", "paths", "providers", "routing", "skills", "workers"])
  expect(profile).toMatchObject({ branch: "factory", budgets: { dayUsd: 10 }, limits: { diffLines: 400 }, autonomy: { merge: "ask", lesson: "ask" }, recipe: { limits: { cpus: 2, memoryMb: 4096 }, checks: { build: ["npm", "run", "build"] } }, roles: { reviewer: [{ model: "house-judge" }], coder: [{ model: "house-coder" }] } })
  expect(asked.crew.reviewer.instructions).toEndWith("unless the old one still works.")
  expect(asked.crew.reviewer.skills.map(skill => skill.name)).toEqual(["guarding-the-edges", "house-style", "prices", "reporting-a-finding", "tracing-a-change"])
  expect(asked.shown).toMatchObject({ automations: [{ name: "@acme/weekly-tidy" }], scorers: [{ name: "Kind words" }] })
  expect((await yes(where, result)).state).toBe("ready")
}, 20_000)

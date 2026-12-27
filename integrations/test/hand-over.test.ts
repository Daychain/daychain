// Work that goes over and comes back: the folder of the person is never changed by it, and nothing that looks like a secret goes along.

import { afterAll, describe, expect, test } from "bun:test"
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { createHash } from "node:crypto"
import { join } from "node:path"
import { branchHere, buildsOn, commitsHere, copyBundle, git, inRepository, looksSecret, makePatch, takeBundle } from "../src/hand-over"
import { program, throwaway, trouble } from "./help"

const { home, env, done } = throwaway(), safe = { ...env, GIT_AUTHOR_NAME: "Anna", GIT_AUTHOR_EMAIL: "anna@example.com", GIT_COMMITTER_NAME: "Anna", GIT_COMMITTER_EMAIL: "anna@example.com", GIT_CONFIG_NOSYSTEM: "1" }
afterAll(done)
let count = 0
function repository(): string {
  const root = join(home, `shop ${++count}`)
  mkdirSync(join(root, "src"), { recursive: true })
  const run = (...args: string[]): void => { const ran = git(safe, root, args); if (!ran.ok) throw new Error(ran.err) }
  run("init", "-q", "-b", "main"); writeFileSync(join(root, "src/a.ts"), "one\ntwo\n"); writeFileSync(join(root, "gone.txt"), "x\n"); writeFileSync(join(root, ".gitignore"), "build/\n"); run("add", "."); run("commit", "-qm", "first"); run("switch", "-qc", "work")
  return root
}
/** Everything in a folder, also what git keeps. */
const all = (root: string): string => { const list = (folder: string): string[] => readdirSync(folder, { withFileTypes: true }).flatMap(it => (it.isDirectory() ? list(join(folder, it.name)) : it.isSymbolicLink() ? [`${join(folder, it.name)} link`] : [`${join(folder, it.name)} ${createHash("sha256").update(readFileSync(join(folder, it.name))).digest("hex")}`])); return list(root).sort().join("\n") }

describe("a patch", () => {
  test("committed, staged, changed, new, removed, binary and linked files, and the folder is as it was", () => {
    const root = repository(), run = (...args: string[]) => git(safe, root, args)
    writeFileSync(join(root, "src/b.ts"), "committed\n"); run("add", "."); run("commit", "-qm", "second")
    writeFileSync(join(root, "staged.txt"), "staged\n"); run("add", "staged.txt")
    writeFileSync(join(root, "src/a.ts"), "one\n2\n"); writeFileSync(join(root, "ü new \"file\".txt"), "new\n"); writeFileSync(join(root, "picture.bin"), new Uint8Array([0, 1, 2, 255, 0])); rmSync(join(root, "gone.txt")); symlinkSync("src/a.ts", join(root, "link"))
    mkdirSync(join(root, "build")); writeFileSync(join(root, "build/out.js"), "ignored")
    const before = all(root), made = makePatch(safe, join(root, "src"), { branch: "main" })
    expect(all(root)).toBe(before)
    expect(made.branch).toBe("work"); expect(made.left).toEqual([])
    expect(Object.fromEntries(made.files.map(file => [file.path, [file.added, file.removed]]))).toEqual({ "src/a.ts": [1, 1], "src/b.ts": [1, 0], "staged.txt": [1, 0], "ü new \"file\".txt": [1, 0], "picture.bin": [null, null], "gone.txt": [0, 1], link: [1, 0] })
    // Somebody else puts it on the same beginning and has the same files.
    const other = join(home, `other ${count}`)
    git(safe, home, ["clone", "-q", root, other]); git(safe, other, ["checkout", "-q", made.base])
    writeFileSync(join(home, "p.patch"), made.patch)
    expect(git(safe, other, ["apply", "--index", join(home, "p.patch")])).toMatchObject({ ok: true })
    for (const file of ["src/a.ts", "src/b.ts", "staged.txt", "ü new \"file\".txt", "picture.bin", "link"]) expect(readFileSync(join(other, file)).equals(readFileSync(join(root, file)))).toBe(true)
    expect(existsSync(join(other, "gone.txt"))).toBe(false)
  })
  test("what looks like a secret stays here, and is named", () => {
    const root = repository(), secrets = [".env", ".env.local", "key.pem", "deploy/id_ed25519", ".aws/config", "service-account-prod.json", "credentials.json", ".npmrc"]
    for (const path of secrets) { mkdirSync(join(root, path, ".."), { recursive: true }); writeFileSync(join(root, path), "TOP-SECRET-WORD\n") }
    writeFileSync(join(root, "ok.ts"), "fine\n")
    const made = makePatch(safe, root, { branch: "main" })
    expect([made.files.map(file => file.path), made.left.sort(), made.patch.includes("TOP-SECRET-WORD")]).toEqual([["ok.ts"], secrets.sort(), false])
    for (const path of ["src/keys.ts", "environment.ts", "secrets/readme.md", "public.pub"]) expect(looksSecret(path)).toBe(false)
  })
  test("no change is an empty patch, and no program of the repository runs", () => {
    const root = repository(), mark = join(home, "ran")
    writeFileSync(join(root, ".git/hooks/post-index-change"), `#!/bin/sh\ntouch "${mark}"\n`); chmodSync(join(root, ".git/hooks/post-index-change"), 0o755)
    const evil = program(home, "evil", `touch "${mark}"; cat`)
    git(safe, root, ["config", "core.fsmonitor", evil]); git(safe, root, ["config", "diff.external", evil]); git(safe, root, ["config", "diff.bad.textconv", evil]); writeFileSync(join(root, ".git/info/attributes"), "*.ts diff=bad\n")
    expect(makePatch(safe, root, { branch: "main" })).toMatchObject({ patch: "", files: [], left: [] })
    writeFileSync(join(root, "src/a.ts"), "x\n")
    expect(makePatch(safe, root, { branch: "main" }).files.length).toBe(1)
    expect(existsSync(mark)).toBe(false)
  })
  test("no repository, or none with a commit: said", () => {
    const empty = join(home, "empty"); mkdirSync(empty)
    expect(() => makePatch({ ...safe, GIT_CEILING_DIRECTORIES: home }, empty, { branch: null })).toThrow("in no git repository")
    git(safe, empty, ["init", "-q"])
    expect(() => makePatch(safe, empty, { branch: null })).toThrow("no commit yet")
  })
})

describe("work that comes back", () => {
  test("it becomes a branch, and nothing else changes. Other work with that name is never moved", async () => {
    const root = repository(), factory = join(home, `factory ${count}`), bundle = join(home, "w.bundle"), run = (...args: string[]) => git(safe, factory, args)
    git(safe, home, ["clone", "-q", "-b", "main", root, factory])
    run("switch", "-qc", "factory/search"); writeFileSync(join(factory, "search.ts"), "found\n"); run("add", "."); run("commit", "-qm", "search")
    const commit = run("rev-parse", "HEAD").out.trim(), have = commitsHere(safe, root)
    expect(have.length).toBe(1)
    expect(run("bundle", "create", "-q", bundle, "factory/search", `^${have[0]}`).ok).toBe(true)
    writeFileSync(join(root, "src/a.ts"), "not committed\n")
    expect(takeBundle(safe, root, bundle, { branch: "factory/search", commit })).toBe("factory/search")
    expect(git(safe, root, ["rev-parse", "factory/search"]).out.trim()).toBe(commit)
    expect([git(safe, root, ["symbolic-ref", "--short", "HEAD"]).out.trim(), readFileSync(join(root, "src/a.ts"), "utf8"), existsSync(join(root, "search.ts"))]).toEqual(["work", "not committed\n", false])
    expect(takeBundle(safe, root, bundle, { branch: "factory/search", commit })).toBe("factory/search")
    // The person went on with a branch of the same name.
    git(safe, root, ["commit", "-qam", "my own"]); git(safe, root, ["branch", "-f", "factory/search", "work"])
    expect((await trouble((async () => takeBundle(safe, root, bundle, { branch: "factory/search", commit }))())).message).toContain("has other work in it")
    expect(git(safe, root, ["rev-parse", "factory/search"]).out).toBe(git(safe, root, ["rev-parse", "work"]).out)
  })
  test("a piece that somebody takes is only given its name where its commit is here already, and what they send is what they did since", () => {
    const root = repository(), run = (...args: string[]): string => git(safe, root, args).out.trim(), commit = run("rev-parse", "main"), taken = { branch: "daychain-T1", commit }
    expect(branchHere(safe, root, { ...taken, commit: "0".repeat(40) })).toBeNull()
    expect(branchHere(safe, root, { ...taken, branch: "--force" })).toBeNull()
    for (let i = 0; i < 2; i++) expect(branchHere(safe, root, taken)).toBe("daychain-T1")
    expect([run("rev-parse", "daychain-T1"), run("symbolic-ref", "--short", "HEAD")]).toEqual([commit, "work"])
    run("switch", "-q", "daychain-T1"); writeFileSync(join(root, "mine.ts"), "mine\n"); run("add", "."); run("commit", "-qm", "mine")
    expect(() => branchHere(safe, root, taken)).toThrow("has other work in it")
    expect([buildsOn(safe, root, commit), buildsOn(safe, root, "0".repeat(40)), buildsOn(safe, root, "--all")]).toEqual([true, false, false])
    const { base, files } = makePatch(safe, root, { branch: "main", base: commit })
    expect([base, files.map(({ path }) => path)]).toEqual([commit, ["mine.ts"]])
  })
  test("names that would be something else are refused", () => {
    const root = repository(), commit = "a".repeat(40)
    for (const branch of ["--upload-pack=x", "a..b", "x:refs/heads/main", "a b", "-x"]) expect(() => takeBundle(safe, root, "/nowhere", { branch, commit })).toThrow("does not know as one")
    expect(() => takeBundle(safe, root, "/nowhere", { branch: "ok", commit: "HEAD" })).toThrow()
  })
})

describe("a copy, where no repository is", () => {
  const bundled = (files: Record<string, string>): { bundle: string; commit: string } => {
    const root = repository(), run = (...args: string[]): string => { const ran = git(safe, root, args); if (!ran.ok) throw new Error(ran.err); return ran.out.trim() }
    run("switch", "-qc", "agents"); for (const [path, text] of Object.entries(files)) writeFileSync(join(root, path), text)
    run("add", "."); run("commit", "-qm", "work", "--allow-empty"); run("bundle", "create", "-q", join(home, `c${count}.bundle`), "agents")
    return { bundle: join(home, `c${count}.bundle`), commit: run("rev-parse", "HEAD") }
  }
  test("a folder of its own that says how it is started, and nothing of it runs", () => {
    const mark = join(home, "started")
    for (const [files, starts] of [[{ "package.json": JSON.stringify({ scripts: { start: `touch "${mark}"`, prepare: `touch "${mark}"` } }) }, { command: "npm start" }], [{ "package.json": JSON.stringify({ scripts: { start: "x" }, dependencies: { a: "1" } }) }, { command: "npm install && npm start" }], [{ "package.json": "{ broken", "README.md": "# Shop" }, "readme"], [{}, null]] as const) {
      const { bundle, commit } = bundled(files), into = join(home, `copy ${count}`)
      expect(inRepository(safe, home)).toBe(false)
      expect(copyBundle(safe, home, bundle, { branch: "agents", commit }, into)).toEqual(starts)
      expect(readFileSync(join(into, "src/a.ts"), "utf8")).toBe("one\ntwo\n")
      // It stands on a branch of its own and points at no file that is gone after this.
      expect([git(safe, into, ["branch", "--show-current"]).out.trim(), git(safe, into, ["remote"]).out, inRepository(safe, into)]).toEqual(["main", "", true])
    }
    expect(existsSync(mark)).toBe(false)
  })
  test("something else than what the factory named is not kept", async () => {
    const { bundle } = bundled({}), into = join(home, `copy ${count}`)
    expect((await trouble((async () => copyBundle(safe, home, bundle, { branch: "agents", commit: "a".repeat(40) }, into))())).message).toContain("not the work that the factory named")
    expect(existsSync(into)).toBe(false)
    expect((await trouble((async () => copyBundle(safe, home, bundle, { branch: "--upload-pack=x", commit: "a".repeat(40) }, into))())).message).toContain("does not know")
  })
})

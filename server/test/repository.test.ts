// Reading the files of a project: what somebody gets, and that nothing gets out that is not in its branch.

import { afterAll, afterEach, expect, setDefaultTimeout, test } from "bun:test"
import { mkdirSync, symlinkSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { removeTempDirs } from "./helpers"
import { git, type Harness, harness, person, product, program, refused, running } from "./service.harness"

// Each reading starts git a few times, and here are hundreds of them.
setDefaultTimeout(60_000)
const all: Harness[] = []
const begin = (...o: Parameters<typeof harness>): Harness => { const it = harness(...o); all.push(it); return it }
afterEach(async () => { for (const it of all.splice(0)) await it.service.stop() })
afterAll(removeTempDirs)

/** Made up, and put together here so that no program that looks for keys takes this file for one. */
const TOKEN = `ghp_${"a1B2c3D4e5F6".repeat(3)}`, KEY = ["-----BEGIN RSA PRIVATE", "KEY-----"].join(" "), KEY_END = ["-----END RSA PRIVATE", "KEY-----"].join(" ")
async function placed(fill: (folder: string) => void): Promise<{ it: Harness; folder: string; project: string }> {
  const it = begin(), folder = product(join(it.root, "shop"), { commit: false })
  fill(folder)
  git(folder, "add", "--all", "--force")
  git(folder, "commit", "--quiet", "-m", "Begin")
  const { project } = await it.call("projects.create", { name: "Garden shop", from: "folder" })
  await it.call("projects.place", { project: project!, folder })
  return { it, folder, project: project! }
}
const write = (folder: string, path: string, text: string | Uint8Array): void => { mkdirSync(join(folder, path, ".."), { recursive: true }); writeFileSync(join(folder, path), text) }

test("a folder, a file and a search, at the newest commit and at an older one", async () => {
  const { it, folder, project } = await placed(folder => {
    write(folder, "src/search/box.ts", "export const box = 1\n\nexport function searchPlants() {}\n")
    write(folder, "src/Größe.txt", "Zwölf Töpfe\n")
    write(folder, "logo.png", Uint8Array.of(137, 80, 78, 71, 0, 1, 2))
    write(folder, "old.txt", Uint8Array.of(0x47, 0x72, 0xf6, 0xdf, 0x65, 10))
  })
  const first = git(folder, "rev-parse", "HEAD"), top = await it.call("projects.files", { project })
  expect(top.items.map(({ path, kind }) => `${kind} ${path}`)).toEqual(["folder src", "file README.md", "file logo.png", "file old.txt", "file package.json", "file server.js"])
  expect(top).toMatchObject({ commit: first, next: null })
  // Pages go on where they were, also when something was merged in between.
  const page = await it.call("projects.files", { project, limit: 2 })
  write(folder, "AAA.md", "new\n")
  write(folder, "src/search/box.ts", "export const box = 2\n")
  git(folder, "add", "--all")
  git(folder, "commit", "--quiet", "-m", "More")
  expect((await it.call("projects.files", { project, limit: 2, after: page.next! })).items.map(({ path }) => path)).toEqual(["logo.png", "old.txt"])
  expect((await it.call("projects.files", { project })).items.map(({ path }) => path)).toContain("AAA.md")

  expect((await it.call("projects.files", { project, path: "./src/search/" })).items).toEqual([{ path: "src/search/box.ts", kind: "file", bytes: 21, to: null, kept: null }])
  expect(await it.call("projects.read", { project, path: "src/search/box.ts" })).toMatchObject({ text: "export const box = 2", from: 1, next: null, lines: 1 })
  expect(await it.call("projects.read", { project, path: "src/search/box.ts", commit: first.slice(0, 8), lines: 2 })).toMatchObject({ commit: first, text: "export const box = 1\n", from: 1, next: 3, lines: 3 })
  expect(await it.call("projects.read", { project, path: "src/search/box.ts", commit: first, from: 3 })).toMatchObject({ text: "export function searchPlants() {}", from: 3, next: null })
  expect((await it.call("projects.read", { project, path: "src/Größe.txt" })).text).toBe("Zwölf Töpfe")
  // From before Unicode, and a picture.
  expect((await it.call("projects.read", { project, path: "old.txt" })).text).toBe("Größe")
  expect((await refused(it.call("projects.read", { project, path: "logo.png" }))).message).toBe('"logo.png" is no text. It has 7 bytes.')
  expect((await refused(it.call("projects.read", { project, path: "src/search/box.ts", from: 9 }))).message).toBe('"src/search/box.ts" has one line.')

  expect((await it.call("projects.search", { project, words: "SEARCHplants", commit: first })).items).toEqual([{ path: "src/search/box.ts", line: 3, text: "export function searchPlants() {}" }])
  expect((await it.call("projects.search", { project, words: "ZWÖLF" })).items).toEqual([{ path: "src/Größe.txt", line: 1, text: "Zwölf Töpfe" }])
  expect((await it.call("projects.search", { project, words: "plants", path: "server.js" })).items.map(({ path }) => path)).toEqual(["server.js"])
  // The name counts as well, and a folder in it only for words with a slash.
  expect((await it.call("projects.search", { project, words: "box" })).items.map(({ path, line }) => `${path}:${line}`)).toEqual(["src/search/box.ts:null", "src/search/box.ts:1"])
  expect((await it.call("projects.search", { project, words: "search/b" })).items.map(({ line }) => line)).toEqual([null])
  const one = await it.call("projects.search", { project, words: "plants", limit: 1 }), two = await it.call("projects.search", { project, words: "plants", limit: 1, after: one.next! })
  expect([one.items[0]!.path, two.items[0]!.path, two.next]).toEqual(["README.md", "server.js", null])
  expect(await it.call("projects.search", { project, words: "no such words" })).toMatchObject({ items: [], next: null, note: null })
  // A program that may look can look, and so can a member.
  expect((await it.call("projects.read", { project, path: "README.md" }, { by: program })).lines).toBe(3)
  expect((await it.call("projects.read", { project, path: "README.md" }, { by: person("member") })).lines).toBe(3)
})

test("the branch of the factory is what is read, whatever its name looks like, and nothing beside it", async () => {
  const it = begin(), project = await running(it), folder = join(it.home, "projects", project), branch = it.service.projects.part(project)!.profile.branch
  // Before the factory has a branch it is what is there.
  expect((await it.call("projects.files", { project })).commit).toBe(git(folder, "rev-parse", "HEAD"))
  git(folder, "checkout", "--quiet", "-b", branch)
  write(folder, "made.txt", "by the factory\n")
  git(folder, "add", "--all"); git(folder, "commit", "--quiet", "-m", "Made")
  const made = git(folder, "rev-parse", "HEAD")
  git(folder, "checkout", "--quiet", "main")
  write(folder, "private.txt", "not for others\n")
  git(folder, "add", "--all"); git(folder, "commit", "--quiet", "-m", "Mine")
  const mine = git(folder, "rev-parse", "HEAD")
  write(folder, "stashed.txt", "later\n")
  git(folder, "stash", "--quiet", "--include-untracked")
  const stash = git(folder, "rev-parse", "stash"), tree = git(folder, "rev-parse", `${mine}^{tree}`)
  // Branches and tags with names that git could take for something else.
  for (const name of [`${branch}/../../main`, "HEAD"]) try { git(folder, "branch", name, mine) } catch { /* git itself refuses some of them */ }
  git(folder, "update-ref", "refs/heads/made.txt", mine)
  git(folder, "update-ref", `refs/heads/${made.slice(0, 9)}`, mine)
  git(folder, "tag", `${branch}`, mine)
  // The same when everything is packed, objects and names.
  for (const packed of [false, true]) {
    if (packed) git(folder, "gc", "--quiet", "--prune=now")
    const now = await it.call("projects.files", { project })
    expect(now.commit).toBe(made)
    expect(now.items.map(({ path }) => path)).toContain("made.txt")
    expect(now.items.map(({ path }) => path)).not.toContain("private.txt")
    expect((await it.call("projects.read", { project, path: "made.txt", commit: made.slice(0, 9) })).text).toBe("by the factory")
    for (const commit of [mine, stash, tree, "f".repeat(40)]) {
      const error = await refused(it.call("projects.read", { project, path: "private.txt", commit }))
      expect(error).toMatchObject({ code: "not-found", message: `There is no commit ${commit} in the branch ${branch} of this project.` })
    }
    for (const commit of ["main", "HEAD", "stash@{0}", `${made}^`, `${made}:made.txt`, "--all", "refs/heads/main", "abc"]) expect((await refused(it.call("projects.files", { project, commit }))).code).toBe("wrong")
    expect((await refused(it.call("projects.files", { project, after: `p_0_${mine}` }))).code).toBe("not-found")
    expect((await refused(it.call("projects.files", { project, after: "p_2" }))).code).toBe("wrong")
  }
})

test("no path and no link leads out, and what is another repository is not entered", async () => {
  const { it, folder, project } = await placed(folder => {
    writeFileSync(join(folder, "..", "outside.txt"), "a neighbour\n")
    write(folder, "docs/search.md", "How to search\n")
    symlinkSync("../docs/search.md", join(folder, "docs/inside.md")); symlinkSync("docs", join(folder, "guide")); symlinkSync("missing", join(folder, "nowhere"))
    symlinkSync("../outside.txt", join(folder, "out.txt")); symlinkSync("/etc", join(folder, "etc")); symlinkSync("docs/../../outside.txt", join(folder, "around.txt")); symlinkSync(".git/config", join(folder, "config")); symlinkSync("..", join(folder, "up"))
    write(folder, "-r", "an option\n"); write(folder, ":(top)x", "a sign of git\n"); write(folder, "a:b", "colon\n"); write(folder, "*.md", "a star\n")
    product(join(folder, "vendor/lib"))
  })
  // Not in any commit, so nobody hears of it.
  write(folder, "draft.txt", "not yet\n")
  const items = new Map((await it.call("projects.files", { project })).items.map(item => [item.path, item]))
  expect(items.get("guide")).toEqual({ path: "guide", kind: "link", bytes: null, to: "docs", kept: null })
  for (const path of ["out.txt", "etc", "around.txt", "config", "up"]) expect(items.get(path)).toEqual({ path, kind: "link", bytes: null, to: null, kept: "It leads out of the project, and nothing outside of it is read." })
  expect(items.has("draft.txt")).toBe(false)
  const read = (path: string) => refused(it.call("projects.read", { project, path }))
  expect((await read("draft.txt")).code).toBe("not-found")
  expect((await read("guide")).message).toBe('"guide" is a link to "docs". Ask for that.')
  expect((await read("guide/search.md")).message).toBe('"guide" is a link to "docs". Ask for that.')
  expect((await read("nowhere")).message).toBe('"nowhere" is a link to "missing". Ask for that.')
  for (const path of ["out.txt", "etc", "etc/passwd", "around.txt", "config", "up", "up/outside.txt"]) expect((await read(path)).message).toBe(`"${path.split("/")[0]}" is a link. It leads out of the project, and nothing outside of it is read.`)
  expect((await read("vendor/lib")).message).toStartWith('"vendor/lib" is not read. It is another repository inside of this one.')
  expect((await read("vendor/lib/README.md")).message).toStartWith('"vendor/lib" is not read.')
  expect((await it.call("projects.files", { project, path: "vendor" })).items).toMatchObject([{ path: "vendor/lib", kind: "repository", bytes: null }])
  expect((await read("docs")).message).toBe('"docs" is a folder. projects.files lists what is in it.')
  // Anything that is no plain path, however it is written.
  for (const path of ["../outside.txt", "docs/../../outside.txt", "docs/../README.md", "/etc/passwd", "//etc/passwd", "docs//search.md", ".git/config", "docs/.GIT/x", ".git\u200c/config", "GIT~1/config", "docs/./search.md", "..", "docs/..", "a\u0000b", "docs/\nsearch.md", "docs/\ufffd"]) for (const name of ["projects.read", "projects.files", "projects.search"] as const) {
    expect([path, (await refused(it.call(name, { project, path, ...(name === "projects.search" && { words: "neighbour" }) } as never))).code]).toEqual([path, "wrong"])
  }
  // These are names here and nothing else, also where they are written as an address would write them.
  for (const path of ["%2e%2e/outside.txt", "..%2foutside.txt", "docs\\..\\..\\outside.txt", "HEAD:README.md", "main:README.md", "*", "docs/*", "~/x", "README.MD"]) expect([path, (await read(path)).code]).toEqual([path, "not-found"])
  for (const [path, text] of [["-r", "an option"], [":(top)x", "a sign of git"], ["a:b", "colon"], ["*.md", "a star"]] as const) expect((await it.call("projects.read", { project, path })).text).toBe(text)
  expect((await it.call("projects.search", { project, words: "to", path: "*.md" })).items).toEqual([])
  expect((await it.call("projects.search", { project, words: "neighbour" })).items).toEqual([])
  expect((await it.call("projects.search", { project, words: "How to" })).items.map(({ path }) => path)).toEqual(["docs/search.md"])
  expect((await refused(it.call("projects.search", { project, words: "a\nb" }))).code).toBe("wrong")
})

test("a file that looks like a secret is not given, and a search does not say that something is in it", async () => {
  const { it, project } = await placed(folder => {
    write(folder, ".env", "PASSWORD=petunia\n"); write(folder, "deploy/id_ed25519", "petunia\n"); write(folder, ".aws/credentials", "petunia\n"); write(folder, "Certs/Site.PEM", "petunia\n")
    write(folder, "settings.json", JSON.stringify({ token: TOKEN, flower: "petunia" })); write(folder, "notes", `${KEY}\npetunia\n${KEY_END}\n`)
    write(folder, "src/pay.ts", `// petunia\nconst key = "${TOKEN}"\nconst pem = \`${KEY}\npetunia\n${KEY_END}\`\nexport const after = "rose"\n`)
  })
  const kept = (await it.call("projects.files", { project })).items.filter(({ kept }) => kept !== null)
  expect(kept.map(({ path, kept }) => [path, kept])).toEqual([[".aws", "It usually holds sign-ins or keys."], [".env", "It usually holds sign-ins or keys."]])
  for (const path of [".env", "deploy/id_ed25519", ".aws/credentials", "Certs/Site.PEM"]) expect(await refused(it.call("projects.read", { project, path }))).toMatchObject({ code: "refused", message: expect.stringContaining("is not given. It usually holds sign-ins or keys."), next: "" })
  expect((await refused(it.call("projects.files", { project, path: ".aws" }))).code).toBe("refused")
  // What is not there has a next step, and what is never given has none.
  expect(await refused(it.call("projects.read", { project, path: "nothing.txt" }))).toMatchObject({ code: "not-found", at: "path", next: "projects.files shows what is in the project." })
  for (const path of ["settings.json", "notes"]) expect((await refused(it.call("projects.read", { project, path }))).message).toBe(`"${path}" holds what looks like a key or a token, so it is not given.`)
  const pay = await it.call("projects.read", { project, path: "src/pay.ts" })
  // What looks like a key is gone, and the last line is still line 6.
  expect(pay.text.split("\n")).toEqual(["// petunia", 'const key = "[secret removed: github-token]"', "const pem = `[secret removed: private-key]", "", "`", 'export const after = "rose"'])
  expect((await it.call("projects.search", { project, words: "petunia" })).items).toEqual([{ path: "src/pay.ts", line: 1, text: "// petunia" }])
  for (const words of [TOKEN.slice(0, 8), "PASSWORD=p", "credentials", "id_ed"]) expect(await it.call("projects.search", { project, words })).toMatchObject({ items: [], next: null, note: null })
})

test("the value behind the name of a secret is taken out, and files that mostly hold sign-ins are not given", async () => {
  // Each of these came out before: keys of forms that only the other list knew, and passwords that have no form at all.
  const signed = ["eyJhbGciOiJIUzI1NiJ9", "eyJzdWIiOiIxMjM0NTY3ODkwIn0", "dozjgNryP4J3jVmNHl0w5N"].join("."), secrets = ["marigold-1", "marigold-2", "marigold-3", "marigold-4", "marigold-5"]
  const { it, project } = await placed(folder => {
    write(folder, "docker-compose.yml", `services:\n  db:\n    environment:\n      POSTGRES_PASSWORD: ${secrets[0]}\n      POSTGRES_USER: shop\n      - JWT_SECRET=${secrets[1]}\n      - name: API_KEY\n        value: ${secrets[2]}\n`)
    write(folder, "app/settings.py", `DB_PASSWORD = "${secrets[3]}"\nSECRET_KEY = os.environ.get("SECRET_KEY", "${secrets[4]}")\nFLOWER = "rose"\n`)
    write(folder, "src/pay.ts", `const a = "${signed}"\nconst b = "pypi-${"a1B2c3D4".repeat(5)}"\nconst c = "${["sk", "test", "a1B2c3D4".repeat(4)].join("_")}"\n`)
    for (const path of ["infra/prod.tfvars", "infra/terraform.tfstate", "infra/terraform.tfstate.backup", "env.production", "deploy/credentials"]) write(folder, path, "marigold\n")
    // Code with such a name is code.
    write(folder, "src/env.ts", 'export const flower = "rose"\n'); write(folder, "src/credentials/index.ts", 'export const flower = "rose"\n')
  })
  const text = async (path: string): Promise<string> => (await it.call("projects.read", { project, path })).text
  expect((await text("docker-compose.yml")).split("\n")).toEqual(["services:", "  db:", "    environment:", "      POSTGRES_PASSWORD: [secret removed: by-its-name]", "      POSTGRES_USER: shop", "      - JWT_SECRET=[secret removed: by-its-name]", "      - name: API_KEY", "        value: [secret removed: by-its-name]"])
  expect((await text("app/settings.py")).split("\n")).toEqual(['DB_PASSWORD = "[secret removed: by-its-name]"', 'SECRET_KEY = os.environ.get("SECRET_KEY", "[secret removed: by-its-name]")', 'FLOWER = "rose"'])
  expect((await text("src/pay.ts")).split("\n")).toEqual(['const a = "[secret removed: signed-token]"', 'const b = "[secret removed: pypi-token]"', 'const c = "[secret removed: stripe-test-key]"'])
  expect((await it.call("projects.search", { project, words: "marigold" })).items).toEqual([])
  for (const path of ["infra/prod.tfvars", "infra/terraform.tfstate", "infra/terraform.tfstate.backup", "env.production", "deploy/credentials"]) expect((await refused(it.call("projects.read", { project, path }))).message).toContain("It usually holds sign-ins or keys.")
  expect((await it.call("projects.search", { project, words: "rose" })).items.map(({ path }) => path).sort()).toEqual(["app/settings.py", "src/credentials/index.ts", "src/env.ts"])
})

test("large files, long lines and many places have an end", async () => {
  const { it, project } = await placed(folder => {
    write(folder, "big.csv", "plant,1\n".repeat(300_000)); write(folder, "one-line.js", `var a="${"x".repeat(6_000)}rose${"y".repeat(3_000)}"\nlast\n`)
    write(folder, "long.txt", `${"z".repeat(150)}\n`.repeat(2_500)); write(folder, "empty.txt", "")
  })
  expect(await refused(it.call("projects.read", { project, path: "big.csv" }))).toMatchObject({ code: "too-large", message: '"big.csv" has 2.3 MB, and files up to 2 MB are read here. projects.result gives the whole repository.' })
  const line = await it.call("projects.read", { project, path: "one-line.js" })
  expect(line.text.length).toBeLessThan(5_200)
  expect(line.text).toEndWith("more letters in this line)\nlast")
  const part = await it.call("projects.read", { project, path: "long.txt" })
  expect(part.text.length).toBeLessThan(200_000)
  expect(part).toMatchObject({ from: 1, lines: 2_500, next: part.text.split("\n").length + 1 })
  expect((await it.call("projects.read", { project, path: "long.txt", from: part.next! })).next).toBe(2_001 + part.next! - 1 > 2_500 ? null : 2_000 + part.next!)
  expect(await it.call("projects.read", { project, path: "empty.txt" })).toMatchObject({ text: "", lines: 0, next: null })
  const [rose] = (await it.call("projects.search", { project, words: "rose" })).items
  expect(rose!.text.length).toBeLessThanOrEqual(302)
  expect(rose!.text).toContain("xrosey")
  // The end of what is given is said, and no part goes on behind it.
  let after: string | undefined, found = 0, last
  for (let i = 0; i < 6; i++) { last = await it.call("projects.search", { project, words: "zzz", limit: 200, ...(after && { after }) }); found += last.items.length; if (!last.next) break; after = last.next }
  expect([found, last!.next, last!.note]).toEqual([1_000, null, "Only the first 1,000 places are given. Take more words, or one folder."])
  // Many at once wait for their turn, and nothing is left behind.
  expect((await Promise.all(Array.from({ length: 12 }, () => it.call("projects.read", { project, path: "README.md" })))).every(({ lines }) => lines === 3)).toBe(true)
  expect([...new Bun.Glob("**/*").scanSync({ cwd: join(it.home, "run/read"), onlyFiles: false, dot: true })]).toEqual([])
})

test("a project without files says why", async () => {
  const it = begin(), { project } = await it.call("projects.create", { name: "Garden shop", from: "folder" }), files = (id: string) => refused(it.call("projects.files", { project: id }))
  expect((await files(project!)).message).toBe("Nobody has said yet in which folder this project is.")
  const folder = product(join(it.root, "empty"), { commit: false })
  await it.call("projects.place", { project: project!, folder })
  expect((await files(project!)).message).toBe("Nothing is in this project yet: its repository has no commit.")
  expect((await files("demo")).code).toBe("not-now")
  expect((await files("other")).code).toBe("not-found")
})

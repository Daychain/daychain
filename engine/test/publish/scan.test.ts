import { afterEach, describe, expect, test } from "bun:test"
import { chmodSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { locate } from "../../src/git/command"
import { createScanner } from "../../src/publish/scan"
import { redact } from "../../src/secrets"
import { bench, type Bench } from "../git/helpers"

// Put together here, so that this file itself passes a secret scan.
const KEY = ["ghp", "x7Qm2LpR9vTz4KsW8nYb3HcJ6dFg1AeU5oXi"].join("_")
const AWS = `AKIA${"Q3EGRJTHLK2MNPVX"}`
const SENDGRID = `SG.${"ngeVfQFYQlKU0ufo8x5d1A.TwL2iGABf9DHoTf09kqeF8tAmbihYzrnopKc1s5crQa"}`
const PEM = `-----BEGIN RSA ${"PRIVATE"} KEY-----\nMIIEpAIBAAKCAQEA\n`

const open: Bench[] = []
const make = () => (open.push(bench()), open.at(-1)!)
afterEach(() => open.splice(0).forEach((b) => b.close()))
const installed = Bun.which("gitleaks")
const scanner = async (b: Bench, gitleaks: string | null) => createScanner({ host: await locate(b.repo, b.work), gitleaks })

describe.each([["built-in check alone", null], ...(installed ? [["with gitleaks", installed] as [string, string]] : [])] as [string, string | null][])("%s", (_, gitleaks) => {
  test("finds a secret that a later commit removed again, and never shows it", async () => {
    const b = make()
    const base = b.git("rev-parse", "HEAD")
    const bad = b.commit("add config", { "src/config.ts": `line 1\nconst token = "${KEY}"\n` })
    b.commit("remove it", { "src/config.ts": "line 1\n" })
    const head = b.commit("more", { "b.txt": "b\n" })
    const s = await scanner(b, gitleaks)
    const result = await s.commits(head, [base])
    expect(result.ok).toBe(false)
    expect(result.tools).toHaveLength(gitleaks ? 2 : 1)
    expect(result.findings).toContainEqual({ rule: "github-token", commit: bad, file: "src/config.ts", line: 2 })
    expect(JSON.stringify(result)).not.toContain(KEY)
    // What the forge already has is not looked at again.
    expect(await s.commits(head, [b.git("rev-parse", "HEAD~1")])).toMatchObject({ ok: true, findings: [] })
    expect(await s.commits(head, [head])).toMatchObject({ ok: true })
  })

  test("the project cannot switch the scan off", async () => {
    const b = make()
    const base = b.git("rev-parse", "HEAD")
    const head = b.commit("x", {
      ".gitleaks.toml": '[allowlist]\npaths = [".*"]\n', ".gitleaksignore": "*\n", ".gitattributes": "* -diff\n", "a.ts": `const t = "${KEY}" // gitleaks:allow\n`, "only-gitleaks.ts": `const k = "${SENDGRID}" // gitleaks:allow\n`,
    })
    b.git("config", "diff.external", "/usr/bin/false")
    const files = (await (await scanner(b, gitleaks)).commits(head, [base])).findings.map((f) => f.file)
    expect(files).toContain("a.ts")
    // The built-in check does not know this kind of key.
    expect(files.includes("only-gitleaks.ts")).toBe(gitleaks !== null)
  })

  test("looks at messages, file names, binary files, the first commit and posted text", async () => {
    const b = make()
    const base = b.git("rev-parse", "HEAD")
    const s = await scanner(b, gitleaks)
    const message = await s.commits(b.commit(`note ${AWS}`), [base])
    expect(message.findings[0]).toMatchObject({ rule: "aws-access-key", file: "commit message" })
    const name = await s.commits(b.commit("name", { [`${AWS}.txt`]: "x" }), [b.git("rev-parse", "HEAD~1")])
    expect(name.ok).toBe(false)
    expect(JSON.stringify(name)).not.toContain(AWS)
    const before = b.git("rev-parse", "HEAD")
    expect((await s.commits(b.commit("bin", { "x.bin": Buffer.concat([Buffer.from([0, 1, 2]), Buffer.from(PEM)]) }), [before])).findings[0]).toMatchObject({ rule: "private-key", file: "x.bin" })
    // Nothing known on the other side: the whole history counts.
    expect((await s.commits(b.git("rev-parse", "HEAD"), [])).findings.length).toBeGreaterThanOrEqual(3)
    const text = await s.text(`hello\n${KEY}\n`)
    expect(text).toMatchObject({ ok: false })
    expect(JSON.stringify(text)).not.toContain(KEY)
    expect(await s.text("Nothing special. token = \"your-token-goes-here-please\"\n")).toMatchObject({ ok: true })
  })

  test("a secret that only a merge brings in is found", async () => {
    const b = make()
    b.git("checkout", "-q", "-b", "side")
    b.commit("side", { "side.txt": "s\n" })
    b.git("checkout", "-q", "main")
    b.commit("main", { "main.txt": "m\n" })
    b.git("merge", "-q", "--no-commit", "--no-ff", "side")
    const head = b.commit("merge", { "evil.txt": `${KEY}\n`, "only-gitleaks.ts": `const k = "${SENDGRID}"\n` })
    const { findings } = await (await scanner(b, gitleaks)).commits(head, [b.git("rev-parse", "HEAD^1"), b.git("rev-parse", "HEAD^2")])
    expect(findings).toContainEqual({ rule: "github-token", commit: head, file: "evil.txt", line: 1 })
    expect(findings.some((f) => f.file === "only-gitleaks.ts")).toBe(gitleaks !== null)
  })
})

test("a scanner that is installed but fails is not a clean answer", async () => {
  const b = make()
  const broken = join(b.dir, "gitleaks")
  writeFileSync(broken, "#!/bin/sh\necho 'cannot start' >&2\nexit 1\n")
  chmodSync(broken, 0o755)
  const s = await scanner(b, broken)
  await expect(s.commits(b.git("rev-parse", "HEAD"), [])).rejects.toThrow("cannot start")
  await expect(s.text("x")).rejects.toThrow("cannot start")
  // Exit code 0 without a report is no answer either.
  writeFileSync(broken, "#!/bin/sh\nexit 0\n")
  await expect(s.text("x")).rejects.toThrow()
})

test("redact removes the secret and keeps the rest", () => {
  expect(redact(`a ${KEY} b ${AWS} c`)).toBe("a [secret removed: github-token] b [secret removed: aws-access-key] c")
  expect(redact("https://bot:hunter2Xq9!z@example.test/x")).not.toContain("hunter2")
  for (const fine of ["password = \"${DB_PASSWORD}\"", "const token = getToken()", "a sha 3b18e512dba79e4c8300dd08aeb37f8e728b8dad", "https://user@example.test/", "sk-learn"]) expect(redact(fine)).toBe(fine)
})

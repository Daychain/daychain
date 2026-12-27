// Nothing leaves this machine with a secret in it. Every outgoing commit is
// read on its own: a key added in one commit and removed in the next is still
// published. The secret itself never appears in a result, a log or an error.

import { join } from "node:path"
import { readFileSync } from "node:fs"
import { run, withScratch, type HostGit, type Scratch } from "../git/command"
import { redact, secretsIn } from "../secrets"

export type SecretFinding = { rule: string; commit: string; file: string; line: number }
export type ScanResult = { ok: boolean; findings: SecretFinding[]; tools: string[] }

export type Scanner = {
  /** Reads every commit reachable from `head` but not from `known`. Throws when it cannot read all of it. */
  commits(head: string, known: string[]): Promise<ScanResult>
  /** Reads text that will be posted, for example a pull request body. */
  text(text: string): Promise<ScanResult>
}

/** Every file name a commit touches (as line 0) and every line it adds. Binary content is read as text too. */
async function addedLines(git: Scratch, commit: string, parent: string | undefined, each: (file: string, line: number, text: string) => void) {
  const compare = parent ? [parent, commit] : ["--root", "--no-commit-id", commit]
  const names = (await git.git(["diff-tree", "-r", "-z", "--name-only", "--no-renames", ...compare])).toString("utf8").split("\0").filter(Boolean)
  for (const name of names) each(name, 0, name)
  const diff = (await git.git(["diff-tree", "-p", "-r", "--text", "-U0", "--no-renames", "--no-ext-diff", "--no-textconv", "--no-color", ...compare])).toString("latin1")
  let file = -1
  let line = 0
  let left = 0
  for (const text of diff.split("\n")) {
    const hunk = left <= 0 ? /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/.exec(text) : null
    if (hunk) {
      line = Number(hunk[1])
      left = Number(hunk[2] ?? 1)
    } else if (left > 0 && text[0] === "+") {
      each(names[file] ?? "", line++, text.slice(1))
      left--
    } else if (left <= 0 && text.startsWith("diff --git ")) file++
  }
}

async function builtIn(git: Scratch, commits: string[]): Promise<SecretFinding[]> {
  const findings: SecretFinding[] = []
  for (const commit of commits) {
    const note = (file: string, line: number, text: string) => {
      for (const { rule } of secretsIn(text)) findings.push({ rule, commit, file: redact(file), line })
    }
    const raw = (await git.git(["cat-file", "commit", commit])).toString("utf8")
    raw.split("\n").forEach((text, i) => note("commit message", i + 1, text))
    const parent = /^parent ([0-9a-f]+)$/m.exec(raw.split("\n\n")[0]!)?.[1]
    await addedLines(git, commit, parent, note)
  }
  return findings
}

/** The parts of a gitleaks report that are safe to keep. */
function fromReport(file: string): SecretFinding[] {
  const report = JSON.parse(readFileSync(file, "utf8")) as { RuleID?: string; Commit?: string; File?: string; StartLine?: number }[]
  return report.map((found) => ({ rule: String(found.RuleID), commit: String(found.Commit ?? ""), file: redact(String(found.File || "text")), line: Number(found.StartLine) || 0 }))
}

/**
 * `gitleaks` is the program to use beside the built-in check, or null when it
 * is not installed. When it is there and fails, the scan fails: no answer is
 * not a clean answer.
 */
export function createScanner(o: { host: HostGit; gitleaks: string | null }): Scanner {
  const FOUND = 77
  const gitleaks = async (git: Scratch, mode: string[], input?: string): Promise<SecretFinding[]> => {
    const report = join(git.dir, "report.json")
    // Runs in an empty folder and reads the private git directory, so a config or ignore file in the project is never picked up.
    const flags = ["--no-banner", "--no-color", "--redact=100", "--ignore-gitleaks-allow", "--exit-code", String(FOUND), "--report-format", "json", "--report-path", report]
    await run([o.gitleaks!, ...mode, ...flags], join(git.dir, "empty"), git.env, { ok: [0, FOUND], ...(input === undefined ? {} : { input }) })
    return fromReport(report)
  }
  const result = (findings: SecretFinding[]): ScanResult => ({
    ok: !findings.length,
    findings: [...new Map(findings.map((f) => [`${f.rule}:${f.commit}:${f.file}:${f.line}`, f])).values()].slice(0, 100),
    tools: ["built-in", ...(o.gitleaks ? ["gitleaks"] : [])],
  })
  return {
    commits: (head, known) =>
      withScratch(o.host, false, async (git) => {
        const range = [head, ...(known.length ? ["--not", ...known] : [])]
        const commits = (await git.git(["rev-list", ...range])).toString("utf8").split("\n").filter(Boolean)
        if (!commits.length) return result([])
        const findings = await builtIn(git, commits)
        if (o.gitleaks) findings.push(...(await gitleaks(git, ["git", "--log-opts", `--diff-merges=first-parent ${range.join(" ")}`, git.dir])))
        return result(findings)
      }),
    text: (text) =>
      withScratch(o.host, false, async (git) => {
        const findings = text.split("\n").flatMap((line, i) => secretsIn(line).map(({ rule }) => ({ rule, commit: "", file: "text", line: i + 1 })))
        if (o.gitleaks) findings.push(...(await gitleaks(git, ["stdin"], text)))
        return result(findings)
      }),
  }
}

// Tests that were there before a change and that it takes away, skips or lets
// check less. It reads the change line by line and knows how tests are written
// in the usual languages. What it cannot see is a check that stayed and now
// asks for something else: a reviewer reads that in the change.

import type { Patch } from "../contract"
import { readPatch } from "./patch"

const FILES = /(?:^|\/)(?:test_[^/]+|[^/]+[._](?:test|tests|spec|specs)(?:\.(?!md$|txt$|json$|ya?ml$)[^/]+)?|[^/]+-tests?\.[a-z]+|[^/]*[a-z0-9](?:Tests?|Spec|IT)\.[a-z]+)$|(?:^|\/)(?:tests?|__tests__|specs?|e2e)\/(?!.*(?:fixtures?|helpers?|support|data)(?:\/|\.)).*\.(?:[cm]?[jt]sx?|py|rb|go|rs|java|kt|swift|cs|php|exs?|dart|sh|lua|zig|nim|jl|r|hs|c|cc|cpp)$/i
/** Each has the test's name as its last group. */
const NAMED = [
  /\b(?:test|it|describe|context|suite|scenario)(?:\.\w+(?:\([^)]*\))?)*\s*\(\s*(["'`])((?:\\.|(?!\1).)+)\1/, /^\s*(?:test|it|describe|context|scenario|specify)\s+(["'])((?:\\.|(?!\1).)+)\1/,
  /^\s*(?:async\s+)?def\s+(test\w*)/, /^func\s+((?:Test|Fuzz)\w*)\s*\(/, /\bfunc(?:tion)?\s+(test\w*)\s*\(/, /@Test\(\s*"([^"]+)"/,
]
/** A line of its own that makes the function after it a test. */
const MARK = /^\s*(?:#\[(?:\w+::)?test\b.*\]|@(?:Test|ParameterizedTest)\b.*|\[(?:Fact|Theory|Test|TestMethod|TestCase)\b.*\])\s*$/, FUNCTION = /\b(?:fn|fun|func|void|Task)\s+`?([\w ]+?)`?\s*(?:<[^>]*>)?\(/
const SKIP = /\b(?:test|it|describe|suite|context)(?:\.\w+)*\.(?:skip|todo|fixme|only|skipIf|runIf)\b|\bx(?:it|describe|test)\s*\(|@(?:pytest\.mark\.|unittest\.)?(?:skip\w*|xfail|Disabled|Ignore)\b|\bpytest\.(?:skip|xfail)\(|\bt\.Skip(?:Now|f)?\(|#\[ignore|\bXCTSkip|\b(?:skip|todo):\s*(?:true|["'`])/
const CHECK = /\b(?:assert\w*|expect\w*|XCTAssert\w*|refute\w*|require\.\w+)\s*[.(!]|\.should\b/

const nameIn = (lines: string[], at: number): string | null => {
  for (const pattern of NAMED) { const found = pattern.exec(lines[at]!); if (found) return found.at(-1)! }
  return MARK.test(lines[at]!) ? FUNCTION.exec(lines.slice(at + 1).find(line => line.trim() && !MARK.test(line)) ?? "")?.[1]?.trim() ?? null : null
}
const namesIn = (lines: string[]): string[] => [...new Set(lines.flatMap((_, at) => nameIn(lines, at) ?? []))]
const count = (lines: string[], what: RegExp): number => lines.filter(line => what.test(line)).length
const some = (names: string[]): string => `${names.slice(0, 5).map(name => `"${name.length > 80 ? `${name.slice(0, 79)}…` : name}"`).join(", ")}${names.length > 5 ? ` and ${names.length - 5} more` : ""}`

export type Lost = { path: string; /** The file and what happened to it, in plain words. */ says: string }

/** Every file of tests that has less in it than before. A test that only moved to another place is not lost. What cannot be read of a change is left out. */
export function lostTests(patches: (Patch | null | undefined)[]): Lost[] {
  const files = patches.flatMap(patch => { try { return patch ? readPatch(patch.text) : [] } catch { return [] } }).filter(file => !file.binary).map(({ path, kind, text }) => {
    const body = text.includes("\n@@ ") ? text.slice(text.indexOf("\n@@ ") + 1).split("\n") : [], side = (sign: string): string[] => body.filter(line => line[0] === sign).map(line => line.slice(1))
    const before = side("-"), after = side("+")
    return { path, kind: kind === "deleted" ? "deleted" : /^@@ -1(?:,\d+)? \+0,0 @@/m.test(text) ? "empty now" : kind, before, after, was: namesIn(before), now: namesIn(after) }
  })
  const made = new Set(files.flatMap(file => file.now))
  return files.filter(file => file.kind !== "added" && (FILES.test(file.path) || file.was.length)).flatMap(({ path, kind, before, after, was }) => {
    const gone = was.filter(name => !made.has(name)), moved = was.length > 0 && !gone.length
    if (kind === "deleted" || kind === "empty now") return moved ? [] : [{ path, says: `${path} is ${kind}${gone.length ? `, ${kind === "deleted" ? "with" : "without"} ${some(gone)}` : ""}` }]
    const skips = count(after, SKIP) - count(before, SKIP), skipped = namesIn(after.filter(line => SKIP.test(line))), fewer = count(before, CHECK) - count(after, CHECK)
    const what = [
      ...(gone.length ? [`no longer has ${some(gone)}`] : []), ...(skips > 0 ? [`skips ${skipped.length ? some(skipped) : "something that it ran before"}`] : []),
      // Checks that went with a whole test are told by its name, and those that moved are still made.
      ...(fewer > 0 && !was.length ? [`has ${fewer === 1 ? "1 check" : `${fewer} checks`} fewer`] : []),
    ]
    return what.length ? [{ path, says: `${path} ${what.join(" and ")}` }] : []
  })
}

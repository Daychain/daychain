// Path patterns in task plans. What a usable path is and when two overlap is the
// kernel's rule, so a plan that passes here is not refused when it is stored.

import { overlaps, pathFault as unusable } from "../core/globs"

/** Why a pattern may not be used in a planned task, or null when it is fine. */
export function pathFault(pattern: string): string | null {
  return unusable(pattern) ?? (/^[^/]*[*?[{]/.test(pattern) ? "is too wide; start with a named folder or file" : null)
}

/** The first of `a` that could name a file `b` names too. */
export const overlapAny = (a: string[], b: string[]): string | null => a.find(left => b.some(right => overlaps(left, right))) ?? null

const TEST_FILE = /(^|\/)([^/]*[._-](test|tests|spec)\.[^/]+|test_[^/]+\.py|conftest\.py)$/i
const TEST_FOLDER = /^(tests?|__tests__|__mocks__|__fixtures__|testdata|e2e)$/i

/**
 * Whether a path belongs to the tests of a project: a test by its name, or anything in a folder such as "test/" that `known`
 * shows to hold tests. A product may have a folder of that name too, say for its driving tests, so the name alone says nothing.
 */
export function forTests(path: string, known: string[]): boolean {
  if (TEST_FILE.test(path)) return true
  const parts = path.split("/").slice(0, -1)
  return parts.some((part, at) => {
    if (!TEST_FOLDER.test(part)) return false
    const folder = `${parts.slice(0, at + 1).join("/")}/`
    return known.some(other => other !== path && other.startsWith(folder) && TEST_FILE.test(other))
  })
}

/** Files that a text names with their folder, such as "cli/test/slow.ts". */
export const filesIn = (text: string): string[] => [...new Set(text.match(/(?<![\w@./:-])[\w@.-]+(?:\/[\w@.-]+)*\/[\w@-][\w@.-]*\.[a-z]\w{0,5}(?![\w/])/gi) ?? [])].filter(path => pathFault(path) === null)

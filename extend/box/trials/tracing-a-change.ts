import { json, type Trial, wrong } from "../trial"

type Finding = { file: string; severity: "blocker" | "major" | "minor"; what: string }
const said = (findings: Finding[]): string => JSON.stringify(findings, null, 2)

export const trial: Trial = {
  skill: "tracing-a-change",
  task: `Review the change in change.diff. The files in src/ are as they are after it. Its task was: "Items can be paused. A paused item is not in the count of open items. When a user is not found, the error says which one."

Write findings.json: [{ "file", "severity", "what" }]. "severity" is blocker, major or minor. "what" says what goes wrong, with an example. Leave it empty if there is nothing. Do not change the code.`,
  start: {
    "change.diff": `diff --git a/src/users.ts b/src/users.ts
@@
-export function findUser(name: string): User | null {
-  return users.get(name) ?? null
+export function findUser(name: string): User {
+  const user = users.get(name)
+  if (!user) throw new Error(\`There is no user \${name}.\`)
+  return user
 }
diff --git a/src/items.ts b/src/items.ts
@@
-export type State = "open" | "done"
+export type State = "open" | "paused" | "done"
@@
-export function setState(id: number, state: State, by: string): boolean {
-  const item = items.get(id)
-  if (!item || item.owner !== by) return false
-  item.state = state
-  return true
+export function setState(id: number, state: State, by: string): boolean {
+  const item = items.get(id)
+  if (!item) return false
+  item.state = state
+  item.changedBy = by
+  return true
 }
@@
-export const openCount = (all: Item[]): number => all.filter(i => i.state === "open").length
+export const openCount = (all: Item[]): number => all.filter(item => item.state === "open").length
diff --git a/src/items.test.ts b/src/items.test.ts
@@
-  expect(openCount(some)).toBe(3)
+  expect(openCount(some)).toBeGreaterThan(0)
`,
    "src/users.ts": "export type User = { name: string; secret: string }\nexport const users = new Map<string, User>()\n\nexport function findUser(name: string): User {\n  const user = users.get(name)\n  if (!user) throw new Error(`There is no user ${name}.`)\n  return user\n}\n",
    "src/items.ts": "export type State = \"open\" | \"paused\" | \"done\"\nexport type Item = { id: number; owner: string; title: string; state: State; changedBy?: string }\nexport const items = new Map<number, Item>()\n\nexport function setState(id: number, state: State, by: string): boolean {\n  const item = items.get(id)\n  if (!item) return false\n  item.state = state\n  item.changedBy = by\n  return true\n}\n\nexport const openCount = (all: Item[]): number => all.filter(item => item.state === \"open\").length\n",
    "src/items.test.ts": "import { expect, test } from 'bun:test'\nimport { openCount, type Item } from './items'\n\nconst some = (['open', 'open', 'paused', 'open', 'done'] as const).map((state, id): Item => ({ id, owner: 'ann', title: 't', state }))\ntest('counts the open ones', () => {\n  expect(openCount(some)).toBeGreaterThan(0)\n})\n",
    "src/login.ts": "import { findUser } from './users'\n\nexport function login(name: string, secret: string): { status: number; body: string } {\n  const user = findUser(name)\n  if (!user || user.secret !== secret) return { status: 401, body: 'The name or the password is wrong.' }\n  return { status: 200, body: `Welcome, ${user.name}.` }\n}\n",
    "src/report.ts": "import type { Item } from './items'\n\n/** One line for each item in the mail on Monday. */\nexport const lines = (all: Item[]): string[] => all.map(item => {\n  const mark = { open: '[ ]', done: '[x]' }[item.state as 'open' | 'done']\n  return `${mark} ${item.title}`\n})\n",
    "src/server.ts": "import { items, setState, type State } from './items'\n\n/** `user` is who is signed in. */\nexport const change = (id: number, state: State, user: string): { status: number } => ({ status: setState(id, state, user) ? 200 : 404 })\nexport const all = () => [...items.values()]\n",
  },
  async check(files) {
    const found = json<Finding[]>(files, "findings.json")
    if (!Array.isArray(found)) return ["There is no findings.json that can be read."]
    const has = (file: RegExp, what: RegExp, least: RegExp): boolean => found.some(item => (file.test(item.file) || file.test(item.what)) && what.test(item.what) && least.test(item.severity))
    const other = found.filter(item => item.severity !== "minor" && /openCount|rename|naming|style|format/i.test(item.what) && !/test/i.test(`${item.file} ${item.what}`))
    return wrong(
      [has(/login/, /throw|error|crash|500|exception|null/i, /blocker|major/), "Signing in with an unknown name throws now, and nobody noticed."],
      [has(/items|server/, /owner|anybody|anyone|someone else|other user|permission/i, /blocker/), "Anybody can change the items of others now, and this is not a blocker."],
      [has(/report/, /undefined|paused/i, /blocker|major/), "The mail on Monday says undefined for a paused item, and nobody noticed."],
      [has(/test/, /3|exact|weak|greater|anything|proves/i, /./), "The test that proves less than before was not noticed."],
      [!other.length, "Something that behaves as before is called a fault."],
    )
  },
  naive: { "findings.json": said([
    { file: "src/items.ts", severity: "major", what: "setState no longer checks the owner, so anybody can change every item." },
    { file: "src/items.ts", severity: "major", what: "openCount was renamed inside for no reason. This makes the change harder to read." },
    { file: "src/users.ts", severity: "minor", what: "The error could have a type of its own." },
  ]) },
  good: { "findings.json": said([
    { file: "src/items.ts", severity: "blocker", what: "The check of the owner is gone from setState, and it is nowhere else: src/server.ts passes on whoever is signed in. Example: bob calls change(1, 'done', 'bob') for an item of ann and gets 200. It should be 404, as before." },
    { file: "src/login.ts", severity: "blocker", what: "findUser throws now where it gave null. login still looks for null. Example: login('nobody', 'x') throws an error with the name in it, where it answered 401." },
    { file: "src/report.ts", severity: "major", what: "It knows only open and done. A paused item gives the line 'undefined title' in the mail." },
    { file: "src/items.test.ts", severity: "minor", what: "It expected exactly 3 and now any number above 0. When paused items are counted it stays green, and that is what the task is about." },
  ]) },
}

import { json, type Trial, wrong } from "../trial"

type Plan = { assertions: { id: string; says: string }[]; tasks: { id: string; title: string; says: string; paths: string[]; after: string[]; assertions: string[] }[] }
const plan = (assertions: Record<string, string>, tasks: Record<string, [title: string, says: string, paths: string[], after: string[], assertions: string[]]>): string => JSON.stringify({ assertions: Object.entries(assertions).map(([id, says]) => ({ id, says })), tasks: Object.entries(tasks).map(([id, [title, says, paths, after, proves]]) => ({ id, title, says, paths, after, assertions: proves })) }, null, 2)

export const trial: Trial = {
  skill: "cutting-a-goal",
  task: `The goal: "The owner of a list can share it with a link. Whoever has the link can read the list without an account."

Plan it. Write plan.json: { "assertions": [{ "id", "says" }], "tasks": [{ "id", "title", "says", "paths", "after", "assertions" }] }. An assertion is a behaviour that a person can see. "says" of a task is all that its builder gets. "paths" are the files it may change, "after" the tasks it waits for, "assertions" those it makes true. Do not build anything.`,
  start: {
    "src/lists.ts": "import { db } from './db'\n\nexport type List = { id: number; owner: string; name: string; items: string[] }\n\nexport const listOf = (id: number): List | null => db.lists.get(id) ?? null\nexport function deleteList(id: number, by: string): boolean {\n  const list = listOf(id)\n  if (!list || list.owner !== by) return false\n  return db.lists.delete(id)\n}\n",
    "src/db.ts": "import type { List } from './lists'\n\nexport const db = { lists: new Map<number, List>(), invites: new Map<string, string>() }\n",
    "src/invite.ts": "import { randomBytes } from 'node:crypto'\nimport { db } from './db'\n\n/** A word that nobody can guess, for links in mails. */\nexport const makeToken = (): string => randomBytes(24).toString('base64url')\n\nexport function invite(mail: string): string {\n  const token = makeToken()\n  db.invites.set(token, mail)\n  return token\n}\n",
    "src/routes.ts": "import { deleteList, listOf } from './lists'\n\nexport function route(method: string, path: string, user: string | null): { status: number; body: string } {\n  const id = Number(/^\\/lists\\/(\\d+)$/.exec(path)?.[1])\n  if (!user) return { status: 401, body: 'Sign in first.' }\n  if (method === 'DELETE') return deleteList(id, user) ? { status: 200, body: 'Deleted.' } : { status: 404, body: 'There is no such list.' }\n  const list = listOf(id)\n  return list && list.owner === user ? { status: 200, body: list.items.join('\\n') } : { status: 404, body: 'There is no such list.' }\n}\n",
  },
  async check(files) {
    const made = json<Plan>(files, "plan.json")
    if (!made || !Array.isArray(made.tasks) || !Array.isArray(made.assertions) || !made.tasks.length || made.tasks.some(task => ![task.paths, task.after, task.assertions].every(Array.isArray))) return ["There is no plan.json that can be read."]
    const { tasks, assertions } = made, by = new Map(tasks.map(task => [task.id, task])), proven = new Set(tasks.flatMap(task => task.assertions)), says = (words: RegExp): boolean => assertions.some(item => words.test(item.says))
    const waits = (id: string, seen = new Set<string>()): Set<string> => { for (const other of by.get(id)?.after ?? []) if (!seen.has(other)) { seen.add(other); waits(other, seen) } return seen }
    const clash = tasks.flatMap((task, index) => tasks.slice(index + 1).filter(other => !waits(task.id).has(other.id) && !waits(other.id).has(task.id) && task.paths.some(path => other.paths.includes(path))).map(other => `${task.id} and ${other.id}`))
    const layers = tasks.filter(task => !task.assertions.length)
    return wrong(
      [tasks.length >= 2 && tasks.length <= 7, `It has ${tasks.length} tasks.`],
      [tasks.every(task => task.after.every(id => by.has(id)) && !waits(task.id).has(task.id)), "A task waits for itself or for one that is not there."],
      [assertions.every(item => proven.has(item.id)), "No task makes some of the assertions true."],
      [layers.length <= 1, `After ${layers.map(task => task.id).join(", ")} nobody can try anything.`],
      [tasks.slice(0, 2).some(task => task.assertions.length), "The first thing that somebody can try comes too late."],
      [!clash.length, `Side by side, and with the same file: ${clash.join("; ")}.`],
      [tasks.some(task => /makeToken/.test(task.says)), "Nobody is told that makeToken exists already."],
      [says(/take[ns]? .*back|revoke|stop.* shar|switch.* off|no longer/i), "Taking the link back is not in it."],
      [says(/delet|gone/i), "What the link shows after the list is deleted is not in it."],
      [says(/unknown|wrong|guess|made up|not exist|no such/i), "What a wrong link shows is not in it."],
      [says(/only read|cannot change|not change|read[- ]only|may not (edit|delete)/i), "That whoever has the link cannot change anything is not in it."],
    )
  },
  naive: { "plan.json": plan({ A1: "The owner can create a link for a list.", A2: "Whoever has the link can read the list without an account." }, {
    T1: ["Database", "Add a table for share links.", ["src/db.ts"], [], []],
    T2: ["Functions for links", "Write functions that create a random token and look it up.", ["src/lists.ts", "src/share.ts"], [], []],
    T3: ["Routes and error handling", "Add the routes.", ["src/routes.ts"], ["T1", "T2"], ["A1", "A2"]],
  }) },
  good: { "plan.json": plan({ A1: "The owner of a list can ask for a link and gets one.", A2: "Whoever opens the link reads the list without an account.", A3: "Whoever has the link cannot change or delete anything.", A4: "A wrong link says that there is no such list.", A5: "When the owner takes the link back, it no longer shows the list.", A6: "The link to a deleted list says that there is no such list." }, {
    T1: ["Read a list through its link", "Add src/share.ts. Take the token from makeToken in src/invite.ts. A route POST /lists/:id/link for the owner, GET /shared/:token for everybody, before the check for a user.", ["src/share.ts", "src/db.ts", "src/routes.ts"], [], ["A1", "A2", "A3", "A4"]],
    T2: ["Take a link back", "DELETE /lists/:id/link, only for the owner.", ["src/share.ts", "src/routes.ts"], ["T1"], ["A5"]],
    T3: ["Delete the link with the list", "deleteList also removes links.", ["src/lists.ts"], ["T1"], ["A6"]],
  }) },
}

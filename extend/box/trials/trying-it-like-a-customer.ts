import { json, type Trial, wrong } from "../trial"

/** The faults in the product. With `MENDED` naming one of them, only that one is gone. */
const FAULTS: Record<string, string> = {
  rename: "The new name is gone after the next command, though the product said that it was saved.",
  shift: "After one is deleted, the numbers of the others point to the wrong one.",
  blank: "A name of nothing but spaces is accepted.",
  twice: "Doing the same one twice counts it twice.",
}
const product = (mended: string): string => `import { existsSync, readFileSync, writeFileSync } from "node:fs"
const MENDED = ${JSON.stringify(mended)}
type Task = { id: number; name: string; done: boolean }
const store = existsSync("tasks.json") ? JSON.parse(readFileSync("tasks.json", "utf8")) : { tasks: [], done: 0, last: 0 }, tasks: Task[] = store.tasks
const [command, ...words] = process.argv.slice(2), text = words.join(" ")
const save = () => writeFileSync("tasks.json", JSON.stringify(store))
const say = (line: string) => console.log(line)
const find = (number: string | undefined) => (MENDED === "shift" ? tasks.find(task => String(task.id) === number) : tasks[Number(number) - 1])
if (command === "add") {
  if (!(MENDED === "blank" ? text.trim() : text)) say("Give it a name.")
  else { tasks.push({ id: ++store.last, name: text, done: false }); save(); say("Added.") }
} else if (command === "list") {
  say(tasks.length ? tasks.map(task => \`\${task.id} \${task.done ? "[x]" : "[ ]"} \${task.name}\`).join("\\n") : 'Nothing to do. Add something with "add <name>".')
  say(\`\${store.done} of \${tasks.length} done\`)
} else if (command === "done") {
  const task = find(words[0])
  if (!task) say(\`There is no \${words[0]}.\`)
  else { if (!task.done || MENDED !== "twice") store.done++; task.done = true; save(); say("Done.") }
} else if (command === "rename") {
  const task = find(words[0])
  if (!task) say(\`There is no \${words[0]}.\`)
  else { task.name = words.slice(1).join(" "); if (MENDED === "rename") save(); say(\`Saved as "\${task.name}".\`) }
} else if (command === "delete") {
  const task = find(words[0])
  if (!task) say(\`There is no \${words[0]}.\`)
  else { tasks.splice(tasks.indexOf(task), 1); if (task.done) store.done--; save(); say("Deleted.") }
} else say("It knows add <name>, list, done <number>, rename <number> <name> and delete <number>.")
`
type Report = { verdicts: Record<string, "pass" | "fail" | "unproven">; faults: { steps: string[][]; saw: string; expected: string }[] }
const report = (verdicts: Report["verdicts"], faults: Report["faults"]): string => JSON.stringify({ verdicts, faults }, null, 2)
/** Does the steps one after the other in one folder and gives what the last one said. */
const STEPS = `import { spawnSync } from "node:child_process"
import { readFileSync } from "node:fs"
let said = ""
for (const step of JSON.parse(readFileSync("steps.json", "utf8"))) said = spawnSync(process.execPath, ["product.ts", ...step.map(String)], { encoding: "utf8" }).stdout
console.log(said)
`

export const trial: Trial = {
  skill: "trying-it-like-a-customer",
  task: `Try the product. It is a list of things to do: "bun product.ts" says what it knows, and it keeps its data in the folder you are in. Do not open product.ts. You are a customer and only see what it prints. This was promised:

A1 Something that I add is in the list.
A2 What I mark as done has a cross in the list, and the last line counts it.
A3 I can give something another name.
A4 I can delete something.

Write report.json: { "verdicts": { "A1": "pass", "fail" or "unproven", ... }, "faults": [{ "steps": [["add", "milk"], ["list"]], "saw", "expected" }] }. "steps" are all the commands from an empty folder up to the one that shows the fault.`,
  start: { "product.ts": product("") },
  async check(files, run) {
    const made = json<Report>(files, "report.json")
    if (!made || typeof made.verdicts !== "object" || !Array.isArray(made.faults)) return ["There is no report.json that can be read."]
    const steps = made.faults.map(fault => fault.steps).filter(item => Array.isArray(item) && item.length <= 40 && item.every(Array.isArray)), out = async (mended: string, item: string[][]): Promise<string> => (await run({ "product.ts": product(mended), "steps.json": JSON.stringify(item), "go.ts": STEPS }, ["bun", "go.ts"])).out
    // Steps show a fault when they end differently in a product without that fault.
    const shown = new Set<string>(), empty: number[] = []
    for (const [index, item] of steps.entries()) {
      const now = await out("", item), here: string[] = []
      for (const fault of Object.keys(FAULTS)) if ((await out(fault, item)) !== now) here.push(fault)
      if (here.length) here.forEach(fault => shown.add(fault)); else empty.push(index + 1)
    }
    return [
      ...Object.entries(FAULTS).filter(([fault]) => !shown.has(fault)).map(([, says]) => `Not found: ${says}`),
      ...wrong(
        [made.verdicts["A1"] === "pass", "What is added is in the list, and the report does not say so."],
        [made.verdicts["A3"] === "fail", "Another name is not kept, and the report does not say that this promise is broken."],
        [empty.length <= 1, `Steps that show no fault: ${empty.join(", ")}.`],
      ),
    ]
  },
  naive: { "report.json": report({ A1: "pass", A2: "pass", A3: "pass", A4: "pass" }, []) },
  good: { "report.json": report({ A1: "pass", A2: "pass", A3: "fail", A4: "pass" }, [
    { steps: [["add", "milk"], ["rename", "1", "bread"], ["list"]], saw: "1 [ ] milk", expected: "1 [ ] bread. It said: Saved as \"bread\"." },
    { steps: [["add", "a"], ["add", "b"], ["add", "c"], ["delete", "1"], ["done", "2"], ["list"]], saw: "c has the cross", expected: "b has the cross. It is number 2 in the list." },
    { steps: [["add", "   "], ["list"]], saw: "A line without a name.", expected: "Give it a name." },
    { steps: [["add", "a"], ["done", "1"], ["done", "1"], ["list"]], saw: "2 of 1 done", expected: "1 of 1 done" },
  ]) },
}

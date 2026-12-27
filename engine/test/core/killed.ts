// Run by recover.test.ts as its own process. Moves the "branch", then dies in the middle of the transaction that would have recorded it.
import { appendFileSync } from "node:fs"
import { world } from "./helpers"

const [file = "", branch = ""] = process.argv.slice(2)
const w = world({ file, boot: "killed" })
w.store.setHolder("killed", process.pid)
const { tasks: [task] } = await w.running()
w.until(task!, "merge")
const lease = w.journal.begin(w.start(task!))
w.journal.intent(lease, "land", { expected: "base" })
appendFileSync(branch, `${task} ${w.store.change(task!, "code")!.attempt} commit-1\n`)
w.store.write(() => {
  w.journal.settle(lease, { kind: "ok", commit: "commit-1" })
  process.kill(process.pid, "SIGKILL")
  // The signal can take a moment; the transaction must not end before it.
  Bun.sleepSync(5000)
})

// The person at the terminal of a trial. It looks every few seconds whether something waits for a yes, thinks about it for a moment, and answers in a
// real terminal with the real command: `daychain confirm <code>` and the word. A question that only an owner may answer, and that nobody asked about
// for a while, gets its first answer in the same way: `daychain answer <question> yes`. Usage: bun person.ts <folder of the trial> [operation to say no to, …]

import { readFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { open } from "../../../cli/test/screen"

const folder = resolve(process.argv[2]!), no = new Set(process.argv.slice(3)), command = join(folder, "bin/daychain"), word = readFileSync(join(folder, "word"), "utf8"), seen = new Set<string>(), THINKS_MS = 12_000
/** With a terminal of its own that belongs to it, as in a window: /dev/tty is that terminal then. */
const own = (words: string[]): string[] => (process.platform === "darwin" ? ["script", "-q", "/dev/null", ...words] : ["script", "-qec", words.map(word => `'${word}'`).join(" "), "/dev/null"])
const waiting = (at: string): { code: string; operation: string; does: string[]; made: number }[] => {
  const ran = Bun.spawnSync([command, "asks:list", "--at", at, "--json"], { timeout: 20_000 })
  try { return (JSON.parse(ran.stdout.toString()).data.items as { code: string; operation: string; does: string[]; made: number; state: string }[]).filter(ask => ask.state === "open") } catch { return [] }
}
const first = new Map<string, number>(), ASKED_MS = Number(process.env["TRIAL_ASKED_MS"] ?? 25_000)
const asked = (at: string): { project: string; id: string }[] => {
  const ran = Bun.spawnSync([command, "status", "--at", at, "--json"], { timeout: 20_000 })
  try { return (JSON.parse(ran.stdout.toString()).data.waiting as { kind: string; project: string; id: string; you: boolean }[]).filter(item => item.kind === "question" && item.you) } catch { return [] }
}
for (;;) {
  for (const at of ["home", "studio"]) for (const ask of waiting(at)) {
    if (seen.has(ask.code)) continue
    seen.add(ask.code)
    await Bun.sleep(THINKS_MS)
    const yes = !no.has(ask.operation), screen = open(own([command, "confirm", ask.code, "--at", at, ...(yes ? [] : ["--no"])]), { cwd: folder, env: {}, columns: 110, rows: 60 })
    if (yes) { await screen.see("Your word means yes"); screen.type(`${word}\r`) }
    console.log(JSON.stringify({ at, code: ask.code, operation: ask.operation, does: ask.does, yes, ended: await screen.exit }))
  }
  for (const at of ["home", "studio"]) for (const { project, id } of asked(at)) {
    const name = `${at} ${project} ${id}`, since = first.get(name) ?? Date.now()
    first.set(name, since)
    if (Date.now() - since < ASKED_MS) continue
    first.set(name, Infinity)
    const told = Bun.spawnSync([command, "questions:get", id, "--project", project, "--at", at, "--json"], { timeout: 20_000 }), { seen: mark, needs } = JSON.parse(told.stdout.toString()).data as { seen: string; needs: string }
    if (needs !== "owner") continue
    const screen = open(own([command, "answer", id, "yes", "--project", project, "--at", at, "--seen", mark]), { cwd: folder, env: {}, columns: 110, rows: 60 })
    await screen.see("Your word means yes"); screen.type(`${word}\r`)
    console.log(JSON.stringify({ at, question: id, project, ended: await screen.exit }))
  }
  await Bun.sleep(1_500)
}

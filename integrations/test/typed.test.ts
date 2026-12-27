// What is typed where nothing may be seen. In a real terminal, because the terminal itself is what shows the keys.

import { expect, test } from "bun:test"
import { join } from "node:path"

test("a hidden line is hidden before its question is there, for whoever pastes at once", async () => {
  // Hiding takes a third of a second here. If the question came first, the keys would arrive in between and be seen.
  const script = `import { ReadStream } from "node:tty"
    import { openTyped } from ${JSON.stringify(join(import.meta.dir, "../cli/typed"))}
    const hide = ReadStream.prototype.setRawMode
    ReadStream.prototype.setRawMode = function (on) { if (on) Bun.sleepSync(300); return hide.call(this, on) }
    const typed = openTyped("/dev/fd/0"), got = await typed.line("Your key?", { hidden: true })
    typed.close(); console.log(got === "made-up-7731" ? "it arrived" : "it is lost")`
  let seen = "", pasted = false
  const terminal = new Bun.Terminal({ cols: 200, rows: 50, data(it, bytes) { seen += Buffer.from(bytes).toString(); if (!pasted && seen.includes("?")) { pasted = true; it.write("made-up-7731\r") } } })
  const child = Bun.spawn([process.execPath, "-e", script], { terminal, env: { PATH: process.env["PATH"]!, TERM: "xterm" }, timeout: 15_000 })
  expect(await child.exited).toBe(0)
  await Bun.sleep(50); terminal.close()
  expect(seen).toContain("it arrived")
  expect(seen).not.toContain("made-up")
}, 20_000)

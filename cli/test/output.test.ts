// What becomes of a long answer: at a slow reader, at one that leaves, and on a disk that is full.

import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import type { ReadStream, WriteStream } from "node:tty"
import { bold, createTerminal } from "../src/terminal"
import { folder, homeWith, quietPath } from "./help"

const cwd = folder(), env = { HOME: homeWith([]), PATH: quietPath() }, program = `bun ${JSON.stringify(join(import.meta.dir, "../src/main.ts"))}`
/** `list --json` is longer than the 64 KB that a pipe takes at once, and writes no file. */
const LONG = `${program} list --json`
const shell = async (line: string) => {
  const child = Bun.spawn(["/bin/bash", "-c", line], { cwd, env, stdin: "ignore", stdout: "pipe", stderr: "pipe", timeout: 20_000 })
  const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited])
  return { out, err, code }
}

test("a slow reader gets all of it", async () => {
  // It begins to read when everything was written, and then takes small pieces with breaks between them.
  const { out, err } = await shell(`${LONG} | { sleep 1; while IFS= read -r -n 8192 part; do printf %s "$part"; sleep 0.002; done; }; echo "\${PIPESTATUS[0]}" >&2`)
  expect(out.length).toBeGreaterThan(100_000)
  expect(JSON.parse(out)).toMatchObject({ ok: true, command: "list" })
  expect(err).toBe("0\n")
}, 30_000)

test("a reader that has seen enough ends it without a word", async () => {
  for (const [line, first] of [[LONG, '{"ok":true'], [program, "  Daychain "], [`${program} help goal`, "goal"]] as const) {
    const { out, err } = await shell(`${line} | head -c 200; echo; echo "\${PIPESTATUS[0]}" >&2`)
    expect(out).toContain(first)
    // Its own code when it was done already, and 141, as for every program whose reader has gone, when it was not.
    expect(["0\n", "141\n"]).toContain(err)
  }
}, 30_000)

test("a full disk is told, also when only the end does not fit", async () => {
  for (const blocks of [1, 100]) {
    const { err, code } = await shell(`ulimit -f ${blocks}; exec ${LONG} > answer.${blocks}`)
    expect([blocks, code, err]).toEqual([blocks, 1, "  The answer is not whole: the file may not become larger.\n"])
    expect(readFileSync(join(cwd, `answer.${blocks}`)).length).toBeGreaterThan(0)
  }
  if (process.platform === "linux") expect(await shell(`${LONG} > /dev/full`)).toMatchObject({ code: 1, err: "  The answer is not whole: the disk is full.\n" })
}, 30_000)

test("a line that is broken stands under its own words, and a command in it stays in one piece", () => {
  const at = (columns: number, colour = false) => createTerminal({ stdin: {} as ReadStream, stdout: { isTTY: true, columns: columns + 1, write: () => true } as unknown as WriteStream, stderr: {} as WriteStream }, { colour, plain: false }, true)
  expect(at(30).fold("- One point that is longer than the line", 2)).toEqual(["  - One point that is longer", "    than the line"])
  expect(at(30).fold("12:04  Something happened that is long", 2)).toEqual(["  12:04  Something happened", "         that is long"])
  expect(at(34).fold("1  careful    You look at finished work first", 2)).toHaveLength(1 + 1)
  expect(at(60).fold("1  careful    You look at finished work first, and then it goes in.", 2)).toEqual(["  1  careful    You look at finished work first, and then it", "                goes in."])
  expect(at(60).fold('Give it work with: daychain goal "what will be true when it is done"', 2)).toEqual(["  Give it work with:", '    daychain goal "what will be true when it is done"'])
  // One that fits, one that has no end of its own, and one that fits nowhere.
  expect(at(60).fold("Go on with: daychain status", 2)).toEqual(["  Go on with: daychain status"])
  expect(at(40).fold("If so: daychain projects:get --all. It shows what is there.", 2)).toEqual(["  If so: daychain projects:get --all. It", "  shows what is there."])
  expect(at(24).fold('Now: daychain goal "a very long wish of somebody"', 2).join(" ").replace(/\s+/g, " ").trim()).toBe('Now: daychain goal "a very long wish of somebody"')
  // Nothing is lost or added, whatever the width is. A file gets it in one line.
  for (let columns = 12; columns < 90; columns++) for (const text of ['- "Tea" is set up. Go on with: daychain approvals:give --project tea', "12:04  Coder 1 builds T1.", "16  more words"]) expect(at(columns).fold(text, 2).join(" ").replace(/\s+/g, "")).toBe(text.replace(/\s+/g, ""))
  expect(at(30, true).fold(`${bold("- One")} point that is longer than the line`, 2).map(line => Bun.stripANSI(line))).toEqual(["  - One point that is longer", "    than the line"])
})

// What a person at a terminal types and sees.
import { afterAll, beforeAll, expect, test } from "bun:test"
import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { hidden } from "../../src/commands/ask"
import { places } from "../../src/contract"
import { newServer, removeServer, result, unitNow } from "../server/stand-in"

let root = ""
beforeAll(() => { root = newServer() })
afterAll(() => removeServer(root))

function person(...words: string[]) {
  let seen = ""
  const terminal = new Bun.Terminal({ cols: 200, rows: 50, data: (_, bytes) => { seen += Buffer.from(bytes).toString() } })
  const child = Bun.spawn([process.execPath, join(import.meta.dir, "../server/person-main.ts"), root, ...words], { env: { PATH: process.env["PATH"]!, TERM: "xterm" }, terminal })
  return {
    seen: () => seen, type: (keys: string) => void terminal.write(keys),
    async sees(text: string) { for (const end = Date.now() + 8_000; !seen.includes(text);) { if (Date.now() > end) { child.kill(); throw new Error(`"${text}" never came:\n${seen}`) } await Bun.sleep(5) } },
    ends: child.exited.finally(() => terminal.close()),
  }
}

test("it asks once. No, Ctrl+C and the end of input change nothing", async () => {
  const before = result(root)
  for (const keys of ["no\r", "\x03", "\x04"]) {
    const one = person("install")
    await one.sees("Go ahead? [yes/no]")
    one.type(keys)
    expect([keys, await one.ends]).toEqual([keys, 1])
    expect(one.seen()).toContain("Nothing was changed.")
    expect(result(root)).toBe(before)
  }
  const one = person("install")
  await one.sees("Go ahead? [yes/no]")
  one.type("maybe\r"); await one.sees("Type yes or no."); one.type("yes\r")
  await one.sees("Then type this code:")
  expect(await one.ends).toBe(0)
  // The two names under which it stands in the app. Whoever reads them here looks for them there.
  const app = (file: string): string => readFileSync(join(import.meta.dir, "../../../app/src/factories", file), "utf8")
  expect(app("tabs.tsx")).toContain('name: "Add a factory"')
  expect(app("Add.tsx")).toContain('title: "On another computer"')
  for (const text of [one.seen(), readFileSync(join(import.meta.dir, "../../README.md"), "utf8")]) expect(text).toContain('"Add a factory", then "On another computer"')
  expect(one.seen().match(/Go ahead\?/g)).toHaveLength(2)
}, 20_000)

test("a secret is never shown while it is typed, and Ctrl+C leaves the old one", async () => {
  const file = join(places("main", root).settings, "secrets/GATEWAY_KEY"), restarts = () => unitNow(root, "main")!.restarts, before = restarts()
  const one = person("secret", "GATEWAY_KEY")
  await one.sees("It is not shown:")
  one.type("made-up-valuX"); one.type("\x7f"); one.type("e-1 \r")
  expect(await one.ends).toBe(0)
  expect(readFileSync(file, "utf8")).toBe("made-up-value-1")
  expect(one.seen()).not.toContain("made-up")
  expect(restarts()).toBe(before + 1)

  const other = person("secret", "GATEWAY_KEY")
  await other.sees("It is not shown:")
  other.type("made-up-value-2\x03")
  expect(await other.ends).toBe(1)
  expect(readFileSync(file, "utf8")).toBe("made-up-value-1")
  expect(restarts()).toBe(before + 1)
}, 20_000)

test("with several owners it asks whose device it is", async () => {
  const live = join(places("main", root).data, "live"), record = JSON.parse(readFileSync(join(live, "record.json"), "utf8"))
  writeFileSync(join(live, "record.json"), JSON.stringify({ ...record, owners: [...record.owners, { id: "p2", name: "Maria" }] }))
  const again = person("secret", "OTHER_KEY"); await again.sees("not shown:"); again.type("made-up\r"); await again.ends
  const one = person("invite")
  await one.sees("Whose device is it?")
  one.type("7\r"); await one.sees("Type a number from 1 to 2."); one.type("2\r")
  await one.sees("signs that device in as Maria.")
  expect(await one.ends).toBe(0)
}, 20_000)

test("the keys are hidden before the question is there, for whoever pastes at once", async () => {
  const order: unknown[] = [], stdin = { setRawMode: (on: boolean) => void order.push(on), resume() {}, pause() {}, off() {}, on: (_: string, take: (bytes: Buffer) => void) => void setTimeout(() => take(Buffer.from("made-up\r"))) }
  expect(await hidden({ stdin, stdout: { write: (text: string) => void order.push(text.trim()) } } as never, "Your key:")).toBe("made-up")
  expect(order).toEqual([true, "Your key:", false, ""])
})

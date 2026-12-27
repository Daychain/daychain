import { afterEach, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { call, can, inApp, linkTo, saveFile, watch, type DesktopEvent, type Item } from "./calls"

const read = (name: string) => JSON.parse(readFileSync(join(import.meta.dir, name), "utf8"))
const place = globalThis as { __TAURI_INTERNALS__?: unknown }

/** Stands in for the app: answers a call with `answer`, and keeps what was called. */
function app(answer: (name: string, form: any) => unknown) {
  const calls: [string, any][] = []
  let hear: (sent: unknown) => void = () => {}
  place.__TAURI_INTERNALS__ = {
    invoke: async (name: string, form: unknown) => {
      calls.push([name, form])
      return answer(name, form)
    },
    transformCallback: (run: (sent: unknown) => void) => {
      hear = run
      return 7
    },
  }
  return { calls, hear: (sent: unknown) => hear(sent) }
}

afterEach(() => delete place.__TAURI_INTERNALS__)

test("links are written as the app reads them", () => {
  const { good } = read("links.json") as { good: { link: string; item: Item }[] }
  for (const { link, item } of good) expect(linkTo(item)).toBe(link)
})

test("without the app nothing works and nothing breaks", async () => {
  expect(inApp()).toBe(false)
  expect(await can("secret_put")).toBe(false)
  await watch(() => {})
  expect(call("window_close", {})).rejects.toThrow("only in the desktop app")
})

test("a refusal is an error with the sentence of the app", async () => {
  app(() => Promise.reject("The window is gone."))
  expect(call("window_close", {})).rejects.toThrow("The window is gone.")
})

test("an older app is asked what it can", async () => {
  app(() => ({ calls: ["desktop_info", "notice_show"] }))
  expect(await can("notice_show")).toBe(true)
  expect(await can("secret_put")).toBe(false)
})

test("events come in their order", async () => {
  const { calls, hear } = app(() => null)
  const heard: DesktopEvent[] = []
  await watch((event) => heard.push(event))
  expect(calls).toEqual([["desktop_watch", { to: "__CHANNEL__:7" }]])
  hear({ index: 1, message: { event: "menu", id: "b" } })
  expect(heard).toEqual([])
  hear({ index: 0, message: { event: "menu", id: "a" } })
  hear({ index: 2, end: true })
  expect(heard).toEqual([{ event: "menu", id: "a" }, { event: "menu", id: "b" }])
})

test("a long file goes in pieces and is whole at the end", async () => {
  const bytes = new Uint8Array(2_000_000).map((_, at) => at * 7)
  const { calls } = app((name) => (name === "file_save" ? { file: 3, name: "b.bin" } : null))
  expect(await saveFile("a.bin", new Blob([bytes]))).toBe("b.bin")
  const pieces = calls.filter(([name]) => name === "file_write").map(([, form]) => Buffer.from(form.base64, "base64"))
  expect(pieces.length).toBe(3)
  expect(pieces.every((piece) => piece.length <= 1024 * 1024)).toBe(true)
  expect(Buffer.concat(pieces).equals(Buffer.from(bytes))).toBe(true)
  expect(calls.at(-1)).toEqual(["file_done", { file: 3, keep: true }])
})

test("a file that fails halfway is thrown away", async () => {
  const { calls } = app((name) => (name === "file_save" ? { file: 3, name: "a" } : name === "file_write" ? Promise.reject("The disk is full.") : null))
  expect(saveFile("a", "text")).rejects.toThrow("The disk is full.")
  await Bun.sleep(1)
  expect(calls.at(-1)).toEqual(["file_done", { file: 3, keep: false }])
})

test("nothing is written when no place was chosen", async () => {
  const { calls } = app(() => null)
  expect(await saveFile("a", "text")).toBeNull()
  expect(calls.length).toBe(1)
})

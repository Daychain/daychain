import { expect, test } from "bun:test"
import { Capture } from "../../src/computer/capture.ts"
import { memoryLimiter } from "../../src/computer/limiter.ts"
import { hideInText, hideSecrets } from "../../src/computer/secrets.ts"

test("a capture keeps the beginning and the end, and says what it dropped", () => {
  const capture = new Capture(4, 4)
  capture.push(Buffer.from("abcdef"))
  expect([capture.text(), capture.truncated]).toEqual(["abcdef", false])
  for (let i = 0; i < 5000; i++) capture.push(Buffer.from("-"))
  capture.push(Buffer.from("wxyz"))
  expect(capture.truncated).toBe(true)
  expect(capture.text()).toBe("abcd\n[5002 bytes left out]\nwxyz")
})

test("a log keeps only the most recent part", () => {
  const log = new Capture(0, 3)
  log.push(Buffer.from("abcdef"))
  expect(log.text()).toBe("def")
})

test("a secret is hidden at every possible split, and other output is not held back", () => {
  const secret = "s3cret-välue"
  const line = Buffer.from(`before ${secret} after ${secret}`)
  for (let at = 0; at <= line.length; at++) {
    const hide = hideSecrets([secret, "another-secret"])
    const parts = [hide.push(line.subarray(0, at)), hide.push(line.subarray(at)), hide.end()]
    expect(Buffer.concat(parts).toString()).toBe("before [hidden] after [hidden]")
  }
  expect(hideSecrets([secret]).push(Buffer.from("listening\n")).toString()).toBe("listening\n")
})

test("a secret is also hidden in the forms programs write it in", () => {
  const secret = 'pa"ss w/rd+<ü>&9'
  const forms = [encodeURIComponent(secret), encodeURIComponent(secret).toLowerCase(), JSON.stringify({ secret }), ...["", "a:", "ab:"].map((name) => btoa(unescape(encodeURIComponent(name + secret))))]
  for (const form of forms) {
    expect(hideInText([secret])(form)).toContain("[hidden]")
    const hide = hideSecrets([secret])
    expect(Buffer.concat([hide.push(Buffer.from(form.slice(0, 9))), hide.push(Buffer.from(form.slice(9))), hide.end()]).toString()).toBe(hideInText([secret])(form))
  }
  expect(hideInText([secret])("ordinary text")).toBe("ordinary text")
  expect(hideInText([""])("ordinary text")).toBe("ordinary text")
})

test("computers queue for memory in order", async () => {
  const limiter = memoryLimiter(async () => 1000)
  const first = await limiter.acquire(600)
  const order: string[] = []
  const second = limiter.acquire(600).then((release) => (order.push("second"), release))
  const third = limiter.acquire(100).then((release) => (order.push("third"), release))
  await Bun.sleep(5)
  expect(order).toEqual([])
  first()
  first()
  const releases = await Promise.all([second, third])
  expect(order).toEqual(["second", "third"])
  releases.forEach((release) => release())
  await limiter.acquire(1000)
  expect(limiter.acquire(1001)).rejects.toThrow("only 1000 MB")
})

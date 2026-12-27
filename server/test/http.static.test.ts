import { afterAll, beforeAll, expect, test } from "bun:test"
import { mkdirSync, symlinkSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { removeTempDirs, tempDir } from "./helpers"
import { startService, type Service } from "./http.harness"

const INDEX = "<!doctype html><title>Daychain</title><div id=app></div>"
const SECRET = "TOP-SECRET-OUTSIDE-THE-APP"
const HIDDEN = "HIDDEN-INSIDE-THE-APP"
const CSP =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"

let s: Service
let outside: string
let appDir: string

beforeAll(async () => {
  outside = tempDir()
  appDir = join(outside, "dist")
  mkdirSync(join(appDir, "assets"), { recursive: true })
  mkdirSync(join(appDir, "sub"))
  mkdirSync(join(appDir, ".well-known"))
  mkdirSync(join(outside, "private"))
  writeFileSync(join(appDir, "index.html"), INDEX)
  writeFileSync(join(appDir, "assets", "index-B7xQ2m_k.js"), "console.log('app')")
  writeFileSync(join(appDir, "assets", "index-Dk3LpQ9a.css"), "body{margin:0}")
  writeFileSync(join(appDir, "assets", "logo.svg"), "<svg xmlns='http://www.w3.org/2000/svg'/>")
  writeFileSync(join(appDir, "favicon.svg"), "<svg xmlns='http://www.w3.org/2000/svg'/>")
  writeFileSync(join(appDir, "robots.txt"), "User-agent: *\nDisallow: /\n")
  writeFileSync(join(appDir, "data.bin"), "\x00\x01")
  writeFileSync(join(appDir, "sub", "page.html"), "<p>sub</p>")
  writeFileSync(join(appDir, ".env"), HIDDEN)
  writeFileSync(join(appDir, "sub", ".hidden.txt"), HIDDEN)
  writeFileSync(join(appDir, ".well-known", "note.txt"), HIDDEN)
  writeFileSync(join(outside, "secret.txt"), SECRET)
  writeFileSync(join(outside, "private", "secret.txt"), SECRET)
  // Links that lead out of the app.
  symlinkSync(join(outside, "secret.txt"), join(appDir, "link.txt"))
  symlinkSync(join(outside, "private"), join(appDir, "linked"))
  s = await startService({ appDir })
})
afterAll(async () => {
  await s.stop()
  removeTempDirs()
})

test("the app's start page comes with its security headers and is always checked again", async () => {
  for (const path of ["/", "/index.html"]) {
    const r = await s.call("GET", path)
    expect(r.status).toBe(200)
    expect(r.text).toBe(INDEX)
    expect(r.headers.get("content-type")).toBe("text/html; charset=utf-8")
    expect(r.headers.get("cache-control")).toBe("no-cache")
    expect(r.headers.get("content-security-policy")).toBe(CSP)
    expect(r.headers.get("x-content-type-options")).toBe("nosniff")
    expect(r.headers.get("referrer-policy")).toBe("no-referrer")
    for (const [name] of r.headers) expect(name.toLowerCase()).not.toStartWith("access-control-")
  }
  expect((await s.call("GET", "/sub/page.html")).headers.get("content-security-policy")).toBe(CSP)
})

test("addresses of the app's own pages get the start page", async () => {
  for (const path of ["/tasks", "/tasks/T1-01.2", "/w/demo/agents/worker-3", "/settings/", "/sub", "/assets", "/apiary", "/etc/passwd", "/v1.2/notes"]) {
    const r = await s.call("GET", path)
    expect([path, r.status, r.text]).toEqual([path, 200, INDEX])
    expect(r.headers.get("cache-control")).toBe("no-cache")
    expect(r.headers.get("content-security-policy")).toBe(CSP)
  }
})

test("files get their type, and built assets may be kept for a year", async () => {
  const js = await s.call("GET", "/assets/index-B7xQ2m_k.js")
  expect(js.status).toBe(200)
  expect(js.text).toBe("console.log('app')")
  expect(js.headers.get("content-type")).toBe("text/javascript; charset=utf-8")
  expect(js.headers.get("cache-control")).toBe("public, max-age=31536000, immutable")
  expect(js.headers.get("x-content-type-options")).toBe("nosniff")
  expect(js.headers.get("content-security-policy")).toBeNull()

  const css = await s.call("GET", "/assets/index-Dk3LpQ9a.css")
  expect(css.headers.get("content-type")).toBe("text/css; charset=utf-8")
  expect(css.headers.get("cache-control")).toBe("public, max-age=31536000, immutable")

  // No hash in the name: it can change, so it is checked again each time.
  for (const [path, type] of [
    ["/assets/logo.svg", "image/svg+xml"],
    ["/favicon.svg", "image/svg+xml"],
    ["/robots.txt", "text/plain; charset=utf-8"],
    ["/data.bin", "application/octet-stream"],
  ] as const) {
    const r = await s.call("GET", path)
    expect([path, r.status, r.headers.get("content-type"), r.headers.get("cache-control")]).toEqual([path, 200, type, "no-cache"])
    expect(r.headers.get("x-content-type-options")).toBe("nosniff")
  }
})

test("a missing file is a 404, never the start page", async () => {
  for (const path of ["/assets/gone-AAAAAAAA.js", "/missing.css", "/favicon.ico", "/sub/none.html", "/index.html/x.js"]) {
    const r = await s.call("GET", path)
    expect([path, r.status]).toEqual([path, 404])
    expect(r.text).toBe("Not found.")
  }
})

test("no address leads out of the app or to a hidden file", async () => {
  const absolute = join(outside, "secret.txt")
  const attempts = [
    "/../secret.txt",
    "/../../secret.txt",
    "/assets/../../secret.txt",
    "/%2e%2e/secret.txt",
    "/%2E%2E/secret.txt",
    "/.%2e/secret.txt",
    "/..%2fsecret.txt",
    "/..%2Fsecret.txt",
    "/%2e%2e%2fsecret.txt",
    "/assets/..%2f..%2fsecret.txt",
    "/assets%2f..%2f..%2fsecret.txt",
    "/..%5csecret.txt",
    "/..\\secret.txt",
    "/assets/..%5c..%5csecret.txt",
    "/%252e%252e/secret.txt",
    "/....//secret.txt",
    "/./../secret.txt",
    "//secret.txt",
    `/${absolute}`,
    absolute,
    `/%2f${absolute.slice(1).replaceAll("/", "%2f")}`,
    "/secret.txt",
    "/secret.txt%00.html",
    "/index.html%00/../../secret.txt",
    // Links inside the app that point outside it.
    "/link.txt",
    "/linked/secret.txt",
    "/linked%2fsecret.txt",
    // Hidden files and folders.
    "/.env",
    "/%2eenv",
    "/sub/.hidden.txt",
    "/sub/%2ehidden.txt",
    "/.well-known/note.txt",
    "/assets/../.env",
    "/sub/./.hidden.txt",
  ]
  for (const path of attempts) {
    const r = await s.raw(`GET ${path} HTTP/1.1\r\nHost: 127.0.0.1:${s.port}\r\nConnection: close\r\n\r\n`)
    expect(r.body).not.toContain(SECRET)
    expect(r.body).not.toContain(HIDDEN)
    // Every one of them names a file, so none may fall back to the start page either.
    expect([path, r.status]).toEqual([path, 404])
  }
  // What a well-behaved client makes of the same addresses.
  for (const path of ["/../secret.txt", "/%2e%2e/secret.txt", "/..%2fsecret.txt", "/link.txt", "/.env", "/linked/secret.txt"]) {
    const r = await s.call("GET", path)
    expect([path, r.status]).toEqual([path, 404])
    expect(r.text).not.toContain(SECRET)
    expect(r.text).not.toContain(HIDDEN)
  }
  // The files are there. Only the service will not hand them out.
  expect(await Bun.file(join(appDir, "link.txt")).text()).toBe(SECRET)
  expect(await Bun.file(join(appDir, ".env")).text()).toBe(HIDDEN)
})

test("HEAD, unchanged files and other methods", async () => {
  const head = await s.call("HEAD", "/assets/index-B7xQ2m_k.js")
  expect(head.status).toBe(200)
  expect(head.text).toBe("")
  expect(head.headers.get("content-length")).toBe("18")
  expect(head.headers.get("content-type")).toBe("text/javascript; charset=utf-8")

  const first = await s.call("GET", "/")
  const etag = first.headers.get("etag")!
  expect(etag).toMatch(/^W\/"[0-9a-z]+-[0-9a-z]+"$/)
  const same = await s.call("GET", "/", { headers: { "if-none-match": etag } })
  expect(same.status).toBe(304)
  expect(same.text).toBe("")
  expect(same.headers.get("cache-control")).toBe("no-cache")
  expect((await s.call("GET", "/", { headers: { "if-none-match": 'W/"other"' } })).status).toBe(200)

  for (const method of ["POST", "PUT", "DELETE"]) {
    const r = await s.call(method, "/", { type: "application/json" })
    expect([method, r.status, r.headers.get("allow")]).toEqual([method, 405, "GET, HEAD"])
  }
})

test("an unknown /api address is never answered with the app", async () => {
  for (const path of ["/api", "/api/", "/api/nothing", "/api/workstreams/demo/tasks/T1/patch/x"]) {
    const r = await s.call("GET", path, { as: "owner" })
    expect([path, r.status]).toEqual([path, 404])
    expect(r.body).toEqual({ error: "There is no such route." })
  }
})

test("without a built app the service says so", async () => {
  const bare = await startService()
  for (const path of ["/", "/tasks", "/index.html"]) {
    const r = await bare.call("GET", path)
    expect([path, r.status]).toEqual([path, 404])
    expect(r.text).toBe("The app has not been built yet. The API is under /api.")
  }
  expect((await bare.call("GET", "/api/health")).status).toBe(200)
  await bare.stop()
})

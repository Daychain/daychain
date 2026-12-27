import { afterAll, expect, test } from "bun:test"
import { statSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"
import { ConfigError, expandHome, LEAST_COMPUTERS_MB, loadConfig, parseConfig, settingsOf } from "../src/config"
import { removeTempDirs, tempDir } from "./helpers"

afterAll(removeTempDirs)

test("without a config file everything has its usual value and there is no project", () => {
  const home = join(tempDir(), "state")
  const c = loadConfig({ DAYCHAIN_HOME: home })
  expect(c.home).toBe(home)
  expect(c.db).toBe(join(home, "control.db"))
  expect(c.desktopToken).toBe(join(home, "desktop.token"))
  expect(c.port).toBe(4180)
  expect(c.bind).toBe("127.0.0.1")
  expect(c.workstreams).toEqual([])
  // Nobody chooses a model for the owner: each project's factory names its own.
  expect(c.orchestrator).toBeNull()
  expect(statSync(home).mode & 0o777).toBe(0o700)
  const all = settingsOf(c)
  expect(all).toMatchObject({ name: "Daychain", port: 4180, bind: "127.0.0.1", hosts: [], address: null, admin: null, localSignIn: true, demo: false })
  expect(all.zone).toBe(Intl.DateTimeFormat().resolvedOptions().timeZone)
  expect(all.computersMb).toBeGreaterThanOrEqual(LEAST_COMPUTERS_MB)
})

test("the settings that the setup of a server writes are understood", () => {
  // The same names as in linux/src/commands/settings.ts.
  const read = parseConfig({ name: "Garden factory", door: "/run/daychain-garden/door.sock", admin: "/run/daychain-garden/admin.sock", port: null, localSignIn: false, zone: "Europe/Amsterdam", computersMb: 6000 })
  expect(read).toMatchObject({ name: "Garden factory", port: null, localSignIn: false, zone: "Europe/Amsterdam", computersMb: 6000 })
  const all = settingsOf({ home: "/var/lib/daychain/garden", ...read })
  expect(all).toMatchObject({ port: null, door: "/run/daychain-garden/door.sock", admin: "/run/daychain-garden/admin.sock" })
  // Null says "none" and not "as usual".
  expect(settingsOf({ home: "/h", ...parseConfig({ door: null }) }).door).toBeNull()
  expect(settingsOf({ home: "/h", ...parseConfig({}) }).door).toBe("/h/door.sock")
  // A socket can only have a short path. The usual place is not taken when it is longer, instead of failing at the start.
  expect(settingsOf({ home: `/${"h".repeat(120)}`, ...parseConfig({}) }).door).toBeNull()
})

test("the address from outside is one of the names the service answers to", () => {
  const read = parseConfig({ address: "https://Factory.Example.com/", hosts: ["desk.example.net"] })
  expect(read.address).toBe("https://factory.example.com")
  expect(settingsOf({ home: "/h", ...read }).hosts).toEqual(["desk.example.net", "factory.example.com"])
})

test("a config file is read, with ~ expanded", () => {
  const home = tempDir()
  writeFileSync(
    join(home, "config.json"),
    JSON.stringify({
      port: 4199,
      workstreams: [{ id: "example", name: "Example", engine: "host", socket: "~/x/control.sock", db: "~/x/daychain.db", repo: "/code/example" }],
      orchestrator: { provider: "none" },
    }),
  )
  const c = loadConfig({ DAYCHAIN_HOME: home })
  expect(c.port).toBe(4199)
  expect(c.workstreams[0]).toEqual({
    id: "example",
    name: "Example",
    engine: "host",
    socket: join(homedir(), "x/control.sock"),
    db: join(homedir(), "x/daychain.db"),
    repo: "/code/example",
  })
  expect(c.orchestrator).toEqual({ provider: "none", model: "" })
  expect(expandHome("~")).toBe(homedir())
  expect(expandHome("/a/~/b")).toBe("/a/~/b")
})

test("mistakes are refused with a sentence that names them", () => {
  const bad = (raw: unknown, part: string) => {
    expect(() => parseConfig(raw)).toThrow(ConfigError)
    expect(() => parseConfig(raw)).toThrow(part)
  }
  bad([], "must be an object")
  bad({ prot: 1 }, 'unknown setting "prot"')
  bad({ port: 70000 }, '"port" must be a whole number')
  bad({ port: "4180" }, '"port" must be a whole number')
  bad({ bind: "0.0.0.0; rm" }, '"bind" must be an address')
  bad({ workstreams: {} }, "must be a list")
  bad({ zone: "Mars/Base" }, '"zone" must be a time zone')
  bad({ zone: "/etc/passwd" }, '"zone" must be a time zone')
  bad({ address: "http://factory.example.com" }, "must be an https address")
  bad({ address: "https://a:b@factory.example.com" }, "must be an https address")
  bad({ address: "https://factory.example.com/deep" }, "must be an https address")
  bad({ door: `/${"d".repeat(120)}` }, "longer than the 100 letters")
  bad({ computersMb: 12 }, "at least 512")
  bad({ localSignIn: "no" }, "must be true or false")
  bad({ name: "Two\nlines" }, "plain text")
  bad({ workstreams: [{ id: "A b", name: "x", engine: "fixture" }] }, '"id" may hold')
  bad({ workstreams: [{ id: "a", name: "x", engine: "fixture" }, { id: "a", name: "y", engine: "fixture" }] }, "used twice")
  bad({ workstreams: [{ id: "a", name: "x", engine: "other" }] }, '"engine" must be')
  bad({ workstreams: [{ id: "a", name: "x", engine: "host", socket: "rel/s", db: "/d", repo: "/r" }] }, "absolute path")
  bad({ workstreams: [{ id: "a", name: "x", engine: "host", socket: "/s", repo: "/r" }] }, '"db" must be a text')
  bad({ workstreams: [{ id: "a", name: "x", engine: "fixture", db: "/d" }] }, 'takes no "db"')
  bad({ orchestrator: { provider: "gpt" } }, '"orchestrator.provider"')
  bad({ orchestrator: { provider: "claude" } }, 'needs both "provider" and "model"')
  expect(() => loadConfig({ DAYCHAIN_HOME: "relative/dir" })).toThrow("absolute path")
})

test("broken JSON is reported with the file name", () => {
  const home = tempDir()
  writeFileSync(join(home, "config.json"), "{ nope")
  expect(() => loadConfig({ DAYCHAIN_HOME: home })).toThrow("config.json is not valid JSON")
})

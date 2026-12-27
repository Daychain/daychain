import { afterAll, expect, test } from "bun:test"
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { ConfigError, loadConfig } from "../src/config"
import type { SettingName } from "../src/parts"
import { openSettings } from "../src/settings/index"
import { removeTempDirs, tempDir } from "./helpers"

afterAll(removeTempDirs)
const open = (file: object | null = null, given = {}) => {
  const home = tempDir()
  if (file) writeFileSync(join(home, "config.json"), JSON.stringify(file))
  return { home, settings: openSettings(loadConfig({ DAYCHAIN_HOME: home }), given), read: () => JSON.parse(readFileSync(join(home, "config.json"), "utf8")) }
}

test("a change counts at once, is written whole, and says what waits for a restart", () => {
  const { home, settings, read } = open(), heard: SettingName[][] = []
  settings.follow(changed => { heard.push(changed); return changed.filter(name => name === "door") })
  expect(existsSync(join(home, "config.json"))).toBe(false)
  expect(settings.change({ zone: "Asia/Tokyo", port: 4455, name: "Garden factory" })).toEqual({ now: ["name", "zone"], afterRestart: ["port"] })
  expect(settings.now()).toMatchObject({ zone: "Asia/Tokyo", port: 4455, name: "Garden factory" })
  expect(read()).toEqual({ zone: "Asia/Tokyo", port: 4455, name: "Garden factory" })
  expect(statSync(join(home, "config.json")).mode & 0o777).toBe(0o600)
  // Whoever hears of it can say that it only follows later.
  expect(settings.change({ door: null })).toEqual({ now: [], afterRestart: ["door"] })
  expect(settings.change({ zone: "Asia/Tokyo" })).toEqual({ now: [], afterRestart: [] })
  expect(heard).toEqual([["name", "zone", "port"], ["door"]])
  expect(readdirSync(home).filter(name => name.startsWith("config.json."))).toEqual([])
})

test("what a person wrote into the file meanwhile stays, and a mistake changes nothing", () => {
  const { home, settings, read } = open({ port: 4451, hosts: ["desk.example.net"] })
  writeFileSync(join(home, "config.json"), JSON.stringify({ port: 4451, hosts: ["desk.example.net", "tablet.example.net"] }))
  settings.change({ address: "https://factory.example.com" })
  expect(read()).toEqual({ port: 4451, hosts: ["desk.example.net", "tablet.example.net"], address: "https://factory.example.com" })
  expect(settings.now().hosts).toEqual(["desk.example.net", "tablet.example.net", "factory.example.com"])
  const before = readFileSync(join(home, "config.json"), "utf8")
  expect(() => settings.change({ zone: "Nowhere/Land" })).toThrow(ConfigError)
  writeFileSync(join(home, "config.json"), "{ nope")
  expect(() => settings.change({ zone: "Asia/Tokyo" })).toThrow("not valid JSON")
  expect(readFileSync(join(home, "config.json"), "utf8")).toBe("{ nope")
  writeFileSync(join(home, "config.json"), before)
  expect(settings.now().zone).not.toBe("Asia/Tokyo")
})

test("the command line counts more than the file, and a better guess more than the first one", () => {
  const { settings, read } = open({ port: 4452 }, { port: 4453 })
  expect(settings.now().port).toBe(4453)
  expect(settings.change({ port: 4454 })).toEqual({ now: [], afterRestart: ["port"] })
  expect([settings.now().port, read().port]).toEqual([4453, 4454])
  expect(settings.said("computersMb")).toBe(false)
  settings.usually({ computersMb: 3_200 })
  expect(settings.now().computersMb).toBe(3_200)
  settings.change({ computersMb: 2_048 })
  settings.usually({ computersMb: 9_999 })
  expect([settings.now().computersMb, settings.said("computersMb")]).toEqual([2_048, true])
})

// What an owner says about copies and newer versions, and what is not taken.

import { afterAll, expect, test } from "bun:test"
import { mkdirSync, readFileSync, symlinkSync } from "node:fs"
import { join } from "node:path"
import { removeTempDirs } from "../helpers"
import { harness, refused } from "../service.harness"

afterAll(removeTempDirs)

test("where copies go, how many stay, and where newer versions come from", async () => {
  const it = harness(), disk = join(it.root, "disk"), change = (input: object) => it.call("factory.change_settings", input)
  try {
    expect(await it.call("factory.settings", {})).toMatchObject({ updatesFrom: null, copiesIn: null, copiesKept: 14 })
    expect((await refused(change({ copiesIn: disk }))).message).toStartWith(`There is no folder ${disk} on the factory's computer.`)
    mkdirSync(disk)
    // In the data itself they would be gone together with it, also when a link leads there.
    symlinkSync(it.home, join(it.root, "link"))
    mkdirSync(join(it.home, "copies"))
    for (const folder of [join(it.home, "copies"), join(it.root, "link/copies")]) expect((await refused(change({ copiesIn: folder }))).message).toStartWith("That folder is in the data of the factory itself")
    expect(await change({ copiesIn: disk, copiesKept: 3, updatesFrom: "https://downloads.example.com/daychain/" })).toEqual({ now: ["updatesFrom", "copiesIn", "copiesKept"], afterRestart: [] })
    expect(await it.call("factory.settings", {})).toMatchObject({ updatesFrom: "https://downloads.example.com/daychain", copiesIn: disk, copiesKept: 3 })
    // Anybody on the way could read and change what comes without https, and a name and a password belong into no setting.
    for (const address of ["http://downloads.example.com", "https://anna:word@downloads.example.com", "file:///tmp", "downloads.example.com"]) expect((await refused(change({ updatesFrom: address }))).message).toStartWith('"updatesFrom" must be an https address')
    expect(await change({ copiesIn: null, updatesFrom: null })).toMatchObject({ now: ["updatesFrom", "copiesIn"] })
    expect(JSON.parse(readFileSync(join(it.home, "config.json"), "utf8"))).toMatchObject({ copiesKept: 3 })
    expect((await refused(it.call("updates.check", {}))).message).toStartWith("Nobody gave this factory an address for newer versions, so it looks for none.")
  } finally { await it.service.stop() }
})

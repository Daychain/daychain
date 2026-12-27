// Copies and updates while an agent is at work, on a disk that is full, and when another way of updating brought the newer program. The programs are
// really made; the engine is the played one of the other tests, and the disk is a small one of its own.

import { afterAll, beforeAll, expect, test } from "bun:test"
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statfsSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { answers, git, harness, product, running } from "../service.harness"
import { removeTempDirs } from "../helpers"
import { Computer, NEW, OLD, programs, programsGone } from "./world"

let made = ""
const all: Computer[] = [], disks: string[] = [], folders: string[] = []
beforeAll(async () => { made = await programs() }, 120_000)
afterAll(async () => {
  for (const it of all) await it.stop().catch(() => {})
  for (const disk of disks) Bun.spawnSync(["hdiutil", "detach", "-quiet", "-force", disk])
  for (const it of all) await it.over()
  for (const folder of folders) rmSync(folder, { recursive: true, force: true })
  removeTempDirs()
  await programsGone()
}, 120_000)
const known = (it: Computer): Computer => { all.push(it); return it }
const items = async (it: Computer): Promise<any[]> => { const answer = await it.call("backups.list", {}); if (answer.got !== "data") throw new Error(JSON.stringify(answer)); return answer.data.items }
const until = async (what: string, check: () => unknown, ms = 30_000): Promise<void> => { for (const end = Date.now() + ms; !(await check()); await Bun.sleep(50)) if (Date.now() > end) throw new Error(`${what} did not happen.`) }

test("a copy does not wait for an agent, and an update waits until its step is finished", async () => {
  const it = known(new Computer(made)), h = harness({ home: it.home }), id = await running(h), file = (name: string): string => join(folder, name)
  h.does(id, "work")
  const folder = [...new Bun.Glob("engines/*/said.jsonl").scanSync(it.home)].map(name => join(it.home, name, ".."))[0]!
  const said = (): any[] => readFileSync(file("said.jsonl"), "utf8").trim().split("\n").map(line => JSON.parse(line))
  await h.service.stop()
  it.env = { DAYCHAIN_CLAUDE: h.env.DAYCHAIN_CLAUDE!, DAYCHAIN_CODEX: h.env.DAYCHAIN_CODEX! }
  it.publish(NEW)
  const before = said().length
  it.start()
  await it.up()
  await until("The engine", () => said().slice(before).some(line => line.start))
  const { pid } = said().slice(before).find(line => line.start)
  // The copy is there and opened while the step runs, and the engine was not asked for anything.
  const copy = await it.end((await it.yes("backups.create", {})).id)
  expect(copy).toMatchObject({ state: "done", result: { opened: true } })
  expect(said().slice(before).filter(line => line.held || line.end !== undefined)).toEqual([])
  const update = await it.yes("updates.install", { version: NEW })
  await until("Asking the engine to hold", () => said().slice(before).some(line => line.held))
  await Bun.sleep(1_500)
  // The step still runs, so the old version is still there and answers.
  expect(await it.version()).toBe(OLD)
  expect(await it.call("jobs.get", { job: update.id })).toMatchObject({ data: { ended: null, says: expect.stringContaining("Waiting until no agent is in the middle of a step") } })
  expect(said().slice(before).filter(line => line.end !== undefined)).toEqual([])
  writeFileSync(file("do"), "")
  expect(await it.end(update.id)).toMatchObject({ state: "done", result: { from: OLD, to: NEW } })
  // It ended by itself, in good order, and works on with the new version.
  await until("The engine of the new version", () => said().slice(before).some(line => line.start && line.pid !== pid && said().every(other => other.pid !== line.pid || other.end === undefined)))
  expect(said().slice(before).filter(line => line.pid === pid && line.end !== undefined)).toMatchObject([{ end: 0 }])
  expect(readdirSync(join(it.home, "holds"))).toEqual([])
}, 180_000)

test("the machine is lost: another one goes on with the projects, also with the one from a folder of the person, and asks for no yes again", async () => {
  const it = known(new Computer(made)), disk = mkdtempSync(join(tmpdir(), "dx-disk-")), h = harness({ home: it.home }), mine = product(join(it.root, "mine")), shop = await running(h)
  folders.push(disk)
  await h.done(await h.call("projects.create", { name: "Mine", from: "folder" }))
  await h.call("projects.place", { project: "mine", folder: mine })
  await h.call("approvals.give", { project: "mine", seen: (await h.call("projects.setup", answers("mine"))).digest! })
  await h.up("mine")
  await h.service.stop()
  // The work of an agent on a branch of its own, and something of the person that is in no commit.
  git(mine, "branch", "daychain/bulbs")
  writeFileSync(join(mine, "notes.txt"), "only here")
  const heads = git(mine, "for-each-ref", "--format=%(refname) %(objectname)"), made1 = git(join(it.home, "projects", shop), "rev-parse", "HEAD")
  // With a name and a password in an address, as somebody may have typed it.
  git(mine, "remote", "add", "origin", "https://anna:made-up-word@forge.example.invalid/mine")
  const env = { DAYCHAIN_CLAUDE: h.env.DAYCHAIN_CLAUDE!, DAYCHAIN_CODEX: h.env.DAYCHAIN_CODEX! }
  it.env = env
  it.settings({ copiesIn: disk })
  it.start()
  await it.up()
  const copy = await it.end((await it.yes("backups.create", {})).id)
  expect(copy).toMatchObject({ state: "done", result: { opened: true } })
  await it.stop()
  // Everything of that machine is gone but for the disk.
  for (const folder of [it.home, it.keep, mine]) rmSync(folder, { recursive: true, force: true })
  expect(readdirSync(disk, { recursive: true, withFileTypes: true }).filter(entry => entry.isFile() && readFileSync(join(entry.parentPath, entry.name)).includes("made-up-word"))).toEqual([])

  const other = known(new Computer(made))
  other.env = env
  other.settings({ copiesIn: disk })
  other.start()
  await other.up()
  const job = await other.end((await other.yes("backups.restore", { backup: (copy.result as { backup: string }).backup })).id)
  expect(job).toMatchObject({ state: "done", result: { brought: ["mine"] } })
  const own = join(other.home, "projects/mine")
  expect(git(own, "for-each-ref", "--format=%(refname) %(objectname)")).toBe(heads)
  expect(git(own, "ls-files", "--others", "--cached", ".daychain/factory.yaml")).toBe(".daychain/factory.yaml")
  expect(existsSync(join(own, "notes.txt"))).toBe(false)
  expect(git(join(other.home, "projects", shop), "rev-parse", "HEAD")).toBe(made1)
  // Both stand where they were: approved, and only on hold because the factory was put back.
  const list = await other.call("projects.list", {})
  expect(list.got === "data" ? list.data.items.map(({ id, waitsFor }) => [id, waitsFor ?? null]).sort() : list).toEqual([["garden-shop", null], ["mine", null]])
  expect(readdirSync(join(other.home, "holds"))).toEqual(["restored"])
  await until("The engines", () => [...new Bun.Glob("engines/*/said.jsonl").scanSync({ cwd: other.home, followSymlinks: true })].filter(name => readFileSync(join(other.home, name), "utf8").trim().split("\n").some(line => { const { start } = JSON.parse(line); return start?.some((word: string) => word.includes(other.root)) })).length === 2)
  expect(await other.call("trouble.list", {})).toMatchObject({ data: { items: [] } })
}, 180_000)

test("a newer program that came another way copies what the old one left before it opens it", async () => {
  const it = known(new Computer(made))
  it.start()
  await it.up()
  await it.end((await it.yes("backups.create", {})).id)
  await it.stop()
  await Bun.sleep(1_000)
  // The owner wants them on another disk, and only one of them. The number is for the service: here nothing goes.
  const disk = join(it.root, "disk")
  mkdirSync(disk)
  it.settings({ copiesIn: disk, copiesKept: 1 })
  it.start(NEW)
  await it.up(NEW)
  expect(it.said()).toContain(`This is the first start with Daychain ${NEW}.`)
  expect((await items(it)).map(({ version, checked }) => [version, checked !== null])).toEqual([[OLD, true], [OLD, true]])
  expect((await items(it)).map(({ where }) => where.startsWith(`${disk}/Daychain-`))).toEqual([true, false])
  // Only the first time.
  await it.stop()
  it.start(NEW)
  await it.up(NEW)
  expect(await items(it)).toHaveLength(2)
  // The old one does not touch what the new one has worked with, and says what to do.
  await it.stop()
  it.start(OLD)
  expect(await it.ended()).not.toBe(0)
  expect(it.said()).toContain(`This factory was changed over to Daychain ${NEW}, and that program is not in`)
  expect(it.said()).toContain(`Install Daychain ${NEW} or a newer one.`)
}, 120_000)

test.skipIf(process.platform !== "darwin")("a disk that is full leaves the factory as it was, and says what is missing", async () => {
  const first = known(new Computer(made)), image = join(first.root, "small"), disk = join(first.root, "disk")
  for (const words of [["create", "-quiet", "-size", "2g", "-type", "SPARSE", "-fs", "HFS+", "-volname", "daychain-test", image], ["attach", "-quiet", "-nobrowse", "-mountpoint", disk, `${image}.sparseimage`]]) {
    const { exitCode, stderr } = Bun.spawnSync(["hdiutil", ...words])
    if (exitCode) throw new Error(stderr.toString())
  }
  disks.push(disk)
  const it = known(new Computer(made, join(disk, "state"))), filler = join(disk, "filler"), free = (): number => { const { bavail, bsize } = statfsSync(disk); return bavail * bsize }
  const fill = async (leave: number): Promise<void> => { const more = free() - leave; if (more > 0) { Bun.spawnSync(["dd", "if=/dev/zero", `of=${filler}`, "bs=1048576", `count=${Math.floor(more / 1048576)}`]) } }
  it.publish(NEW)
  it.start()
  await it.up()
  /** The old version answers, and nothing of what was tried is left. */
  const asBefore = async (): Promise<void> => {
    expect(await it.up()).toBe(OLD)
    expect(existsSync(join(it.home, "holds")) ? readdirSync(join(it.home, "holds")) : []).toEqual([])
    expect(["", "backups", "asks"].flatMap(at => { try { return readdirSync(join(it.keep, at)).filter(name => /partial|\.program$/.test(name)) } catch { return [] } })).toEqual([])
  }
  const mbs = "\\d+ MB is needed(?: for the factory's data)?, and \\d+ MB is free\\.$"
  await fill(45_000_000)
  expect(await it.end((await it.yes("backups.create", {})).id)).toMatchObject({ state: "failed", says: expect.stringMatching(new RegExp(`^There is not enough disk space to copy the factory's data: ${mbs}`)) })
  expect(await it.end((await it.yes("updates.install", { version: NEW })).id)).toMatchObject({ state: "failed", says: expect.stringMatching(new RegExp(`^There is not enough disk space for the new program: ${mbs}`)) })
  await asBefore()
  // Not a byte: perhaps it cannot even be written down that somebody asked. Whichever way it ends, the disk is named.
  Bun.spawnSync(["/bin/sh", "-c", `cat /dev/zero >> "$0"`, filler])
  const none = await it.call("backups.create", {}), said = none.got === "job" ? (await it.end(none.job.id)).says : none.got === "problem" ? none.problem.detail : JSON.stringify(none)
  expect(said).toMatch(/^(There is not enough disk space|The disk of the factory's computer is full)/)
  // Enough to fetch it and not to change over: the service has left its place already, and comes back.
  rmSync(filler)
  await until("Room", () => free() > 1_000_000_000)
  await fill(420_000_000)
  expect(await it.end((await it.yes("updates.install", { version: NEW })).id)).toMatchObject({ state: "failed", says: expect.stringMatching(new RegExp(`^There is not enough disk space (for the new program|to keep the way back): .*${mbs}`)) })
  await asBefore()
  rmSync(filler)
  await until("Room", () => free() > 1_000_000_000)
  expect(await it.end((await it.yes("backups.create", {})).id)).toMatchObject({ state: "done", result: { opened: true } })
  expect(await it.end((await it.yes("updates.install", { version: NEW })).id)).toMatchObject({ state: "done", result: { to: NEW } })
}, 240_000)

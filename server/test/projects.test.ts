// Projects from their beginning to their end, through the calls that people and programs use.

import { afterAll, afterEach, expect, test } from "bun:test"
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, symlinkSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { removeTempDirs } from "./helpers"
import { answers, git, type Harness, harness, person, product, program, refused, running, until } from "./service.harness"

const all: Harness[] = []
const begin = (...o: Parameters<typeof harness>): Harness => { const it = harness(...o); all.push(it); return it }
afterEach(async () => { for (const it of all.splice(0)) await it.service.stop() })
afterAll(removeTempDirs)
test("a service without a project runs, says so, and has nothing that is wrong", async () => {
  const it = begin()
  await it.service.up
  expect(it.service.work.projects()).toEqual([])
  expect([it.service.work.ready(), it.service.work.working(), it.service.work.waiting(), it.service.work.holds()]).toEqual([true, 0, 0, []])
  expect(await it.get("/api/workstreams")).toEqual([])
  expect(await it.call("trouble.list", {})).toEqual({ items: [], next: null, mark: null })
  expect((await refused(it.call("approvals.get", {}))).message).toBe("There is no project yet. Make one with projects.create.")
  // The example is there for whoever wants to see one, says that it is one, and goes away again.
  expect((await it.call("projects.restore", { project: "demo" })).reason).toBe("This is an example. Nothing in it is real, and it costs nothing.")
  await until(async () => (await it.get("/api/workstreams")).length === 1)
  expect(JSON.parse(readFileSync(join(it.home, "config.json"), "utf8"))).toEqual({ demo: true })
  await it.call("projects.archive", { project: "demo" })
  await until(async () => (await it.get("/api/workstreams")).length === 0)
  expect((await refused(it.call("projects.remove", { project: "demo", name: "Example" }))).code).toBe("not-now")
})

test("an empty project: a few questions with their answers ready, files, a yes, and then its engine", async () => {
  const it = begin(), job = await it.call("projects.create", { name: "Garden shop" })
  expect(job).toMatchObject({ operation: "projects.create", project: "garden-shop", state: "running", by: { kind: "person", id: "anna", through: "app" } })
  const found = await it.done(job)
  expect(found).toMatchObject({ project: "garden-shop", hasFactory: false })
  // Only what can work here now is offered. Nobody is signed in to Codex, and what helps stands beside it.
  expect(found.models.map((model: any) => model.id)).toEqual(["claude-code/sonnet", "claude-code/opus", "claude-code/haiku"])
  expect(found.missing).toEqual([{ program: "codex", says: expect.stringContaining("Codex"), fix: "daychain accounts:sign-in codex" }])
  expect((await it.call("projects.list", {})).items[0]).toMatchObject({ waitsFor: "setup", since: expect.any(Number) })
  expect(found.notes).toEqual(["It begins with a small product that works and has a test."])
  expect(await it.call("projects.found", { project: "garden-shop" })).toEqual(found)
  await until(async () => (await it.get("/api/workstreams"))[0]?.reason === "Its questions are not answered yet.")
  expect((await it.get("/api/workstreams"))[0]).toMatchObject({ id: "garden-shop", name: "Garden shop", state: "stopped" })

  const waits = await it.call("projects.setup", answers("garden-shop")), folder = join(it.home, "projects/garden-shop")
  expect(waits.digest).toMatch(/^sha256:/)
  expect(waits.problems).toEqual([])
  expect(waits.asks.map(({ key }) => key)).toContain("computer.image")
  // Beside the whole list there are the few sentences that an owner reads, and how much of the list they leave out.
  expect(waits.inShort?.[0]).toStartWith("It may spend at most $10 in a day")
  expect(waits.folded).toBeGreaterThan(5)
  expect((await it.call("projects.list", {})).items[0]).toMatchObject({ waitsFor: "yes" })
  // Each line says by itself what it is about, and what costs money or reads the code comes first.
  expect(waits.asks[0]).toMatchObject({ key: "budgets.dayUsd", says: ["What it may spend in a day: At most $10."] })
  expect(waits.asks.every(({ says }) => /^[A-Z][^:]+:/.test(says[0]!))).toBe(true)
  // It waits for a person, so it does not say that it ends by itself.
  expect((await it.call("projects.list", {})).items[0]).toMatchObject({ state: "stopped", waiting: 1, holds: [], reason: "It is set up. An owner has to read what it may do, and say yes." })
  // The files are in a commit, because this repository is Daychain's own.
  expect(git(folder, "status", "--porcelain")).toBe("")
  expect(git(folder, "log", "--format=%an %s")).toBe("Daychain Begin the project")
  expect(git(folder, "ls-files")).toContain(".daychain/factory.yaml")
  expect(it.images.fetched).toEqual([])
  expect(it.service.engines.view("garden-shop")).toBeNull()

  // Only an owner, who is a person, and only to what was shown.
  const yes = { project: "garden-shop", seen: waits.digest! }
  expect((await refused(it.call("approvals.give", yes, { by: program }))).code).toBe("person-only")
  expect((await refused(it.call("approvals.give", yes, { by: person("member") }))).code).toBe("role")
  expect((await refused(it.call("approvals.give", { ...yes, seen: "sha256:something-else" }))).code).toBe("changed")
  expect(it.service.engines.view("garden-shop")).toBeNull()
  expect(await it.call("approvals.give", yes)).toMatchObject({ digest: null, asks: [], problems: [] })
  expect((await it.call("projects.list", {})).items[0]).toMatchObject({ waiting: 0, reason: expect.not.stringContaining("An owner has to") })
  expect(["start", null]).toContain((await it.call("projects.list", {})).items[0]!.waitsFor!)
  expect((await refused(it.call("approvals.give", yes))).code).toBe("settled")
  await it.up("garden-shop")
  // The owner has said yes to this image by name, so it was fetched, once.
  expect(it.images.fetched).toHaveLength(1)
  expect(it.service.projects.part("garden-shop")!.profile.recipe.image).toBe(it.images.fetched[0]!)
  expect(await it.call("trouble.list", {})).toMatchObject({ items: [] })
  await until(async () => (await it.get("/api/workstreams"))[0].state === "running")
  expect((await it.call("projects.rename", { project: "garden-shop", name: "Plants" }))).toMatchObject({ name: "Plants", state: "running", spend: { today: 1.5, limit: 10, total: 4 } })
  await until(async () => (await it.get("/api/workstreams"))[0].name === "Plants")

  // The yes is taken back: nothing works any more.
  expect((await it.call("approvals.withdraw", {})).digest).toBe(waits.digest)
  await until(() => it.service.engines.view("garden-shop") === null)
  await until(() => it.said("garden-shop").at(-1).end === 0)
})

test("a repository is copied and read, and nothing in it runs", async () => {
  const it = begin(), from = product(join(it.root, "from")), ran = join(it.root, "ran")
  mkdirSync(join(from, "hooks"))
  for (const hook of ["post-checkout", "post-merge", "pre-commit", "commit-msg"]) { writeFileSync(join(from, "hooks", hook), `#!/bin/sh\ntouch ${ran}\n`, { mode: 0o755 }) }
  writeFileSync(join(from, "package.json"), JSON.stringify({ name: "shop", scripts: { test: "node --test", postinstall: `touch ${ran}`, prepare: `touch ${ran}` } }))
  writeFileSync(join(from, ".gitattributes"), "* filter=evil\n")
  writeFileSync(join(from, ".lfsconfig"), "[filter \"evil\"]\n\tsmudge = touch ${ran}\n")
  git(from, "add", "--all")
  git(from, "commit", "--quiet", "-m", "More")
  const found = await it.done(await it.call("projects.create", { name: "Shop", from: "repository", repository: from }))
  expect(found).toMatchObject({ project: "shop", hasFactory: false, about: "Sells plants to people with small gardens." })
  const folder = join(it.home, "projects/shop")
  expect(git(folder, "rev-parse", "HEAD")).toBe(git(from, "rev-parse", "HEAD"))
  expect(existsSync(ran)).toBe(false)
  expect(statSync(folder).mode & 0o077).toBe(0)

  for (const [repository, says] of [["--upload-pack=touch", "no address"], ["ext::sh -c touch% x", "no address"], ["file:///etc", "https://"], ["http://forge.example.com/a/b", "https://"], ["https://anna:word@forge.example.com/a/b", "Leave the name and the password out"], ["/nowhere/at/all", "not a folder"]] as const) {
    const no = await refused(it.call("projects.create", { name: "Bad", from: "repository", repository }))
    expect([repository, no.code]).toEqual([repository, "wrong"])
    expect(no.message).toContain(says)
  }
  // A folder that is no repository: said by git, and nothing is left of it.
  mkdirSync(join(it.root, "empty"))
  const none = await refused(it.done(await it.call("projects.create", { name: "Nothing", from: "repository", repository: join(it.root, "empty") })))
  expect(none).toMatchObject({ code: "refused" })
  expect(none.message).toContain("There is no repository at")
  expect(readdirSync(join(it.home, "projects"))).toEqual(["shop"])
  expect(it.service.projects.rows().map(({ id }) => id)).toEqual(["shop"])
})

test("a folder that was sent comes as a bundle, and one of the factory's computer stays where it is", async () => {
  const it = begin(), mine = product(join(it.root, "mine")), bundle = join(it.root, "sent"), other = join(it.root, "other")
  git(mine, "bundle", "create", "--quiet", bundle, "--all")
  writeFileSync(other, "no bundle")
  it.service.join({ sent: (id, by) => (by.kind === "person" ? { fl_1: bundle, fl_2: other }[id] ?? null : null) })
  expect(await it.done(await it.call("projects.create", { name: "Sent", from: "folder", file: "fl_1" }))).toMatchObject({ project: "sent", about: "Sells plants to people with small gardens." })
  expect(git(join(it.home, "projects/sent"), "remote")).toBe("")
  expect((await refused(it.call("projects.create", { name: "Sent", from: "folder", file: "fl_2" }))).message).toContain("git bundle")
  expect((await refused(it.call("projects.create", { name: "Sent", from: "folder", file: "fl_9" }))).message).toContain("Send it again")

  const found = await it.done(await it.call("projects.create", { name: "Mine", from: "folder" }))
  expect(found.notes[0]).toContain("Say in which folder it is")
  expect((await refused(it.call("projects.setup", answers("mine")))).code).toBe("not-now")
  mkdirSync(join(it.root, "plain"))
  symlinkSync(mine, join(it.root, "link"))
  for (const [folder, says] of [["mine", "whole path"], [it.home, "belongs to Daychain itself"], [join(it.home, "vault"), "belongs to Daychain itself"], ["/", "is not a project"], [join(it.root, "plain"), "no git repository yet"], [join(it.root, "none"), "not a folder"]] as const) expect((await refused(it.call("projects.place", { project: "mine", folder }))).message).toContain(says)
  await it.call("projects.place", { project: "mine", folder: join(it.root, "link") })
  expect(it.service.projects.row("mine").folder).toEndWith("/mine")
  const two = await it.done(await it.call("projects.create", { name: "Again", from: "folder" }))
  expect((await refused(it.call("projects.place", { project: two.project, folder: mine }))).message).toContain("is the project Mine already")

  const before = git(mine, "log", "--format=%H"), { digest } = await it.call("projects.setup", answers("mine"))
  // The files are written, and the commits of a person stay a person's.
  expect(git(mine, "log", "--format=%H")).toBe(before)
  expect(git(mine, "status", "--porcelain")).toContain(".daychain/")
  await it.call("approvals.give", { project: "mine", seen: digest! })
  await it.up("mine")
})

test("a repository that brings its factory only needs the yes", async () => {
  const it = begin(), first = await it.done(await it.call("projects.create", { name: "First", starter: "api" }))
  await it.call("projects.setup", answers(first.project))
  const found = await it.done(await it.call("projects.create", { name: "Second", from: "repository", repository: join(it.home, "projects/first") }))
  expect(found.hasFactory).toBe(true)
  expect((await refused(it.call("projects.setup", answers("second")))).code).toBe("not-now")
  const { digest, asks } = await it.call("approvals.get", { project: "second" })
  expect(asks.length).toBeGreaterThan(5)
  await it.call("approvals.give", { project: "second", seen: digest! })
  await it.up("second")
  // The yes was for this one and not for the one it was copied from.
  expect(it.service.engines.view("first")).toBeNull()
  expect((await refused(it.call("approvals.get", {}))).message).toBe("Say which project: first, second.")
})

test("put away, taken back and removed: the record goes, the repository stays", async () => {
  const it = begin(), id = await running(it), folder = join(it.home, "projects", id), { pid } = it.service.engines.view(id)!
  expect((await it.call("projects.archive", { project: id })).reason).toBe("It is put away. Its record stays.")
  await until(() => { try { process.kill(pid!, 0); return false } catch { return true } })
  await until(async () => (await it.get("/api/workstreams")).length === 0)
  expect((await it.call("projects.restore", { project: id })).id).toBe(id)
  await it.up(id)
  await until(async () => (await it.get("/api/workstreams"))[0]?.state === "running")

  const { sql, insertChatSession, chatSessions } = it.service.store, left = () => ["project_role", "turn", "looked", "notice", "share"].flatMap(table => sql.all(`SELECT * FROM ${table} WHERE project=?`, id)).length + sql.all("SELECT * FROM aside").length + chatSessions(id).length
  insertChatSession({ id: "c1", workstream: id, title: "About plants", created: 1, updated: 1 })
  sql.run("INSERT INTO person(id, name, role, added) VALUES('anna', 'Anna', 'owner', 1) ON CONFLICT DO NOTHING")
  sql.run("INSERT INTO project_role VALUES('anna', ?, 'viewer')", id)
  sql.run("INSERT INTO looked VALUES('anna', ?, 1)", id)
  sql.run("INSERT INTO aside VALUES('anna', ?, NULL, 1)", `${id}:q:Q1:ab`)
  expect(left()).toBe(4)
  const record = join(it.home, "engines", readdirSync(join(it.home, "engines"))[0]!)
  expect(existsSync(record)).toBe(true)
  expect((await refused(it.call("projects.remove", { project: id, name: "Something" }))).code).toBe("wrong")
  expect((await refused(it.call("projects.remove", { project: id, name: "Garden shop" }, { by: program }))).code).toBe("person-only")
  expect(await it.done(await it.call("projects.remove", { project: id, name: "Garden shop" }))).toEqual({ project: id, repository: folder })
  expect([existsSync(record), existsSync(join(folder, ".daychain/factory.yaml"))]).toEqual([false, true])
  expect(it.service.projects.rows()).toEqual([])
  expect(it.service.store.workstreams()).toEqual([])
  expect(it.service.store.tasks(id)).toEqual([])
  // Also what belonged to people, so that a later project with this name begins at nothing.
  expect(left()).toBe(0)
  expect(await it.call("trouble.list", {})).toMatchObject({ items: [] })
  // The folder is still there, so the next project of this name gets another one.
  expect((await it.done(await it.call("projects.create", { name: "Garden shop" }))).project).toBe("garden-shop-2")
})

test("after a restart everything is as it was, and what was being copied is cleaned away", async () => {
  const it = begin(), id = await running(it), before = it.said(id).filter(line => line.start).length, half = join(it.home, "projects/half")
  mkdirSync(half, { recursive: true })
  mkdirSync(`${half}.new`)
  const { registry } = await import("../src/projects/registry").then(({ openRegistry }) => ({ registry: openRegistry })), { openServiceDb } = await import("../src/projects/db")
  const db = openServiceDb(join(it.home, "service.db"))
  registry(db).put({ id: "half", name: "Half", folder: half, ours: true, tree: null, part: null, starter: null, state: "making", said: {}, made: 1, archived: null })
  db.close()
  await it.again()
  await it.up(id)
  expect(it.said(id).filter(line => line.start).length).toBe(before + 1)
  expect(it.service.projects.rows().map(row => row.id)).toEqual([id])
  expect([existsSync(half), existsSync(`${half}.new`)]).toEqual([false, false])
  expect((await it.call("logs.read", { find: "cut off" })).items[0]!.line).toContain("Half")
})

test("a folder that is gone is said, and work goes on when it is back", async () => {
  const it = begin(), mine = product(join(it.root, "mine"))
  await it.done(await it.call("projects.create", { name: "Mine", from: "folder" }))
  await it.call("projects.place", { project: "mine", folder: mine })
  await it.call("approvals.give", { project: "mine", seen: (await it.call("projects.setup", answers("mine"))).digest! })
  await it.up("mine")
  const { renameSync } = await import("node:fs")
  renameSync(mine, `${mine}-away`)
  await it.service.projects.refresh()
  expect((await it.call("trouble.list", {})).items[0]).toMatchObject({ id: "folder:mine", fixes: "person" })
  await until(() => it.service.engines.view("mine") === null)
  renameSync(`${mine}-away`, mine)
  await it.service.projects.refresh()
  await it.up("mine")
  expect((await it.call("trouble.list", {})).items).toEqual([])
})

test("how ready a project is, in lines that say what to do next", async () => {
  const it = begin(), mine = product(join(it.root, "mine"), { commit: false }), say = async () => { const { level, lines } = await it.call("projects.readiness", { project: "mine" }); return { level, open: lines.filter(({ ok }) => !ok).map(({ what }) => what), next: lines.find(({ ok }) => !ok)?.next } }
  await it.done(await it.call("projects.create", { name: "Mine", from: "folder" }))
  expect(await say()).toMatchObject({ level: "not-yet", next: "Say it with projects.place." })
  await it.call("projects.place", { project: "mine", folder: mine })
  expect((await refused(it.call("projects.setup", answers("mine")))).message).toContain("make the first commit there")
  expect((await say()).open[0]).toBe("Its repository has no commit yet.")
  git(mine, "add", "--all")
  git(mine, "commit", "--quiet", "-m", "Begin")
  const { digest } = await it.call("projects.setup", { ...answers("mine"), start: "node server.js --port 3000" })
  it.images.picture.docker = false
  expect((await say()).open).toEqual(["Its factory waits for an owner's yes.", "Agents work in sealed computers. Docker is not running."])
  it.images.picture.docker = true
  expect((await say()).open[1]).toMatch(/^The computer image node:\S+ is not on the factory's computer yet\.$/)
  await it.call("approvals.give", { project: "mine", seen: digest! })
  await it.up("mine")
  // setUp of the factory writes AGENTS.md with the two lines for coding agents.
  expect(await say()).toEqual({ level: "very-good", open: [], next: undefined })
  expect((await refused(it.call("projects.setup", { ...answers("mine"), start: "npm start" }))).code).toBe("not-now")
})

test("an image that cannot be fetched is said, with the way out", async () => {
  const it = begin()
  it.images.picture.fails = "The computer image could not be fetched: no route"
  const { project } = await it.done(await it.call("projects.create", { name: "Shop" }))
  await it.call("approvals.give", { project, seen: (await it.call("projects.setup", answers(project))).digest! })
  const trouble = await until(async () => (await it.call("trouble.list", {})).items.find(item => item.id === "image:shop" && item.fix))
  expect(trouble.fix).toStartWith("Fetch it on the factory's computer: docker pull ")
  expect(it.said("shop")).toEqual([])
  it.images.picture.fails = ""
  await it.done(await it.call("factory.restart", { part: "engine shop" }))
  expect((await it.call("trouble.list", {})).items).toEqual([])
})

test("the finished work is given as a bundle, whole or without what somebody has", async () => {
  const it = begin(), id = await running(it), folder = join(it.home, "projects", id), into = join(it.root, "into")
  expect((await refused(it.call("projects.result", { project: id }))).message).toContain("Nothing is finished yet")
  const branch = it.service.projects.part(id)!.profile.branch
  git(folder, "checkout", "--quiet", "-b", branch)
  writeFileSync(join(folder, "plants.txt"), "rose\n")
  git(folder, "add", "--all")
  git(folder, "commit", "--quiet", "-m", "Roses")
  git(folder, "checkout", "--quiet", "main")
  const take = async (have?: string[]) => {
    const { data, file } = (await it.call("projects.result", { project: id, ...(have ? { have } : {}) })) as any, bytes = new Uint8Array(await new Response(file.body).arrayBuffer())
    expect([bytes.length, new Bun.CryptoHasher("sha256").update(bytes).digest("hex")]).toEqual([file.bytes, file.sha256])
    writeFileSync(join(it.root, "work.bundle"), bytes)
    return data
  }
  const whole = await take(), begun = git(folder, "rev-parse", "main")
  expect(whole).toEqual({ branch, commit: git(folder, "rev-parse", branch), base: null })
  git(it.root, "clone", "--quiet", "--branch", branch, "work.bundle", into)
  expect(readFileSync(join(into, "plants.txt"), "utf8")).toBe("rose\n")
  expect(await take([begun, "0123456789abcdef"])).toMatchObject({ base: begun })
  expect((await refused(it.call("projects.result", { project: id, have: [whole.commit] }))).message).toBe("You have everything that is finished already.")
  // The branch of a piece that somebody took goes the same way, and no other one of the repository.
  expect((await refused(it.call("projects.result", { project: id, branch: "daychain-T1" }))).message).toContain("There is no branch daychain-T1")
  git(folder, "branch", "daychain-T1", "main"); git(folder, "branch", "private", "main")
  expect(((await it.call("projects.result", { project: id, branch: "daychain-T1" })) as any).data).toMatchObject({ branch: "daychain-T1", commit: begun })
  for (const other of ["private", "daychain-T1^", "daychain-T1:x", "main"]) expect((await refused(it.call("projects.result", { project: id, branch: other }))).message).toMatch(/given out|wrong form/)
  await until(() => readdirSync(join(it.home, "run")).filter(name => name.endsWith(".bundle")).length === 0)
})

test("what a factory is made of can be read, and a part can be made, looked at first and then written", async () => {
  const it = begin(), id = await running(it)
  const settings = await it.call("settings.list", { find: "budgets." })
  expect(settings.items.find(({ key }) => key === "budgets.dayUsd")).toMatchObject({ value: 10, from: "factory", protected: true, locked: false, where: expect.stringMatching(/^factory\.yaml:\d+$/) })
  expect(await it.call("settings.get", { key: "budgets.dayUsd" })).toMatchObject({ below: { value: 20 }, works: "followed", fixed: null })
  expect((await refused(it.call("settings.get", { key: "nothing" }))).code).toBe("not-found")
  expect(await it.call("settings.check", {})).toMatchObject({ ok: true })
  expect((await it.call("rules.list", { limit: 200 })).items.find(({ key }) => key === "judges")).toMatchObject({ weaker: false, by: null })
  expect((await it.call("routing.get", {})).roles.find(({ role }) => role === "coder")!.picks[0]).toMatchObject({ pick: { program: "claude-code", model: "sonnet" }, tries: 0, landed: null })
  expect((await it.call("imports.list", {})).items).toHaveLength(1)
  const parts = (await it.call("parts.list", { limit: 200 })).items
  for (const kind of ["worker", "skill", "runner", "blueprint"] as const) expect(parts.some(part => part.kind === kind)).toBe(true)
  const coder = parts.find(({ kind, name }) => kind === "worker" && /coder$/.test(name))!
  expect((await it.call("parts.get", { kind: "worker", name: coder.name })).text!.length).toBeGreaterThan(50)

  const folder = join(it.home, "projects", id), before = git(folder, "rev-parse", "HEAD"), wanted = { kind: "skill", name: "watering", text: "---\nname: watering\ndescription: How to water plants. Use it for every change of the calendar.\n---\nWater in the morning." } as const
  const shown = await it.call("parts.create", wanted, { try: true })
  expect(shown).toMatchObject({ written: false, files: [{ path: ".daychain/skills/watering/SKILL.md", what: "made" }] })
  expect(shown.files[0]!.diff).toContain("+Water in the morning.")
  expect(git(folder, "rev-parse", "HEAD")).toBe(before)
  expect((await refused(it.call("parts.create", wanted, { by: program }))).code).toBe("person-only")
  expect(await it.call("parts.create", wanted)).toMatchObject({ written: true })
  expect(readFileSync(join(folder, ".daychain/skills/watering/SKILL.md"), "utf8")).toContain("Water in the morning.\n")
  expect(git(folder, "log", "-1", "--format=%s")).toBe("Add the skill watering")
  const ejected = await it.call("parts.eject", { kind: "worker", name: coder.name })
  expect(ejected.written).toBe(true)
  expect(ejected.files.map(({ path }) => path)).toContain(".daychain/daychain.lock.json")
  expect((await refused(it.call("parts.create", { kind: "scorer", name: "x" }))).code).toBe("not-built")
  expect((await refused(it.call("imports.remove", { source: "acme/none" }))).code).toBe("not-found")
})

test("models, providers and sign-ins, without asking any model", async () => {
  const it = begin(), models = (await it.call("models.list", {})).items
  expect(models.map(({ id, usable }) => [id, usable])).toEqual([["claude-code/sonnet", true], ["claude-code/opus", true], ["claude-code/haiku", true], ["codex", false]])
  expect(models.at(-1)!.why).toBe("Nobody is signed in to Codex.")
  expect((await it.call("models.list", { usable: true, provider: "codex" })).items).toEqual([])
  expect((await it.call("accounts.list", {})).items.map(({ program, state }) => [program, state])).toEqual([["claude-code", "ok"], ["codex", "signed-out"]])
  expect((await it.call("providers.list", {})).items.map(({ name, speaks, state }) => [name, speaks, state])).toEqual([["claude-code", "program", "ok"], ["codex", "program", "signed-out"]])
  expect(await it.call("accounts.sign_in", { program: "codex" })).toMatchObject({ url: "https://auth.example.com/device", code: "ABCD-12345" })
  expect((await refused(it.call("accounts.sign_in", { program: "codex" }, { by: program }))).code).toBe("person-only")
  expect((await refused(it.call("accounts.sign_in", { program: "other" }))).code).toBe("not-found")
  // The code of a sign-in is nowhere but in the answer.
  expect(Bun.spawnSync(["grep", "-rlF", "ABCD-12345", it.home]).stdout.toString()).toBe("")
  // The model programs were only asked whether somebody is signed in.
  expect(existsSync(join(it.bin, "claude.asked"))).toBe(false)
})

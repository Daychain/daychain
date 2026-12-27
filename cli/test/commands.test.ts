// The one list of commands: names, examples, finding, slips and completion.

import { afterAll, describe, expect, test } from "bun:test"
import { chmodSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { serverCommands, commands as server } from "../../linux/src/commands"
import { all, commandName, isBuilt } from "../../api/operations"
import { everyCommand } from "../src/all"
import { type Command, commands } from "../src/commands"
import { complete, SHELLS } from "../src/completion"
import { FIRST, groupOf, once, search } from "../src/help"
import { notYet, unknown } from "../src/near"
import { readWords, wordsOf } from "../src/words"
import { at, folder } from "./help"
import { open } from "./screen"

const every = await everyCommand(async () => server), run = at(folder())
/** The words of a line, as a shell reads them. */
const words = (line: string): string[] => [...line.matchAll(/(?:"[^"]*"|'[^']*'|\\'|[^\s'"\\])+/g)].map(([word]) => word.replace(/"([^"]*)"|'([^']*)'|\\(')/g, (_, double?: string, single?: string, one?: string) => double ?? single ?? one ?? ""))

describe("the list", () => {
  test("no name is there twice, also not among the short ones", () => {
    const names = [...every.flatMap(({ name, short }) => (short ? [name, short] : [name])), "help", "list", "serve", "engine", "token", "pair", "bridge", "inside"]
    expect(names.filter((name, index) => names.indexOf(name) !== index)).toEqual([])
    expect(every.length).toBeGreaterThan(170)
    expect(server.length).toBe(serverCommands.length)
  })
  test("every command has a sentence and an example that can be typed like that", () => {
    const wrong: string[] = []
    for (const command of every) {
      if (command.about.length < 10 || command.about.endsWith(".")) wrong.push(`${command.name}: ${command.about}`)
      if (!command.examples?.length) wrong.push(`${command.name} has no example`)
      for (const example of command.examples ?? []) {
        // What stands after "&&" or ">" is another program's.
        const typed = words(example.split(/ (?:&&|\||>|<) /)[0]!), from = typed.findIndex(word => word === "daychain" || word.endsWith("/daychain"))
        if (from < 0 || ![command.name, command.short].includes(wordsOf(typed.slice(from + 1))[0])) { wrong.push(`${command.name}: ${example}`); continue }
        try { readWords(command, typed.slice(from + 1)) } catch (error) { wrong.push(`${example}: ${(error as Error).message}`) }
      }
    }
    expect(wrong).toEqual([])
  })
  test("the daily ones come first, everything else by its group, and nothing is left out", async () => {
    const { out } = await run("list"), lines = out.split("\n"), { data } = await run("list", "--json")
    const groups = lines.slice(lines.findIndex(line => line.includes("Everything else"))), daily = lines.slice(lines.findIndex(line => line.includes("Every day")) + 1).map(line => line.trim().split(" ")[0])
    expect(daily.slice(0, FIRST.length)).toEqual(FIRST)
    // What a running factory and this folder both can stands there under one name.
    expect(groups.find(line => line.startsWith("    imports ")) ?? "").not.toContain("add"); expect((await run("list", "imports")).out).toContain("imports:add")
    for (const { name, short } of once(await everyCommand())) {
      const line = groupOf({ name }) ? groups.find(line => line.startsWith(`    ${groupOf({ name })} `)) : lines.find(line => line.startsWith(`    ${short ?? name}`))
      expect([name, line?.includes(groupOf({ name }) ? name.split(":")[1]! : short ?? name)]).toEqual([name, true])
    }
    expect(data.commands.map((it: Command) => it.name)).toEqual((await everyCommand()).map(it => it.name))
    expect(data.exitCodes).toContainEqual({ code: 3, name: "needsYes", means: "A person has to say yes first" })
  })
  test("a group, a short name and words of one's own", async () => {
    expect((await run("list", "goals")).out).toContain("goals:create <title>")
    expect((await run("help", "goals")).out).toBe((await run("list", "goals")).out)
    expect((await run("list", "goals", "--json")).data.commands.map((it: Command) => it.name)).toEqual(expect.arrayContaining(["goals:list", "goals:create"]))
    expect(await run("list", "nothing")).toMatchObject({ code: 2, err: expect.stringContaining("no group") })
    const short = await run("help", "goal"), long = await run("help", "goals:create")
    expect([short.code, short.out]).toEqual([0, long.out])
    expect(short.out).toContain("Use daychain wait with the goal's id"); expect(short.out).toContain("The same as daychain goals:create"); expect(short.out).toContain("Example")
    // A folder says nothing about a factory that runs.
    expect(short.out).not.toContain("--factory"); expect((await run("help", "check")).out).toContain("--factory <folder>")
    expect((await run("help", "money", "spent")).out).toContain("spending:get")
    expect((await run("help", "try", "again")).out).toContain("tasks:retry")
    const found = (text: string) => search(every, text.split(" ")).map(it => it.name)
    expect(found("claude code")).toContain("connect"); expect(found("backup")).toContain("server:backup"); expect(found("zzzz")).toEqual([])
    expect(await run("help", "zzzz")).toMatchObject({ code: 2, out: "" })
  })
})

describe("mistyped", () => {
  const meant = (...typed: string[]): string => unknown(every, typed[0]!, typed.slice(1)).next
  test("something that is planned is said to be not built yet, without file names", async () => {
    for (const [name, it] of all) if (!isBuilt(it) && it.except.command === undefined) expect([name, /^[A-Z][^/{}]*\.$/.test(notYet(commandName(name)) ?? "")]).toEqual([name, true])
    expect([notYet("goals:create"), notYet("nonsense")]).toEqual([null, null])
    const planned = all.find(([, it]) => !isBuilt(it) && it.except.command === undefined)
    if (planned) expect(await run(commandName(planned[0]))).toMatchObject({ code: 1, err: expect.stringContaining("is not built yet.") })
  })
  test("never leads to a command that takes something away", () => {
    for (const typed of ["goals:chancel", "goals:cancl", "projects:remov", "peopl:remove", "tokens:revok", "dwn"]) expect([typed, /(?:mean|it:) .*(?:cancel|remove|revoke|down)/.test(meant(typed))]).toEqual([typed, false])
  })
  test("several codes behind confirm are one answer, and other commands count their words", () => {
    const confirm = every.find(command => command.short === "confirm")!, status = every.find(command => command.short === "status")!
    expect(readWords(confirm, ["confirm", "K7QM", "AB2D"]).args).toEqual(["K7QM", "AB2D"])
    expect(() => readWords(status, ["status", "a", "b"])).toThrow("does not take")
  })
  test("a slip, a space for a colon, a group, and a word for what one wants to do", () => {
    expect(meant("statsu")).toBe("Did you mean status? daychain list shows every command.")
    expect(meant("gaol", "x")).toStartWith("Did you mean goal?")
    expect(meant("goals:creat")).toStartWith("Did you mean goals:create?")
    expect(meant("goals", "create", "x")).toStartWith("Did you mean daychain goals:create?")
    expect(meant("server", "backup")).toStartWith("Did you mean daychain server:backup?")
    expect(meant("goals")).toMatch(/^There are goals:list, goals:get, goals:create/)
    expect(meant("spend")).toContain("spending:get")
    expect(meant("undo")).toMatch(/about it: |Did you mean/)
    expect(meant("qqqqqqqq")).toBe("daychain list shows every command.")
  })
  test("options before the command, and what comes after --", () => {
    expect(wordsOf(["--at", "garden", "status", "--json"])).toEqual(["status"])
    expect(wordsOf(["--factory", "../shop", "check"])).toEqual(["check"])
    const goal = every.find(it => it.short === "goal")!
    expect(readWords(goal, ["goal", "--at", "garden", "--", "--no more dashes"])).toMatchObject({ args: ["--no more dashes"], options: { at: "garden" } })
  })
  test("--factory at a command for a running factory says which option was meant", async () => {
    expect(await run("status", "--factory", "garden")).toMatchObject({ code: 2, err: expect.stringContaining('daychain status --at "garden"') })
  })
})

describe("completion", () => {
  const names = { factories: async () => ["home", "garden"], programs: async () => [{ id: "claude-code", name: "Claude Code" }, { id: "codex", name: "Codex" }] }
  const fits = async (...typed: string[]) => (await complete(typed, { commands: every, ...names })).map(([value]) => value)
  test("commands, options, choices, factories, programs and groups", async () => {
    expect(await fits("goals:c")).toEqual(["goals:create", "goals:change", "goals:cancel"])
    expect(await fits("--at", "g")).toEqual(["garden"])
    expect(await fits("--at", "garden", "statu")).toEqual(["status", "statusline"])
    expect(await fits("goal", "x", "--bud")).toEqual(["--budget-usd"])
    expect(await fits("goal", "x", "--at", "g")).toEqual(["garden"])
    expect(await fits("goal", "x", "--fac")).toEqual([]); expect(await fits("check", "--fac")).toEqual(["--factory"])
    expect(await fits("wait", "G12", "--until", "needs")).toEqual(["needs-you-or-done", "needs-you"])
    expect(await fits("connect", "")).toEqual(["claude-code", "codex"]); expect(await fits("connect", "codex", "")).toEqual([])
    expect(await fits("completion", "")).toEqual([...SHELLS])
    expect(await fits("goal", "x", "--wait", "--wa")).toEqual([])
    expect(await fits("help", "tasks:r")).toEqual(["tasks:retry"]); expect(await fits("list", "goa")).toEqual(["goals"])
    expect(await fits("server:ba")).toEqual(["server:backup"]); expect(await fits("nothing", "")).toEqual([])
  })
  test("a script for each shell, that its own shell can read", async () => {
    for (const shell of SHELLS) {
      const { out, code } = await run("completion", shell), own = Bun.which(shell)
      expect([shell, code, out.length > 200]).toEqual([shell, 0, true])
      if (own) expect([shell, Bun.spawnSync([own, "-n"], { stdin: Buffer.from(out), env: { PATH: "/usr/bin:/bin" } }).exitCode]).toEqual([shell, 0])
    }
    expect(await run("completion", "tcsh")).toMatchObject({ code: 2, err: expect.stringContaining("no completion") })
  })

  const box = folder(), main = join(import.meta.dir, "../src/main.ts"), screens: { hangUp(): void }[] = []
  writeFileSync(join(box, "daychain"), `#!/bin/sh\nexec "${process.execPath}" "${main}" "$@"\n`); chmodSync(join(box, "daychain"), 0o755)
  afterAll(() => { for (const screen of screens) screen.hangUp() })
  const env = { HOME: box, PATH: `${box}:/usr/bin:/bin`, PS1: "$ ", TERM: "xterm" }
  test.each([
    ["zsh", ["/bin/zsh", "-f", "-i"], "autoload -Uz compinit && compinit -D; source <(daychain completion zsh); PS1='$ '; echo rea''dy\r"],
    ["bash", ["/bin/bash", "--norc", "--noprofile", "-i"], "eval \"$(daychain completion bash)\"; echo rea''dy\r"],
  ])("in a real %s, with the tab key", async (_name, command, begin) => {
    if (!Bun.which(command[0]!)) return
    const screen = open(command, { cwd: box, env, columns: 100 })
    screens.push(screen)
    screen.type(begin); await screen.see("ready")
    screen.type("daychain goals:cre\t"); await screen.see("daychain goals:create")
    screen.type("--budg\t"); await screen.see(/daychain goals:create[^-]+--budget-usd/)
    screen.type("\x15daychain import:upd\t"); await screen.see("daychain import:update")
  }, 30_000)
})
test("the own commands are a list of their own, for those who only need that", () => expect(commands.every(({ name }) => !["goals:create", "status"].includes(name))).toBe(true))

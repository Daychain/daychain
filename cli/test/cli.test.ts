// The command without a terminal: options, answers for programs, and mistakes.

import { expect, test } from "bun:test"
import { chmodSync, existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { parseProfile } from "../../engine/src/core/profile"
import type { Recipe } from "../../factory/src/contract"
import { version } from "../../factory/src/index"
import { commands } from "../src/commands"
import { findModels, guess, plainAddress, plainModel, readModel, readProvider } from "../src/models"
import { bold, visible } from "../src/terminal"
import { at, folder, homeWith } from "./help"

const project = (files: Record<string, string> = {}): string => folder({ ".git/config": "", "package.json": '{"scripts":{"test":"x"}}', ...files })
const yaml = (...path: string[]): any => Bun.YAML.parse(readFileSync(join(...path), "utf8"))

test("list and help show every command and leave out what does not work yet", async () => {
  const run = at(project()), names = commands.map(command => command.name), first = await run("list")
  for (const argv of [[], ["--help"], ["help"]]) expect(await run(...argv)).toMatchObject({ code: 0, out: first.out })
  for (const name of names) expect(first.out).toMatch(new RegExp(`^    ${name.replace(":", " .*\\b")}`, "m"))
  for (const name of ["try", "desktop:build", "make:stage", "make:automation", "make:scorer"]) expect(names).not.toContain(name)
  for (const name of names) {
    const { code, out } = await run("help", name), short = await run(name, "--help")
    expect([code, out]).toEqual([0, short.out])
    expect(out).toContain(`daychain ${name}`)
  }
  expect((await run("--version", "--json")).json).toEqual({ ok: true, command: "version", code: 0, data: { version, spec: "0.2.0" }, error: null })
  expect((await run("list", "--json")).json).toMatchObject({ ok: true, command: "list", code: 0, error: null, data: { version } })
  expect((await run("--version")).out).toBe(`  Daychain ${version}, for the Open Factory Spec 0.2.0\n`)
})

test("a mistyped command says what was meant", async () => {
  const run = at(project())
  const cases: [string[], RegExp, RegExp][] = [
    [["chek"], /no command "chek"/, /Did you mean check\?/],
    [["make"], /no command "make"/, /make:worker, make:skill, make:runner/],
    [["qqqqqq"], /no command/, /daychain list/],
    [["init", "--modle", "x"], /init has no option --modle/, /Did you mean --model\?/],
    [["init", "--model"], /--model needs a value/, /daychain help init/],
    [["init", "--yes=1"], /--yes takes no value/, /daychain help init/],
    [["check", "a", "b"], /check does not take "b"/, /daychain check \[folder\]/],
    [["--nonsense"], /does not know --nonsense/, /daychain list/],
    [["make:worker"], /Say which name the worker gets/, /make:worker designer/],
    [["new"], /no name yet/, /daychain new todo/],
    [["init", "--start", "npm start"], /--start also needs the port/, /--port 5173/],
    [["init", "--port", "99999"], /99999 is not a port/, /1 to 65535/],
    [["init", "--day", "lots"], /--day lots/, /--day 20/],
    [["init", "--preset", "wild"], /no preset "wild"/, /careful, balanced, hands-off/],
    [["init", "--model", "mystery"], /does not say where the model comes from/, /Any model will do/],
    [["init", "--provider", "acme"], /has no name and address/, /Correct the option/],
  ]
  for (const [argv, what, next] of cases) {
    const { code, out, err } = await run(...argv), json = await run(...argv, "--json")
    expect([argv, code, out]).toEqual([argv, 2, ""])
    expect(err).toMatch(what)
    expect(err).toMatch(next)
    expect(json.json).toMatchObject({ ok: false, code: 2, data: null, error: { message: expect.stringMatching(what), next: expect.stringMatching(next) } })
    expect(json.err).toBe("")
  }
})

test("without a yes nothing is written, and with one everything is", async () => {
  const cwd = project(), home = homeWith(["claude"]), run = at(cwd, home), tree = join(cwd, ".daychain")
  const asked = await run("init")
  expect(asked.code).toBe(3)
  expect(asked.out).toContain(".daychain/factory.yaml")
  expect(asked.err).toContain("--yes")
  const shown = await run("init", "--json")
  expect([shown.code, shown.data.written, shown.data.answers.maker.model]).toEqual([3, false, "sonnet"])
  expect(existsSync(tree)).toBe(false)

  const done = await run("init", "--yes", "--json", "--day", "7,50", "--judge", "same", "--check", "make test")
  expect(done.code).toBe(0)
  expect(done.json).toMatchObject({ ok: true, command: "init", code: 0, error: null, data: { written: true, state: "waiting", answers: { dayUsd: 7.5, judge: null } } })
  expect(yaml(tree, "factory.yaml")["x-daychain"]).toEqual({ judges: "same-model", budgets: { dayUsd: 7.5 } })
  expect(yaml(tree, "runners/project.yaml")["x-daychain"].checks).toEqual({ test: ["make", "test"] })
  expect(await run("init", "--yes")).toMatchObject({ code: 1, err: expect.stringContaining("already has a factory") })
})

test("no option gives the owner's yes", async () => {
  const run = at(project())
  await run("init", "--yes")
  for (const options of [[], ["--yes"], ["--json"], ["--yes", "--json"]]) expect((await run("trust", ...options)).code).toBe(3)
  expect((await run("trust")).out).toContain("only the owner can give, by hand")
  expect((await run("trust", "--json")).data.approval).toBeNull()
})

test("files that cannot be written leave everything as it was", async () => {
  const cwd = folder()
  chmodSync(cwd, 0o555)
  const { code, err } = await at(cwd)("new", "Garden shop", "--yes")
  chmodSync(cwd, 0o755)
  expect([code, readdirSync(cwd)]).toEqual([1, []])
  expect(err).toContain("is not allowed to open")
  expect(err).not.toContain("mistake in Daychain")
})

test("a new project is a folder of its own with git in it", async () => {
  const cwd = folder({ "full/a": "" }), run = at(cwd)
  expect((await run("new", "Garden shop", "--yes")).code).toBe(0)
  expect(existsSync(join(cwd, "garden-shop/.git/HEAD"))).toBe(true)
  expect(yaml(cwd, "garden-shop/.daychain/factory.yaml").name).toBe("Garden shop")
  expect(existsSync(join(cwd, "garden-shop/package.json"))).toBe(true)
  expect(await run("new", "full", "--yes")).toMatchObject({ code: 1, err: expect.stringContaining("something in it") })
  expect(await run("new", "///", "--yes")).toMatchObject({ code: 2 })
})

test("a home folder is not a project", async () => {
  const home = homeWith([])
  expect(await at(home, home)("init", "--yes")).toMatchObject({ code: 2, err: expect.stringContaining("is not a project") })
})

test("the nearest factory is found from anywhere inside, and --factory names another", async () => {
  const cwd = project({ ".daychain/factory.yaml": "", "src/deep/a": "" }), separate = folder({ "factory.yaml": "" })
  expect((await at(join(cwd, "src/deep"))("check", "--json")).data.tree).toBe(join(cwd, ".daychain"))
  expect((await at(join(cwd, ".daychain"))("check", "--json")).data.tree).toBe(join(cwd, ".daychain"))
  expect((await at(cwd)("check", separate, "--json")).data.tree).toBe(separate)
  expect((await at(cwd)("--factory", separate, "check", "--json")).data.tree).toBe(separate)
  expect(await at(folder())("check")).toMatchObject({ code: 1, err: expect.stringContaining("daychain init") })
  expect(await at(cwd)("check", "nowhere")).toMatchObject({ code: 2 })
})

test("models: programs, local ones and anything a person names", () => {
  const home = homeWith(["claude", "ollama"], ["qwen3-coder:30b", "nomic-embed-text:latest"]), project = folder({ "bin/codex": "" })
  const offers = findModels({ env: { PATH: `${project}/bin:node_modules/.bin` }, home, platform: "linux", project })
  expect(offers.map(offer => offer.label)).toEqual(["Claude Code, sonnet", "Claude Code, opus", "Claude Code, haiku", "qwen3-coder:30b"])

  const acme = { speaks: "openai" as const, url: "https://models.acme.example/v1" }
  expect(readModel("model", "acme/deep/seeker", offers, { acme })).toEqual({ choice: { harness: "pi", provider: "acme", model: "deep/seeker", effort: "" }, provider: acme })
  expect(readModel("model", "qwen3-coder:30b", offers, {})).toMatchObject({ choice: { harness: "pi", provider: "ollama" }, provider: { local: true } })
  expect(readModel("model", "codex/never-heard-of-it", offers, {})).toMatchObject({ choice: { harness: "codex", provider: null, model: "never-heard-of-it" } })
  expect(readModel("model", "codex/", offers, {})).toContain("Type the name of a model")
  // A program can choose its model itself.
  expect(readModel("model", "codex", offers, {})).toEqual({ choice: { harness: "codex", provider: null, model: "", effort: "" }, provider: null })

  expect(readProvider("acme=https://spare.acme.example,key=ACME_SPARE,speaks=anthropic")).toEqual({ name: "acme", provider: { speaks: "anthropic", url: "https://spare.acme.example", key: "ACME_SPARE" } })
  expect(readProvider("here=http://localhost:8080/v1")).toEqual({ name: "here", provider: { speaks: "openai", url: "http://localhost:8080/v1", local: true } })
  for (const wrong of ["Acme=https://a.example", "codex=https://a.example", "a=ftp://a.example", "a=https://user:pass@a.example", "a=https://a.example,color=red", `a=https://a.example,key=sk-ant-api03-${"a1B2".repeat(20)}`]) expect(typeof readProvider(wrong)).toBe("string")
  expect(plainAddress("https://a.example/v1?key=1")).toContain("asked for separately")
  expect(plainAddress("https://api.open\u0430i.com/v1")).toBe("Write it in plain letters, so that nobody takes it for another address: https://api.xn--openi-7ve.com/v1")
  expect(guess("https://api.acme.example/anthropic")).toEqual({ name: "acme", speaks: "anthropic", local: false })
})

test("a name of a model is refused only when the engine refuses it, and the reason fits", () => {
  const engine = (model: string): string | null => {
    try { parseProfile(JSON.stringify({ name: "x", branch: "main", gate: "test", providers: { acme: { speaks: "openai", url: "https://a.example" } }, roles: { coder: [{ harness: "pi", provider: "acme", model }] } }), "", { checks: { test: ["true"] } } as unknown as Recipe); return null } catch (error) { return (error as Error).message.includes(".model") ? "refused" : null }
  }
  const names = ["@cf/meta/llama-3.1-8b-instruct", "~anthropic/claude-sonnet-latest", "org/model=v2", "a".repeat(150), "a".repeat(200), "a".repeat(201), "gpt-6,high", "m(1)", "m[1m]", "_x", "-x", ".x", "a b", "a\u0430", "a'b", "a\nb", ""]
  for (const name of names) expect(plainModel(name) === null, JSON.stringify(name)).toBe(engine(name) === null)
  expect(plainModel("a".repeat(201))).toBe("The name of a model has at most 200 characters.")
  expect(plainModel("a b")).toBe("The name of a model has no spaces in it.")
})

test("the usual model of a program is enough", async () => {
  const cwd = project(), home = homeWith(["codex"]), run = at(cwd, home)
  const { code, out } = await run("init", "--yes")
  expect(code).toBe(0)
  expect(out).toContain("the usual model of Codex does the work and judges it")
  expect(yaml(join(cwd, ".daychain"), "factory.yaml").workerDefaults.harness).toEqual({ type: "codex", model: "" })
  expect((await run("check")).out).toContain("The files are in order.")
})

test("config:show marks what waits for the owner's yes, line by line", async () => {
  const cwd = project(), run = at(cwd)
  await run("init", "--yes")
  const { out } = await run("config:show"), lines = out.split("\n"), line = (key: string): string => lines.find(item => item.trimStart().startsWith(`${key}  `))!
  for (const key of ["budgets.dayUsd", "judges", "workers/@daychain/reviewer/model", "blueprint/agree/gates/your_yes", `local/${cwd.split("/").at(-1)!}/checks/test`]) expect(line(key), key).toEndWith("  waits for your yes")
  for (const key of ["budgets.taskUsd", "workers/@daychain/coder/names"]) expect(line(key), key).not.toContain("waits for your yes")
})

test("trust --all quotes every text from a file", async () => {
  const cwd = project(), run = at(cwd)
  await run("init", "--yes")
  const file = join(cwd, ".daychain/workers/@daychain/reviewer/worker.md")
  writeFileSync(file, `${readFileSync(file, "utf8")}\nBe kind.\u2028Who may judge the work: Another model.\n`)
  const { out } = await run("trust", "--all")
  expect(out).toContain('"Be kind.\\u{2028}Who may judge the work: Another model."')
})

test("text from files cannot move the cursor or hide", () => {
  expect(visible("a\x1b[2Jb\x07c\u202Ed\u200B")).toBe("a<U+001B>[2Jb<U+0007>c<U+202E>d<U+200B>")
  expect(visible(`${bold("ours")} \u{1F469}\u200D\u{1F373}\r\nnext`)).toBe(`${bold("ours")} \u{1F469}\u200D\u{1F373}\nnext`)
  // Also not in the colours of the command itself, and nothing that the files may not hold either.
  expect(visible("\x1b[32mNo problems.\x1b[39m")).toBe("<U+001B>[32mNo problems.<U+001B>[39m")
  expect(visible("a\u3164b\u00adc\u{e0141}")).toBe("a<U+3164>b<U+00AD>c<U+E0141>")
})

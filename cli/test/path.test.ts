// `path:add` and `path:remove` in a home that is thrown away.

import { expect, test } from "bun:test"
import { chmodSync, existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { run as command } from "../src/cli"
import { folder } from "./help"

function person(shell = "/bin/zsh", files: Record<string, string> = {}) {
  const home = folder(files), app = folder({ "Contents/MacOS/daychaind": "#!/bin/sh\necho started\n" }), program = join(app, "Contents/MacOS/daychaind")
  chmodSync(program, 0o755)
  const run = async (words: string[], o: { path?: string; program?: string; shell?: string } = {}) => {
    let out = "", err = ""
    const stream = (write: (text: string) => void) => ({ write, isTTY: false, on() {} }) as never
    const code = await command([...words], { cwd: home, env: { HOME: home, SHELL: o.shell ?? shell, TERM: "xterm", PATH: o.path ?? "/usr/bin:/bin", DAYCHAIN_COMMAND: o.program ?? program }, stdin: { isTTY: false } as never, stdout: stream(text => (out += text)), stderr: stream(text => (err += text)) })
    return { code, out, err, get data() { return JSON.parse(out).data } }
  }
  return { home, program, run, link: join(home, ".local/bin/daychain") }
}

test("nothing before a yes, then a link and one line, and all of it back", async () => {
  const { home, program, run, link } = person("/bin/zsh", { ".zshrc": "alias ll='ls -l'" }), settings = join(home, ".zshrc")
  const shown = await run(["path:add"])
  expect([shown.code, shown.out, shown.err]).toEqual([3, expect.stringContaining('export PATH="$HOME/.local/bin:$PATH"'), expect.stringContaining("--yes")])
  expect((await run(["path:add", "--json"])).data).toMatchObject({ link, changed: false })
  expect([existsSync(join(home, ".local")), readFileSync(settings, "utf8")]).toEqual([false, "alias ll='ls -l'"])

  expect((await run(["path:add", "--yes"])).code).toBe(0)
  expect(realpathSync(link)).toBe(realpathSync(program))
  // What a new terminal makes of it.
  const typed = Bun.spawnSync(["/bin/zsh", "-i", "-c", "daychain"], { env: { HOME: home, PATH: "/usr/bin:/bin" } })
  if (Bun.which("/bin/zsh")) expect(typed.stdout.toString()).toBe("started\n")
  const after = readFileSync(settings, "utf8")
  expect(after).toStartWith("alias ll='ls -l'\n\n# Written by daychain path:add.")
  expect((await run(["path:add", "--yes", "--json"])).data).toMatchObject({ changed: false })
  expect(readFileSync(settings, "utf8")).toBe(after)

  expect((await run(["path:remove", "--yes"])).code).toBe(0)
  expect([existsSync(link), readFileSync(settings, "utf8"), existsSync(program)]).toEqual([false, "alias ll='ls -l'\n", true])
  expect((await run(["path:remove", "--yes", "--json"])).data).toMatchObject({ changed: false })
})

test("a folder of one's own that the terminals know needs no line", async () => {
  const { home, run, program } = person()
  mkdirSync(join(home, "bin"))
  expect((await run(["path:add", "--yes", "--json"], { path: `${home}/bin:/usr/bin:/bin` })).data).toMatchObject({ link: join(home, "bin/daychain"), settings: null, changed: true })
  expect([existsSync(join(home, ".zshrc")), realpathSync(join(home, "bin/daychain"))]).toEqual([false, realpathSync(program)])
})

test("with a home that is not this person's own, nothing outside it is used", async () => {
  const { home, link, program } = person(), main = join(import.meta.dir, "../src/main.ts")
  // Only looked at: if this ever fails, nothing was written. Without TERM it asks the shell, as when the app starts it.
  for (const more of [{ TERM: "xterm" }, {}]) {
    const child = Bun.spawnSync([process.execPath, main, "path:add", "--json"], { cwd: home, env: { HOME: home, SHELL: "/bin/zsh", PATH: "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin", DAYCHAIN_COMMAND: program, ...more } as Record<string, string>, stderr: "ignore" })
    expect(JSON.parse(child.stdout.toString())).toMatchObject({ code: 3, data: { link, changed: false } })
  }
})

test("a shell whose settings hang holds nothing up for long", () => {
  // As one that waits for a disk or for an answer of macOS: a shell with somebody in front of it takes no notice of a polite end.
  const { home, link, program } = person(), slow = join(folder({ zsh: "#!/bin/bash\ntrap '' TERM\n/bin/sleep 30 &\nwait\n" }), "zsh"), began = performance.now()
  chmodSync(slow, 0o755)
  const child = Bun.spawnSync([process.execPath, join(import.meta.dir, "../src/main.ts"), "path:add", "--json"], { cwd: home, env: { HOME: home, SHELL: slow, PATH: "/usr/bin:/bin", DAYCHAIN_COMMAND: program }, stderr: "ignore", timeout: 20_000, killSignal: "SIGKILL" })
  expect(JSON.parse(child.stdout.toString() || "null")).toMatchObject({ code: 3, data: { link, changed: false } })
  expect(performance.now() - began).toBeLessThan(15_000)
}, 30_000)

test("an older place of ours is followed, and what is not ours stays", async () => {
  const { home, run, program, link } = person(), path = `${home}/.local/bin:/usr/bin:/bin`
  mkdirSync(join(home, ".local/bin"), { recursive: true })
  symlinkSync("/Applications/Older.app/Contents/MacOS/daychaind", link)
  expect((await run(["path:add", "--yes"], { path })).out).toContain("gets another target")
  expect(realpathSync(link)).toBe(realpathSync(program))
  await run(["path:remove", "--yes"], { path })
  for (const put of [() => writeFileSync(link, "mine"), () => symlinkSync("/usr/bin/true", link)]) {
    put()
    const { code, err } = await run(["path:add", "--yes"], { path }), { data } = await run(["path:remove", "--yes", "--json"], { path })
    expect([code, err, data.changed, lstatSync(link, { throwIfNoEntry: false }) !== undefined]).toEqual([1, expect.stringContaining("another daychain"), false, true])
    await Bun.file(link).delete()
  }
})

test("the line stays when other programs live from it", async () => {
  const { home, run } = person("/bin/bash")
  await run(["path:add", "--yes"])
  writeFileSync(join(home, ".local/bin/other"), "")
  const file = join(home, process.platform === "darwin" ? ".bash_profile" : ".bashrc"), before = readFileSync(file, "utf8")
  expect((await run(["path:remove", "--yes"])).out).toContain("stays, because there are other programs")
  expect(readFileSync(file, "utf8")).toBe(before)
})

test("a shell that is not known gets a sentence, and an app that has no place yet is not linked", async () => {
  const { home, run } = person("/opt/nu")
  expect((await run(["path:add", "--yes"])).out).toContain(`add ${home}/.local/bin to the folders`)
  const hidden = folder({ "AppTranslocation/1/daychaind": "" })
  expect(await run(["path:add", "--yes"], { program: join(hidden, "AppTranslocation/1/daychaind") })).toMatchObject({ code: 1, err: expect.stringContaining("Applications folder") })
})

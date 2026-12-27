import { expect, test } from "bun:test"
import { at, folder } from "./help"

// The factory finds a key in a file, and shows of a tool server only its name. This is the proof that no command goes around that.
test("a key that somebody wrote into a file is in nothing that a command says", async () => {
  const servers = (header: string) => `{ tickets: { url: "https://mcp.example.org/?ref=made-up-1", headers: { ${header}: "made-up-2-and-long" } }, files: { command: npx, args: ["-y", made-up-3], env: { FILES_REF: made-up-4 } } }`
  for (const [header, taken] of [["X-Ref", true], ["Authorization", false]] as const) {
    const cwd = folder({ ".git/config": "", "package.json": '{"scripts":{"test":"x"}}' }), run = at(cwd)
    await run("init", "--yes")
    const file = `${cwd}/.daychain/factory.yaml`, text = await Bun.file(file).text()
    await Bun.write(file, `${text.replace("workerDefaults:\n", `workerDefaults:\n  mcpServers: ${servers(header)}\n`)}mcpServers: ${servers(header)}\n`)
    for (const words of [["config:show"], ["config:show", "mcpServers"], ["config:show", "--json"], ["check"], ["check", "--json"], ["trust"], ["trust", "--all", "--json"], ["upgrade", "--json"]]) {
      const { code, out, err } = await run(...words)
      expect([words, `${out}${err}`.match(/made-up-\d/g), code !== 1]).toEqual([words, null, taken])
    }
  }
})

// Somebody's settings are changed in one place, and everything else stays byte for byte.

import { describe, expect, test } from "bun:test"
import { chmodSync, existsSync, linkSync, lstatSync, mkdirSync, readFileSync, statSync, symlinkSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { jsonAt, putBlock, putJson, readSettings, spliceOf, staysIn, takeBlock, takeJson, unsplice, writeSettings } from "../src/connect/files"
import { throwaway } from "./help"

const server = { command: "/opt/daychain", args: ["mcp", "--as", "zed"] }, at = ["mcpServers", "daychain"]
/** Without comments and commas at the end, to compare with what a plain reader makes of it. */
const parsed = (text: string): any => { const value = jsonAt(text, [], "f"); return value }
const files: Record<string, string> = {
  "nothing in it": "{}\n", "an empty file": "", "a blank file": "\n\n", "on one line": '{"a":1}', "on one line, with spaces": '{ "a": 1 }\n', "the place is there, empty": '{\n  "mcpServers": {}\n}\n',
  "others in it": '{\n  "mcpServers": {\n    "other": { "command": "x", "env": { "KEY": "secret" } }\n  }\n}\n',
  "four spaces": '{\n    "z": 1,\n    "mcpServers": {\n        "other": {\n            "command": "x"\n        }\n    },\n    "a": [1, 2]\n}\n', "tabs": '{\n\t"z": 1\n}\n',
  "comments": '// mine\n{\n  // the theme\n  "theme": "dark", // at night\n  /* long\n     one */\n  "mcpServers": {\n    // nothing yet\n  }\n}\n',
  "a comma at the end": '{\n  "a": 1,\n  "mcpServers": {\n    "other": {\n      "command": "x",\n    },\n  },\n}\n', "a comment behind the last one": '{\n  "a": 1 // one\n}\n', "a comma on the next line": '{\n  "a": 1\n  , // odd\n}\n',
  "windows": '{\r\n  "a": 1,\r\n  "b": 2\r\n}\r\n', "a mark at the beginning": '\uFEFF{\n  "a": 1\n}\n', "no end of line": '{\n  "a": 1\n}', "signs in texts": '{\n  "a": "// no } comment, \\" {",\n  "b": "é \u{1F33F}"\n}\n', "the same name twice": '{\n  "mcpServers": { "old": {} },\n  "mcpServers": { "other": {} }\n}\n',
}
describe("one entry in a JSON file", () => {
  for (const [name, text] of Object.entries(files)) test(name, () => {
    const after = putJson(text, at, server, "f"), blank = text.replace(/^\uFEFF/, "").trim() === "", before = blank ? {} : parsed(text)
    expect(parsed(after)).toEqual({ ...before, mcpServers: { ...before.mcpServers, daychain: server } })
    // Nothing of what was there is gone, and nothing moved: taking the new part out gives the old file.
    expect(unsplice(after, spliceOf(text, after))).toBe(text)
    // Twice in a row changes nothing the second time.
    expect(putJson(after, at, server, "f")).toBe(after)
    if (text.includes("\r\n")) expect(after.replaceAll("\r\n", "")).not.toContain("\n")
    // Taken out by its name, for when somebody changed the file since: the others are all there.
    const taken = parsed(takeJson(after, at, "f"))
    expect(taken).toEqual({ ...before, mcpServers: { ...before.mcpServers } })
  })
  test("an older entry of ours is replaced where it stands", () => {
    const text = '{\n  "mcpServers": {\n    "daychain": { "command": "/old" }, // ours\n    "other": {}\n  }\n}\n', after = putJson(text, at, server, "f")
    expect(after).toContain("}, // ours\n    \"other\": {}")
    expect(parsed(after).mcpServers).toEqual({ daychain: server, other: {} })
  })
  test("taking it out from the beginning, the middle and the end", () => {
    for (const names of [["daychain", "b", "c"], ["a", "daychain", "c"], ["a", "b", "daychain"]]) for (const comma of ["", ","]) {
      const text = `{\n  "mcpServers": {\n${names.map(name => `    "${name}": {} // ${name}`).join(",\n").replace(/ (\/\/ \w+),/g, ", $1")}${comma && `\n    ,`}\n  }\n}\n`, left = takeJson(text, at, "f")
      expect(Object.keys(parsed(left).mcpServers)).toEqual(names.filter(name => name !== "daychain"))
      expect(left).not.toContain("daychain")
    }
    expect(takeJson('{"mcpServers":{"a":{},"daychain":{}}}', at, "f")).toBe('{"mcpServers":{"a":{}}}')
    expect(takeJson('{"mcpServers":{"daychain":{}, "a":{}}}', at, "f")).toBe('{"mcpServers":{"a":{}}}')
    expect(takeJson('{"x":1}', at, "f")).toBe('{"x":1}')
  })
  test("a broken file is never written, and the line of the mistake is named", () => {
    for (const [text, says] of [['{\n  "a": 1\n  "b": 2\n}', "Line 3"], ["{", "Line 1"], ['{"a": tru}', "A value was expected"], ["[]", "not an object"], ['"x"', "not an object"], ['{"mcpServers": []}', "mcpServers in f is not an object"], ['{"mcpServers": null}', "mcpServers in f is not an object"], ["{} {}", "after the end"], ['{"a": "x\n"}', "does not end"], ["{'a': 1}", "in quotes"], ["/* ", "does not end"], ["[".repeat(200), "nested"]] as const) expect(() => putJson(text, at, server, "f")).toThrow(says)
  })
  test("a name that means something to the language is only a name", () => {
    const after = putJson('{"__proto__": {"x": 1}}', at, server, "f")
    expect(Object.keys(parsed(after))).toEqual(["__proto__", "mcpServers"])
    expect(({} as { x?: number }).x).toBeUndefined()
  })
})

describe("a block at the end of a file", () => {
  const lines = ["[mcp_servers.daychain]", 'command = "x"']
  test("in and out again, byte for byte", () => {
    for (const text of ["", "a = 1\n", "a = 1", "[t]\r\na = 1\r\n", "\n"]) {
      const after = putBlock(text, ["[mcp_servers.daychain]", 'command = "x"'])
      expect(unsplice(after, spliceOf(text, after))).toBe(text)
      expect(putBlock(after, ["[mcp_servers.daychain]", 'command = "x"'])).toBe(after)
      expect((Bun.TOML.parse(after) as any).mcp_servers.daychain.command).toBe("x")
      expect((Bun.TOML.parse(takeBlock(`${after}\n[later]\nb = 2\n`, lines)) as any)).toEqual({ ...(Bun.TOML.parse(text) as object), later: { b: 2 } })
    }
  })
})

describe("a block that somebody wrote into", () => {
  const lines = ["[mcp_servers.daychain]", 'command = "x"', 'args = ["mcp"]'], whole = putBlock("a = 1\n", lines), into = (more: string): string => whole.replace("# daychain: end", `${more}# daychain: end`)
  test("what stands behind our lines stays, when it is taken out and when it is written anew", () => {
    const text = into('\n[mcp_servers.docs]\ncommand = "docs"\n')
    expect(Bun.TOML.parse(takeBlock(text, lines)) as object).toEqual({ a: 1, mcp_servers: { docs: { command: "docs" } } })
    expect(takeBlock(text, lines)).not.toContain("# daychain")
    expect(Bun.TOML.parse(putBlock(text, [lines[0]!, 'command = "new"', lines[2]!])) as object).toEqual({ a: 1, mcp_servers: { docs: { command: "docs" }, daychain: { command: "new", args: ["mcp"] } } })
  })
  test("our own lines changed, or lines that belong to them: nothing is taken", () => {
    for (const text of [whole.replace('"x"', '"theirs"'), into("startup_timeout_sec = 20\n"), into('# slow\nstartup_timeout_sec = 20\n'), into('[mcp_servers.daychain.env]\nA = "b"\n'), `${whole}\n[mcp_servers.daychain.env]\nA = "b"\n`, whole.replace("args =", "# args =")])
      expect(() => takeBlock(text, lines, "config.toml")).toThrow("Somebody changed the part of config.toml")
    expect(() => putBlock(whole.replace('command = "x"', 'url = "https://x"'), lines, "config.toml")).toThrow("Somebody changed the part of config.toml")
  })
})

describe("writing", () => {
  test("a link stays a link, and the rights of the file stay", () => {
    const { home, done } = throwaway()
    try {
      mkdirSync(join(home, "dotfiles"))
      const real = join(home, "dotfiles/settings.json"), file = join(home, "settings.json")
      writeFileSync(real, "{}\n"); chmodSync(real, 0o640); symlinkSync(real, file)
      writeSettings(file, "{}\n", '{"a":1}\n')
      expect([lstatSync(file).isSymbolicLink(), readFileSync(real, "utf8"), statSync(real).mode & 0o777]).toEqual([true, '{"a":1}\n', 0o640])
    } finally { done() }
  })
  test("a file that changed since it was shown is left alone, also one that was not there", () => {
    const { home, done } = throwaway()
    try {
      const file = join(home, "deep/in/settings.json")
      expect(writeSettings(file, null, "{}")).toEqual([join(home, "deep/in"), join(home, "deep")])
      writeFileSync(file, '{"theirs":1}')
      for (const before of ["{}", null]) expect(() => writeSettings(file, before, '{"ours":1}')).toThrow("was changed in the meantime")
      expect(readSettings(file)).toBe('{"theirs":1}')
    } finally { done() }
  })
  test("a file that somebody made read-only stays as it is, and one with two names stays one file", () => {
    const { home, done } = throwaway()
    try {
      const file = join(home, "settings.json"), other = join(home, "other.json")
      writeFileSync(file, "{}\n"); chmodSync(file, 0o444)
      expect(() => writeSettings(file, "{}\n", '{"a":1}\n')).toThrow("read-only")
      expect([readFileSync(file, "utf8"), statSync(file).mode & 0o777]).toEqual(["{}\n", 0o444])
      chmodSync(file, 0o600); linkSync(file, other)
      writeSettings(file, "{}\n", '{"a":1}\n')
      expect([readFileSync(other, "utf8"), statSync(file).ino === statSync(other).ino]).toEqual(['{"a":1}\n', true])
      writeSettings(file, '{"a":1}\n', "{}\n")
      expect(readFileSync(other, "utf8")).toBe("{}\n")
    } finally { done() }
  })
  test("the file of a project does not lead out of it", () => {
    const { home, done } = throwaway()
    try {
      const root = join(home, "shop"), mine = join(home, "mine.json"), file = join(root, ".mcp.json")
      mkdirSync(join(root, "in"), { recursive: true }); mkdirSync(join(home, "elsewhere")); writeFileSync(mine, "{}\n"); symlinkSync(mine, file); symlinkSync(join(home, "elsewhere"), join(root, ".codex")); writeFileSync(join(root, "in/real.json"), "{}\n"); symlinkSync(join(root, "in/real.json"), join(root, "good.json")); symlinkSync(join(root, "nothing"), join(root, "gone.json"))
      expect(() => writeSettings(file, "{}\n", '{"a":1}\n', root)).toThrow("leads out of this project")
      expect(() => writeSettings(join(root, ".codex/config.toml"), null, "a = 1\n", root)).toThrow("leads out of this project")
      expect(() => staysIn(join(root, "gone.json"), root)).toThrow("points to a file that is not there")
      expect([readFileSync(mine, "utf8"), existsSync(join(home, "elsewhere/config.toml"))]).toEqual(["{}\n", false])
      writeSettings(join(root, "good.json"), "{}\n", '{"a":1}\n', root)
      expect(readFileSync(join(root, "in/real.json"), "utf8")).toBe('{"a":1}\n')
    } finally { done() }
  })
  test("no text in UTF-8, and a link to nothing", () => {
    const { home, done } = throwaway()
    try {
      const file = join(home, "a.json"), link = join(home, "b.json")
      writeFileSync(file, Uint8Array.of(0x7b, 0xff, 0x7d)); symlinkSync(join(home, "gone"), link)
      expect(() => readSettings(file)).toThrow("not a text in UTF-8")
      expect(() => readSettings(link)).toThrow("points to a file that is not there")
      expect(readSettings(join(home, "c.json"))).toBeNull()
    } finally { done() }
  })
})

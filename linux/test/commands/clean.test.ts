import { expect, test } from "bun:test"
import { generateKeyPairSync } from "node:crypto"
import { withoutSecrets } from "../../src/commands/clean"

const clean = (line: string, known: string[] = []) => withoutSecrets(known, [line])[0]!
const base64 = (text: string) => Buffer.from(text).toString("base64")

// Made up, in the forms that providers and people use.
test("what has the form of a secret is not shown, and what stands around it is", () => {
  const forms = [
    `sk-${"a1".repeat(12)}`, `ghp_${"b2".repeat(12)}`, `github_pat_${"c3".repeat(12)}`, "Bearer abc.def", "api_key=abcdef123", "DB_PASSWORD=abcdef123", '"token": "abcdef123"', "AB3D-K7QM-2XWP",
    `Authorization: Basic ${base64("anna:made-up")}`, `Basic ${base64("anna:made-up")}`, "https://anna:made-up@build-01.example/x", "postgres://shop:made-up@db/shop", "https://build-01.example/back?code=madeup123&x=1",
    "MIIBVwIBADANBgkqhkiG9w0BAQEFAASCAT8wggE7AgEAAkEA",
  ]
  for (const bad of forms) {
    const said = clean(`before ${bad} after`)
    expect([bad, said.startsWith("before "), said.endsWith(" after"), said.includes("[hidden]")]).toEqual([bad, true, true, true])
    for (const part of ["a1a1", "b2b2", "c3c3", "abc.def", "abcdef", "K7QM", "made-up", "madeup", base64("anna:made-up"), "MIIBV"]) expect([bad, said.includes(part)]).toEqual([bad, false])
  }
})

test("ordinary lines stay as they are", () => {
  for (const line of [
    "Step t-12 of goal g-3 took 4.5 s in task-force-alpha", "Basic information about the shop", `Merged ${"0a1b2c3d4e".repeat(4)} into main`, "/var/lib/daychain/acme/live/projects/shop/src/components/Basket12/index",
    `sha256 ${"0f".repeat(32)} of the proof`, "It answers on https://build-01.example/ready", "3 tokens left, 2 secrets stored",
  ]) expect(clean(line)).toBe(line)
})

test("nothing that nobody sees helps a secret through, and it does not reach the terminal", () => {
  const known = "made-up-stored-value", hidden = ["\u200b", "\u2060", "\u00ad", "\u202e", "\ufeff", "\u0007", "\u{e0041}", "\x1b[31m"]
  for (const between of hidden) {
    expect(clean(`It said ${known.slice(0, 7)}${between}${known.slice(7)}.`, [known])).toBe("It said [hidden].")
    expect(clean(`code AB3D-${between}K7QM-2XWP`)).toBe("code [hidden]")
    expect(clean(`sk${between}_live_${"d4".repeat(12)}`)).toBe("[hidden]")
    expect(clean(`Next${between} line`)).toBe("Next line")
  }
  expect(clean("a\tb")).toBe("a  b")
})

test("a stored secret is known in the ways it is commonly written, and every line of a longer one", () => {
  const value = 'made up & "quoted" value'
  for (const spelled of [value, encodeURIComponent(value), JSON.stringify(value).slice(1, -1), base64(`x:${value}`)]) expect([spelled, clean(`It said ${spelled}`, [`${value}\n`])]).toEqual([spelled, expect.stringContaining("[hidden]")])
  expect(withoutSecrets(["first made-up part\nsecond made-up part\n"], ["The second made-up part came."])).toEqual(["The [hidden] came."])
})

test("a private key in the log is hidden line by line, also when only a part of it was asked for", () => {
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 1024 }), lines = privateKey.export({ type: "pkcs8", format: "pem" }).toString().trim().split("\n"), all = ["Loading the key", ...lines, "Loaded"]
  for (let from = 0; from < all.length; from++) for (const to of [all.length, from + 3]) {
    const said = withoutSecrets([], all.slice(from, to)).join("\n")
    expect([from, to, lines.slice(1, -1).filter(line => said.includes(line))]).toEqual([from, to, []])
  }
  expect(withoutSecrets([], all).filter(line => line.startsWith("Load"))).toEqual(["Loading the key", "Loaded"])
})

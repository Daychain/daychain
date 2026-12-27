// search.ts --make <file>        makes values, and puts the one that is kept elsewhere beside them
// search.ts <file> <folders...>  says where one of them is, in any of its forms; "nothing" when it is nowhere
import { randomBytes } from "node:crypto"
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { inFolder, inText, processes } from "../traces"

const [first, second, ...folders] = process.argv.slice(2) as [string, string]
if (first === "--make") {
  const madeUp = (): string => `mU+${randomBytes(9).toString("hex")}/"&<${randomBytes(6).toString("base64")}`, elsewhere = madeUp()
  writeFileSync(second, JSON.stringify({ key: madeUp(), second: madeUp(), password: `${madeUp()} 'ü`, app: madeUp(), elsewhere }))
  writeFileSync("/in/elsewhere", elsewhere, { mode: 0o644 })
} else {
  const values = JSON.parse(readFileSync(first, "utf8")) as Record<string, string>
  // The place outside the vault that a command reads. It stands for a password manager.
  const found = [second, ...folders].filter(existsSync).flatMap(folder => inFolder(folder, values).filter(name => !name.includes("live.elsewhere:")).map(name => `${folder}/${name}`))
  console.log([...found, ...inText(processes(), values).map(name => `a process: ${name}`)].join("\n") || "nothing")
}

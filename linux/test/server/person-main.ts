// One command on a stand-in server, for a person at a real terminal.
import { install } from "../../src/install"
import { invite } from "../../src/invite"
import { secret } from "../../src/secret"
import { context } from "./context"
import { finished, standIn } from "./stand-in"

const [root = "", name = "", ...args] = process.argv.slice(2), server = () => standIn(root)
const entry = { install: install(server, () => finished(root)), invite: invite(server), secret: secret(server) }[name]!
const { code } = await entry.run({
  ...context({ args }),
  terminal: { interactive: true, stdin: process.stdin, stdout: process.stdout, say: (text = "", indent = 2) => void process.stdout.write(`${" ".repeat(indent)}${text}\n`), complain: (text) => void process.stderr.write(`${text}\n`) },
})
process.exitCode = code ?? 0

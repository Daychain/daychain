import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import type { ReadStream, WriteStream } from "node:tty"
import { run } from "../src/cli"

/** Everything the tests make is in here. `clean.ts` takes it away after the last file. */
export const all = join(realpathSync(tmpdir()), `daychain-cli-${process.pid}`)

/** A folder of its own with these files, gone after the tests. */
export function folder(files: Record<string, string> = {}): string {
  mkdirSync(all, { recursive: true })
  const root = mkdtempSync(join(all, "p-"))
  write(root, files)
  return root
}
export function write(root: string, files: Record<string, string>): void {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }
}

/** A home folder in which these model programs and local models seem to be installed. None of them does anything. */
export function homeWith(programs: string[], ollama: string[] = []): string {
  const home = folder(Object.fromEntries([...programs.map(name => [`.local/bin/${name}`, "#!/bin/sh\necho started >> \"$HOME/started\"\n"]), ...ollama.map(name => [`.ollama/models/manifests/registry.ollama.ai/library/${name.replace(":", "/")}`, "{}"])]))
  for (const name of programs) chmodSync(join(home, ".local/bin", name), 0o755)
  return home
}

/** The Bun and the git of the person who runs the tests, and the folders of the system. None of their other programs. */
export const quietPath = (): string => {
  const own = folder({ git: `#!/bin/sh\nexec "${Bun.which("git")}" "$@"\n` })
  chmodSync(join(own, "git"), 0o755)
  symlinkSync(process.execPath, join(own, "bun"))
  // On Linux these may well be in /usr/bin, and there the tests must not find them.
  const hidden = ["docker", "podman", "claude", "codex", "ollama", "pi", "opencode"]
  if (!hidden.some(name => existsSync(join("/usr/bin", name)))) return `${own}:/usr/bin:/bin`
  for (const name of readdirSync("/usr/bin")) if (!hidden.includes(name) && !existsSync(join(own, name))) symlinkSync(join("/usr/bin", name), join(own, name))
  return own
}
const path = quietPath()

type Called = { code: number; out: string; err: string; /** The whole answer with --json. */ json: any; /** What was asked for. */ data: any }
/** The command without a terminal, in this process, for someone with this home folder. The state folder is named, because this process has the home of whoever runs the tests. */
export const at = (cwd: string, home = homeWith(["claude"])) => async (...argv: string[]): Promise<Called> => {
  let out = "", err = ""
  const stream = (write: (text: string) => void) => ({ write, isTTY: false, on() {} }) as unknown as WriteStream
  const code = await run(argv, { cwd, env: { PATH: path, HOME: home, DAYCHAIN_HOME: join(home, ".local/state/daychain/control") }, stdin: { isTTY: false } as unknown as ReadStream, stdout: stream(text => (out += text)), stderr: stream(text => (err += text)) })
  return { code, out, err, get json() { return JSON.parse(out) }, get data() { return JSON.parse(out).data } }
}

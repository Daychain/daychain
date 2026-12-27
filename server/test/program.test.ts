import { expect, test } from "bun:test"
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { compile } from "../../tools/compile"

const REPOSITORY = join(import.meta.dir, "../..")
/** On a Mac the program can be kept from the folder it was built in, as on everybody else's. Elsewhere compile() looks for its path. `ps` runs with rights of its own, which such a fence never allows. */
const apart = process.platform === "darwin" ? ["/usr/bin/sandbox-exec", "-p", `(version 1)(allow default)(allow process-exec (literal "/bin/ps") (with no-sandbox))(deny file-read* (subpath ${JSON.stringify(realpathSync(REPOSITORY))}))`] : []

// The service in the Mac app is this program. Started from its sources it can do things that it cannot do here.
test("the compiled service starts without the folder it was built in", async () => {
  const folder = mkdtempSync(join(tmpdir(), "dx-service-")), program = join(folder, "daychaind"), pages = join(folder, "app")
  let service: Bun.Subprocess<"ignore", "pipe", "pipe"> | null = null
  try {
    expect(await compile(join(REPOSITORY, "server/src/main.ts"), program)).toBe(null)
    mkdirSync(pages)
    writeFileSync(join(pages, "index.html"), "<p>the page</p>")
    const port = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response() }), free = port.port!
    await port.stop(true)
    service = Bun.spawn([...apart, program, "serve", "--port", String(free), "--app", pages], { cwd: "/", env: { HOME: folder, PATH: "/usr/bin:/bin", DAYCHAIN_HOME: join(folder, "home") }, stdin: "ignore", stdout: "pipe", stderr: "pipe" })
    const answer = async (): Promise<string | null> => fetch(`http://127.0.0.1:${free}/`).then(r => r.text(), () => null)
    let page: string | null = null
    for (const end = Date.now() + 20_000; page === null && service.exitCode === null && Date.now() < end; await Bun.sleep(100)) page = await answer()
    if (page === null) service.kill()
    expect({ page, said: page === null ? await new Response(service.stderr).text() : "" }).toEqual({ page: "<p>the page</p>", said: "" })
  } finally {
    service?.kill()
    await service?.exited
    if (existsSync(folder)) rmSync(folder, { recursive: true, force: true })
  }
}, 90_000)

// An app that is started from the Finder is not told where Docker is. The service then adds the usual folders to its own PATH, and the look for Docker has to see them.
import { expect, test } from "bun:test"
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

test("Docker is found in a folder that came on the PATH after the start", async () => {
  const folder = mkdtempSync(join(tmpdir(), "daychain-path-"))
  try {
    writeFileSync(join(folder, "docker"), "#!/bin/sh\necho linux 29.0.0\n"); chmodSync(join(folder, "docker"), 0o755)
    const look = `const { containerDriver } = await import(${JSON.stringify(join(import.meta.dir, "../../src/computer/container.ts"))})
      const driver = containerDriver({}); const before = await driver.probe(); process.env.PATH = ${JSON.stringify(folder)} + ":" + process.env.PATH; const after = await driver.probe(); console.log(JSON.stringify([before.ok, after]))`
    const child = Bun.spawn([process.execPath, "-e", look], { env: { HOME: folder, PATH: "/usr/bin:/bin" }, stdout: "pipe", stderr: "pipe" })
    const [out, err] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited])
    expect(err).toBe("")
    expect(JSON.parse(out)).toEqual([false, { ok: true, reason: "Docker 29.0.0 is running." }])
  } finally { rmSync(folder, { recursive: true, force: true }) }
})

import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { homedir, tmpdir } from "node:os"
import { join } from "node:path"
import { startChild } from "../../src/harness/child.ts"
import { jailed } from "../../src/harness/jail.ts"
import { systemClock } from "../../src/tools/clock.ts"
import { breakouts } from "./breakout.ts"

let base = "", dir = "", own = ""
beforeAll(() => {
  base = realpathSync(mkdtempSync(join(tmpdir(), "daychain-jail-")))
  dir = join(base, 'se"ssion')
  own = join(base, "sign-in")
  mkdirSync(dir)
  writeFileSync(`${own}.json`, "mine")
})
afterAll(() => rmSync(base, { recursive: true, force: true }))

/** What a shell in the place of the model program can do, and whether it worked. */
async function attempt(script: string, gateway: string | null = "http://127.0.0.1:9/v1", tools: string | null = null) {
  const child = startChild({ command: jailed(["/bin/sh", "-c", script], { dir, own: [own], gateway, tools, path: "/usr/bin:/bin" }), cwd: dir, env: { PATH: "/usr/bin:/bin", HOME: homedir() }, clock: systemClock() })
  let out = ""
  for await (const line of child.lines) out += line
  return { ok: (await child.exited) === 0, out, complaint: child.complaint() }
}

describe.skipIf(process.platform !== "darwin")("a model program on macOS", () => {
  test("writes in its own folder and nowhere else", async () => {
    expect((await attempt("echo x > here && cat here")).out).toBe("x")
    const outside = join(base, "outside")
    expect(await attempt(`echo x > '${outside}'`)).toMatchObject({ ok: false, complaint: expect.stringContaining("not permitted") })
    expect(existsSync(outside)).toBe(false)
    expect((await attempt("touch \"$HOME/daychain-jail-test\"")).ok).toBe(false)
    // Its sign-in has to be kept up to date.
    expect((await attempt(`echo new > '${own}.json' && echo lock > '${own}.json.lock'`)).ok).toBe(true)
    expect(readFileSync(`${own}.json`, "utf8")).toBe("new\n")
  })

  test("reads nothing of the people on this machine, also not through a program it starts", async () => {
    expect(await attempt('ls "$HOME"')).toMatchObject({ ok: false, out: "", complaint: expect.stringContaining("not permitted") })
    expect((await attempt("/bin/sh -c 'ls /Users/*'")).ok).toBe(false)
  })

  test("reaches no socket that is a file, such as Docker's or the engine's own", async () => {
    const path = join(base, "engine.sock"), server = Bun.serve({ unix: path, fetch: () => new Response("reached") })
    try {
      expect(await (await fetch("http://engine/", { unix: path })).text()).toBe("reached")
      expect(await attempt(`curl -sS -m 5 --unix-socket '${path}' http://engine/`)).toMatchObject({ ok: false, out: "" })
    } finally {
      await server.stop(true)
    }
  })

  test("reaches the factory's tools and its models on this machine, no other port of it, and no other machine when its models are served here", async () => {
    const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response("here") }), url = `http://127.0.0.1:${server.port}/`
    try {
      for (const host of ["127.0.0.1", "localhost"]) {
        expect((await attempt(`curl -s http://${host}:${server.port}/`, "http://127.0.0.1:9/v1", url)).out).toBe("here")
        expect((await attempt(`curl -s http://${host}:${server.port}/`, url)).out).toBe("here")
      }
      // A database or another project's server on this machine is none of its business, wherever its models are.
      for (const gateway of ["http://127.0.0.1:9/v1", "https://models.example/v1", null]) expect(await attempt(`curl -sS -m 5 ${url}`, gateway)).toMatchObject({ ok: false, out: "" })
      // An address for documentation: nothing answers there, and the jail refuses before anything is sent.
      const away = await attempt("curl -sS -m 5 http://192.0.2.1/")
      expect(away).toMatchObject({ ok: false, complaint: expect.not.stringContaining("timed out") })
      expect((await attempt("curl -sS -m 5 http://192.0.2.1/", "https://models.example/v1")).complaint).not.toContain("timed out")
    } finally {
      await server.stop(true)
    }
  })
})

describe.skipIf(process.platform !== "linux")("a model program on Linux", () => {
  test("gets what it needs, and nothing that only works without the fence", async () => {
    const seen = await Array.fromAsync(breakouts())
    expect(seen.filter(({ result }) => result === "OPEN" || result === "BROKEN")).toEqual([])
    // Most attempts have to count, or this says nothing.
    expect(seen.filter(({ result }) => result === "works").length).toBeGreaterThanOrEqual(7)
    expect(seen.filter(({ result }) => result === "held").length).toBeGreaterThanOrEqual(25)
  }, 60_000)

  test("cannot change its sign-in into a way out", async () => {
    // A name that begins with that of the sign-in is only its own when it is there at the start.
    expect((await attempt(`echo new > '${own}.json'`)).ok).toBe(true)
    expect((await attempt(`echo x > '${own}-other'`)).ok).toBe(false)
    expect((await attempt(`ln -s '${base}/outside' '${dir}/way' && echo x > '${dir}/way'`)).ok).toBe(false)
  })
})

describe("where no fence can be made", () => {
  const real = process.platform
  const on = (platform: string) => Object.defineProperty(process, "platform", { value: platform })
  afterEach(() => on(real))
  const jail = () => ({ dir, own: [], gateway: null, tools: null, path: "/usr/bin:/bin" })

  test("nothing is started", () => {
    on("freebsd")
    expect(() => jailed(["true"], jail())).toThrow("Model programs are not started on freebsd")
  })

  test("unless the owner approved it, and that approval takes no fence away that can be made", () => {
    on("freebsd")
    expect(jailed(["true"], { ...jail(), unfenced: true })).toEqual(["true"])
    on(real)
    expect(jailed(["true"], { ...jail(), unfenced: true })).toEqual(jailed(["true"], jail()))
    expect(jailed(["true"], jail()).length).toBeGreaterThan(1)
  })
})

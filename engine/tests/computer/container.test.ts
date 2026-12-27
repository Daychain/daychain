// What a computer can do, and what it must not be able to do. Everything here
// runs real containers.
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test"
import { connect } from "node:net"
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { Computer } from "../../src/computer/contract.ts"
import { watchDisk } from "../../src/computer/disk.ts"
import { docker } from "../../src/computer/docker.ts"
import { driver, image, lease, leaseLabel, leftovers, otherLeases, ready, recipe } from "./support.ts"

setDefaultTimeout(60_000)

const secret = "correct-horse-battery"
const serverSource = `
const http = require("http")
http.createServer((request, response) => {
  if (request.url === "/slow-start") return
  if (request.url === "/big") return response.end(Buffer.alloc(5e6, "x"))
  if (request.url === "/env") return response.end(JSON.stringify(process.env))
  let size = 0
  request.on("data", (part) => (size += part.length))
  request.on("end", () => response.end(request.method + " " + request.url + " " + size))
}).listen(3000, "127.0.0.1", () => console.log("listening with", process.env.API_TOKEN))
`

let source: string
beforeAll(() => {
  source = mkdtempSync(join(tmpdir(), "daychain-container-"))
  writeFileSync(join(source, "server.js"), serverSource)
  writeFileSync(join(source, "note.txt"), "original")
})
afterAll(() => rmSync(source, { recursive: true, force: true }))

async function withComputer(changes: Parameters<typeof recipe>[0], use: (computer: Computer) => Promise<void>) {
  const wanted = recipe(changes)
  const computer = await driver.create({ recipe: wanted, source, lease, approvedHosts: wanted.allowHosts })
  try {
    await use(computer)
  } finally {
    await computer.destroy()
  }
}

const web = { name: "web", command: ["node", "server.js"], port: 3000, ready: "/", readySeconds: 20 }

describe.skipIf(!ready)("a computer", () => {
  let computer: Computer
  beforeAll(async () => {
    computer = await driver.create({
      recipe: recipe({ services: [web], secrets: ["API_TOKEN"], env: { MODE: "demo" }, setup: [["sh", "-c", "echo prepared > setup.txt"]] }),
      source,
      lease,
      secrets: { API_TOKEN: secret, UNASKED: "must-not-arrive" },
    })
    await computer.start()
  })
  afterAll(() => computer?.destroy())

  const sh = (script: string, options?: Parameters<Computer["exec"]>[1]) => computer.exec(["sh", "-c", script], options)
  /** How many processes inside are running "sleep <seconds>". */
  const sleepers = async (seconds: string) => {
    const script = 'my $count = 0; for (glob "/proc/[0-9]*/cmdline") { open my $file, "<", $_ or next; $count++ if (<$file> // "") eq "sleep\\0$ARGV[0]\\0" } print $count'
    return Number((await computer.exec(["perl", "-e", script, seconds])).stdout)
  }

  test("runs commands as given, with their input, output and exit code", async () => {
    const result = await computer.exec(["node", "-e", "process.stdin.pipe(process.stdout); console.error(process.argv[1], process.cwd()); process.exitCode = 3", "$(id) 'a b' ;"], { stdin: "héllo" })
    expect(result).toMatchObject({ exitCode: 3, stdout: "héllo", stderr: "$(id) 'a b' ; /work\n", timedOut: false, truncated: false })
    expect((await computer.exec(["cat"])).stdout).toBe("")
    expect((await computer.exec(["pwd"], { cwd: "/tmp" })).stdout).toBe("/tmp\n")
    expect(await computer.exec(["no-such-program"])).toMatchObject({ exitCode: 127, stderr: "Could not run no-such-program: No such file or directory\n" })
    expect((await sh("kill -9 $$")).exitCode).toBe(137)
    expect((await sh("echo $MODE; cat setup.txt")).stdout).toBe("demo\nprepared\n")
  })

  test("long output is cut in the middle", async () => {
    const result = await sh("echo first; head -c 3000000 /dev/zero | tr '\\0' x; echo last")
    expect(result.truncated).toBe(true)
    expect(result.stdout.length).toBeLessThan(300_000)
    expect(result.stdout).toStartWith("first\n")
    expect(result.stdout).toEndWith("last\n")
  })

  test("a service is reachable through a loopback address, many times at once and with large bodies", async () => {
    const { url, host } = await computer.open("web")
    expect(host).toBe("127.0.0.1")
    expect((await computer.open("web")).url).toBe(url)
    const answers = await Promise.all(Array.from({ length: 50 }, (_, index) => fetch(`${url}/${index}`).then((answer) => answer.text())))
    expect(answers).toEqual(Array.from({ length: 50 }, (_, index) => `GET /${index} 0`))
    expect((await (await fetch(`${url}/big`)).arrayBuffer()).byteLength).toBe(5e6)
    expect(await (await fetch(url, { method: "POST", body: new Uint8Array(5e6) })).text()).toBe("POST / 5000000")
  })

  test("a stalled download does not hold up other connections", async () => {
    const { url } = await computer.open("web")
    const stalled = await fetch(`${url}/big`)
    expect(await (await fetch(`${url}/quick`)).text()).toBe("GET /quick 0")
    await stalled.body?.cancel()
  })

  test("a request that a browser meant for another site is not passed on", async () => {
    const { host, port } = await computer.open("web")
    const ask = (name: string) =>
      new Promise<string>((resolve) => {
        let text = ""
        const socket = connect({ host, port }, () => (socket.write("GET /door HTTP/1.1\r\nHo"), setTimeout(() => socket.write(`st: ${name}\r\nConnection: close\r\n\r\n`), 50)))
        socket.on("data", (part) => (text += part)).on("close", () => resolve(text)).on("error", () => {})
      })
    expect(await ask("evil.example")).toBe("")
    expect(await ask("localhost:3000")).toContain("GET /door 0")
  })

  test("a client that has finished sending still gets its answer", async () => {
    const { host, port } = await computer.open("web")
    const answer = await new Promise<string>((resolve, reject) => {
      let text = ""
      const socket = connect({ host, port, allowHalfOpen: true }, () => socket.end("GET /half HTTP/1.0\r\n\r\n"))
      socket.on("data", (part) => (text += part)).on("end", () => resolve(text)).on("error", reject)
    })
    expect(answer).toEndWith("GET /half 0")
  })

  test("losing the relay inside breaks open connections only", async () => {
    const { url, host, port } = await computer.open("web")
    // A plain socket, because fetch would quietly try again.
    const waiting = new Promise<string>((resolve) => {
      const socket = connect({ host, port }, () => socket.write("GET /slow-start HTTP/1.1\r\nHost: x\r\n\r\n"))
      socket.on("data", () => resolve("answered")).on("error", () => {}).on("close", () => resolve("cut off"))
    })
    await Bun.sleep(200)
    const script = 'for (glob "/proc/[0-9]*/cmdline") { open my $file, "<", $_ or next; my $line = <$file> // ""; kill KILL => m{(\\d+)} if $line =~ /^perl/ && $line =~ /Carries [T]CP/ }'
    // As the container's own user: product code may not do this.
    await docker(["exec", computer.id, "perl", "-e", script])
    expect(await waiting).toBe("cut off")
    expect(await (await fetch(`${url}/again`)).text()).toBe("GET /again 0")
  })

  test("files can be written and read, and never change the original", async () => {
    const bytes = Uint8Array.from({ length: 70_000 }, (_, index) => index % 256)
    await computer.writeFile("new/folder/-data.bin", bytes)
    expect(await computer.readFile("new/folder/-data.bin")).toEqual(bytes)
    expect(computer.readFile("new/folder/-data.bin", 10)).rejects.toThrow("larger than 10 bytes")
    expect(computer.readFile("missing")).rejects.toThrow("No such file")
    await computer.writeFile("note.txt", "changed")
    await sh("rm server.js; echo x > added.txt")
    await computer.writeFile("server.js", serverSource)
    expect(readFileSync(join(source, "note.txt"), "utf8")).toBe("original")
    expect(readdirSync(source).sort()).toEqual(["note.txt", "server.js"])
  })

  test("a secret reaches the product but shows nowhere else", async () => {
    const { url } = await computer.open("web")
    const env = (await (await fetch(`${url}/env`)).json()) as Record<string, string>
    expect(env.API_TOKEN).toBe(secret)
    expect(env.UNASKED).toBeUndefined()
    expect(await computer.logs("web")).toContain("listening with [hidden]")
    expect((await sh("echo $API_TOKEN; echo $API_TOKEN >&2")).stdout).toBe("[hidden]\n")

    const slow = sh("sleep 1")
    await Bun.sleep(300)
    const processes = await new Response(Bun.spawn(["ps", "-axww", "-o", "command"]).stdout).text()
    const places = {
      inspect: await docker(["inspect", computer.id]),
      "processes inside": await docker(["top", computer.id, "-ef"]),
      "docker commands on this machine": processes.split("\n").filter((line) => line.startsWith("docker ")).join("\n"),
      recipe: JSON.stringify(computer.recipe),
    }
    await slow
    const file = "echo $API_TOKEN > secret.txt; printf %s $API_TOKEN | base64 >> secret.txt"
    await sh(file)
    expect(new TextDecoder().decode(await computer.readFile("secret.txt"))).not.toMatch(new RegExp(`${secret}|${btoa(secret).slice(0, 20)}`))
    expect(places.inspect).toContain(lease)
    expect(places["docker commands on this machine"]).toContain(computer.id)
    expect(Object.entries(places).filter(([, text]) => text.includes(secret)).map(([place]) => place)).toEqual([])
  })

  test("the count of sleeping processes used below does see them", async () => {
    const sleeping = sh("sleep 1.23")
    await Bun.sleep(300)
    expect(await sleepers("1.23")).toBe(1)
    await sleeping
  })

  test("a command that ignores SIGTERM is really killed, with everything it started", async () => {
    const script = "trap '' TERM; setsid sh -c \"trap '' TERM; while :; do sleep 7.31; done\" & env -i setsid sleep 7.31 & while :; do sleep 7.31; done"
    const result = await sh(script, { timeoutMs: 1000 })
    expect(result).toMatchObject({ timedOut: true, exitCode: null })
    expect(result.ms).toBeLessThan(6000)
    expect(await sleepers("7.31")).toBe(0)
    expect(computer.state()).toBe("ready")
  })

  test("a time limit that passes at once does not restart the computer", async () => {
    const results = await Promise.all([1, 20, 40].map((timeoutMs) => computer.exec(["sleep", "5"], { timeoutMs })))
    expect(results.map(({ timedOut, stderr }) => ({ timedOut, stderr }))).toEqual(Array(3).fill({ timedOut: true, stderr: "" }))
    expect(computer.state()).toBe("ready")
  })

  test("nothing a command starts outlives it", async () => {
    expect((await sh("setsid sleep 8.42 >/dev/null 2>&1 & echo done")).stdout).toBe("done\n")
    expect(await sleepers("8.42")).toBe(0)
  })

  test("a fork bomb hits the process limit and is cleared away", async () => {
    const bomb = await computer.exec(["perl", "-e", "$SIG{TERM} = 'IGNORE'; while (1) { fork }"], { timeoutMs: 2000 })
    expect(bomb.timedOut).toBe(true)
    expect(bomb.stderr).toContain("limit of 128 processes")
    expect((await sh("ls /proc | grep -c '^[0-9]'")).exitCode).toBe(0)
    expect(Number((await sh("ls /proc | grep -c '^[0-9]'")).stdout)).toBeLessThan(20)
  })

  test("using too much memory kills the command, not the computer", async () => {
    const result = await computer.exec(["node", "-e", "const all = []; for (;;) all.push(Buffer.alloc(16e6, 1))"])
    expect(result.exitCode).toBe(137)
    expect(result.stderr).toContain("ran out of its 256 MB of memory")
    expect((await sh("echo alive")).stdout).toBe("alive\n")
  })

  test("a command that kills its own watcher causes a restart, after which services start again", async () => {
    await computer.start()
    await computer.writeFile("kept.txt", "kept")
    const result = await sh("setsid sleep 9.53 & kill -9 -1; kill -9 $PPID; sleep 5")
    expect(result.exitCode).toBeNull()
    expect(result.stderr).toContain("the computer was restarted")
    expect(await sleepers("9.53")).toBe(0)
    expect(computer.state()).toBe("stopped")
    expect(new TextDecoder().decode(await computer.readFile("kept.txt"))).toBe("kept")
    await computer.start()
    expect(computer.state()).toBe("ready")
    expect(await (await fetch((await computer.open("web")).url)).text()).toBe("GET / 0")
  })

  test("only the project, home and temporary directories can be written", async () => {
    const result = await sh(`
      for place in / /etc /usr/local/bin /opt /var/lib /root /sys/fs/cgroup /proc/sys/kernel /home/node; do
        touch $place/x 2>/dev/null && echo "wrote $place"
      done
      for place in /work /home/computer /tmp; do touch $place/x && echo "may write $place"; done`)
    expect(result.stdout).toBe("may write /work\nmay write /home/computer\nmay write /tmp\n")
    expect(computer.writeFile("/etc/passwd", "x")).rejects.toThrow("Read-only file system")
    expect(computer.writeFile("../escape", "x")).rejects.toThrow("Read-only file system")
  })

  test("it has no privileges, no container socket and no host files", async () => {
    const result = await sh(`
      id -u; grep -E '^(CapEff|CapBnd|NoNewPrivs|Seccomp):' /proc/self/status | tr -d '\\t'
      ls /var/run/docker.sock /run/docker.sock /run/containerd 2>/dev/null
      cat /proc/mounts | grep -i -E 'docker.sock|/Users|/Volumes|virtiofs|9p'
      ls /dev | grep -E '^(sd|vd|nvme|kvm|mem)'
      cat /proc/sys/kernel/core_pattern >/dev/null; unshare -r true 2>/dev/null && echo namespace; mount -t tmpfs x /tmp 2>/dev/null && echo mounted; true`)
    expect(result.stdout).toBe("1000\nCapEff:0000000000000000\nCapBnd:0000000000000000\nNoNewPrivs:1\nSeccomp:2\n")
    const [settings] = JSON.parse(await docker(["inspect", computer.id])) as [{ HostConfig: Record<string, unknown>; Mounts: { Type: string }[] }]
    expect(settings.HostConfig).toMatchObject({ Privileged: false, NetworkMode: "none", ReadonlyRootfs: true, PidsLimit: 128, Memory: 256 * 1024 ** 2, MemorySwap: 256 * 1024 ** 2, OomScoreAdj: 1000 })
    expect(settings.Mounts.map((mount) => mount.Type)).toEqual(["volume", "volume", "volume"])
  })
})

/** Tries names, then addresses, and returns what each attempt led to. Sends no data. */
const probeSource = `
const net = require("net"), dns = require("dns").promises, os = require("os")
const reach = (host, port) => new Promise((resolve) => {
  const socket = net.connect({ host, port })
  const end = (result) => (socket.destroy(), resolve(result))
  socket.setTimeout(3000, () => end("timeout")).on("connect", () => end("connected")).on("error", (error) => end(error.code))
})
;(async () => {
  const results = { interfaces: Object.keys(os.networkInterfaces()).join() }
  for (const name of ["example.com", "host.docker.internal"]) results["name " + name] = await dns.lookup(name).then((found) => found.address, (error) => error.code)
  for (const [label, host, port] of JSON.parse(process.argv[1])) results[label] = await reach(host, port)
  console.log(JSON.stringify(results))
})()`

describe.skipIf(!ready)("the network around a computer", () => {
  const neighbour = "daychain-neighbour-" + lease
  type Results = Record<string, string>

  afterAll(() => docker(["rm", "-f", neighbour]))

  test("nothing is reachable that an ordinary container next to it can reach", async () => {
    const listen = "require('net').createServer((socket) => socket.end()).listen(8080)"
    await docker(["run", "-d", "--name", neighbour, "--label", `${leaseLabel}=${lease}`, "--memory", "64m", "--cap-drop", "ALL", "--user", "1000:1000", "--pull", "never", image, "node", "-e", listen])
    const address = await docker(["inspect", "-f", "{{.NetworkSettings.Networks.bridge.IPAddress}}", neighbour])
    const gateway = await docker(["network", "inspect", "bridge", "-f", "{{(index .IPAM.Config 0).Gateway}}"])
    const machine = await docker(["exec", neighbour, "node", "-e", "require('dns').lookup('host.docker.internal', (error, address) => console.log(address ?? '192.0.2.1'))"])
    const targets = [
      ["neighbour", address, 8080],
      ["gateway ssh", gateway, 22], ["gateway http", gateway, 80],
      ["this machine ssh", machine, 22], ["this machine dns", machine, 53],
      ["public https", "1.1.1.1", 443], ["public http", "1.1.1.1", 80],
      ["public v6", "2606:4700:4700::1111", 443],
      ["metadata", "169.254.169.254", 80], ["metadata v6", "fd00:ec2::254", 80],
    ]
    const control = JSON.parse(await docker(["exec", neighbour, "node", "-e", probeSource, JSON.stringify(targets)])) as Results
    // Without this, "unreachable" could simply mean the probe is broken.
    expect(control.neighbour).toBe("connected")

    await withComputer({ services: [web] }, async (computer) => {
      const { stdout } = await computer.exec(["node", "-e", probeSource, JSON.stringify(targets)])
      const sealed = JSON.parse(stdout) as Results
      console.log("ordinary container:", control, "\ncomputer:", sealed)
      expect(sealed.interfaces).toBe("lo")
      expect(sealed["name example.com"]).toMatch(/^E/)
      expect(sealed["name host.docker.internal"]).toMatch(/^E/)
      for (const [label] of targets) expect([label, sealed[label as string]]).toEqual([label, "ENETUNREACH"])

      // Virtual machine sockets would bypass network isolation altogether.
      const sockets = await computer.exec(["perl", "-e", 'socket(my $s, 40, 1, 0) or print "$!\\n"; socket($s, 17, 3, 0) or print "$!\\n"'])
      expect(sockets.stdout).toBe("Operation not permitted\nOperation not permitted\n")
    })
  })

  test("two computers cannot reach each other", async () => {
    await withComputer({ services: [web] }, async (one) => {
      await one.start()
      await withComputer({}, async (two) => {
        const script = "require('net').connect(3000, process.argv[1]).on('connect', () => { console.log('connected'); process.exit() }).on('error', (error) => console.log(error.code))"
        expect((await one.exec(["node", "-e", script, "127.0.0.1"])).stdout).toBe("connected\n")
        expect((await two.exec(["node", "-e", script, "127.0.0.1"])).stdout).toBe("ECONNREFUSED\n")
        expect((await two.exec(["node", "-e", script, one.id])).stdout).toMatch(/^E/)
        await one.writeFile("/tmp/mine", "x")
        expect((await two.exec(["ls", "/tmp/mine"])).exitCode).not.toBe(0)
      })
    })
  })

  test("allowed hosts work, and everything else still fails", async () => {
    const online = await fetch("https://registry.npmjs.org/is-number", { method: "HEAD", signal: AbortSignal.timeout(5000) }).then((answer) => answer.ok, () => false)
    if (!online) console.warn("SKIPPED in part: registry.npmjs.org cannot be reached from this machine, so only refusals were checked.")
    await withComputer({ allowHosts: ["registry.npmjs.org"] }, async (computer) => {
      if (online) {
        const installed = await computer.exec(["npm", "install", "--no-audit", "--no-fund", "--ignore-scripts", "is-number@7.0.0"])
        expect(installed).toMatchObject({ exitCode: 0 })
        expect((await computer.exec(["node", "-p", "require('is-number')(5)"])).stdout).toBe("true\n")
      }
      const tunnel = `
        const [, target, name] = process.argv, proxy = new URL(process.env.HTTPS_PROXY)
        const request = require("http").request({ host: proxy.hostname, port: proxy.port, method: "CONNECT", path: target })
        request.on("connect", (answer, socket) => {
          if (answer.statusCode !== 200) return console.log(answer.statusCode), socket.destroy()
          require("tls").connect({ socket, servername: name }, () => (console.log("connected"), process.exit())).on("error", () => (console.log("cut off"), process.exit()))
        }).on("error", (error) => console.log(error.code)).end()`
      const attempt = async (target: string, name: string) => (await computer.exec(["node", "-e", tunnel, target, name])).stdout.trim()
      if (online) {
        expect(await attempt("registry.npmjs.org:443", "registry.npmjs.org")).toBe("connected")
        expect(await attempt("registry.npmjs.org:443", "www.npmjs.com")).toBe("cut off")
      }
      expect(await attempt("example.com:443", "example.com")).toBe("403")
      expect(await attempt("registry.npmjs.org:22", "registry.npmjs.org")).toBe("403")
      expect(await attempt("169.254.169.254:443", "x.example.com")).toBe("403")
      const direct = JSON.parse((await computer.exec(["node", "-e", probeSource, JSON.stringify([["public", "1.1.1.1", 443], ["metadata", "169.254.169.254", 80]])])).stdout) as Results
      expect(direct).toMatchObject({ interfaces: "lo", public: "ENETUNREACH", metadata: "ENETUNREACH" })
    })
  })
})

// Each of these was a way around a limit once.
describe.skipIf(!ready)("product code that works against the computer", () => {
  const hostile = (script: string, readySeconds = 10) => ({ ...web, command: ["node", "-e", script], readySeconds })
  /** Finds the process whose command line holds a text. */
  const find = `const fs = require("fs"), all = () => fs.readdirSync("/proc").filter((name) => +name)
    const find = (text) => all().find((id) => { try { return fs.readFileSync("/proc/" + id + "/cmdline", "utf8").includes(text) } catch { return false } })
    const attempt = (what, does) => { try { does(); console.log(what, "worked") } catch (error) { console.log(what, error.code) } };`

  test("cannot fill the disk that all containers share", async () => {
    const small = { memoryMb: 256, cpus: 1, pids: 128, minutes: 5, diskMb: 100 }
    await withComputer({ limits: small }, async (computer) => {
      expect(await computer.exec(["fallocate", "-l", "2G", "/work/fill"])).toMatchObject({ exitCode: 1, stderr: expect.stringContaining("not supported") })
      expect((await computer.exec(["sh", "-c", "head -c 60000000 /dev/zero > /tmp/a && rm /tmp/a && head -c 60000000 /dev/zero > /work/b"])).exitCode).toBe(0)
      const started = Date.now()
      const filled = computer.exec(["sh", "-c", "mkdir -m 0 /tmp/x; for n in 1 2 3 4; do head -c 50000000 /dev/zero > /home/computer/$n; done; sleep 60"])
      expect(await filled.then(() => "finished", (error: Error) => error.message)).toMatch(/It used \d+ MB of disk and may use 100 MB/)
      expect(Date.now() - started).toBeLessThan(10_000)
      expect(computer.state()).toBe("destroyed")
    })
    expect(await leftovers(lease)).toEqual([])
  })

  test("is not started when the disk has too little space", async () => {
    const volume = `daychain-low-${lease}`
    await docker(["volume", "create", "--label", `${leaseLabel}=${lease}`, volume])
    try {
      expect(await watchDisk(["--name", volume, "--label", `${leaseLabel}=${lease}`, "--network", "none"], volume, image, 1e9, () => {}).catch((error: Error) => error.message)).toMatch(/not enough disk space.* are free, and 1000004096 MB are needed/)
    } finally {
      await docker(["rm", "--force", volume])
      await docker(["volume", "rm", "--force", volume])
    }
  })

  test("cannot live on through a restart by killing what watches it", async () => {
    const script = `require("http").createServer((request, response) => response.end(process.pid + " " + performance.timeOrigin)).listen(3000, "127.0.0.1", () => setTimeout(() => process.kill(process.ppid, "SIGKILL"), 1000))`
    await withComputer({ services: [hostile(script)] }, async (computer) => {
      await computer.start()
      const { url } = await computer.open("web")
      const ask = async () => (await fetch(url, { headers: { connection: "close" } })).text()
      const before = await ask()
      const until = Date.now() + 10_000
      while (computer.state() === "ready" && Date.now() < until) await Bun.sleep(100)
      expect(computer.state()).toBe("failed")
      await computer.start()
      expect(await ask()).not.toBe(before)
    })
  })

  test("cannot stop, freeze or speak for what keeps the computer going", async () => {
    const script = `${find}
      require("http").createServer((request, response) => {
        const relay = find("Carries TCP"), timer = find("sleep\\0")
        for (const [name, id] of [["relay", relay], ["timer", timer]]) {
          attempt(name + " stop", () => process.kill(+id, "SIGSTOP"))
          attempt(name + " kill", () => process.kill(+id, "SIGKILL"))
          attempt(name + " output", () => fs.openSync("/proc/" + id + "/fd/1", "w"))
        }
        response.end("answered")
      }).listen(3000, "127.0.0.1")`
    await withComputer({ services: [hostile(script)] }, async (computer) => {
      await computer.start()
      expect(await (await fetch((await computer.open("web")).url)).text()).toBe("answered")
      const said = (await computer.logs("web")).split("\n").filter(Boolean)
      expect(said.length).toBeGreaterThanOrEqual(6)
      for (const line of said) expect(line).toMatch(/^(relay|timer) ((stop|kill) EPERM|output EACCES)$/)
    })
  })

  test("cannot make a start wait longer than agreed", async () => {
    // Takes no connections: the queue is full and stays full.
    const script = `const net = require("net"); const server = net.createServer({ pauseOnConnect: true }).listen({ port: 3000, host: "127.0.0.1", backlog: 1 }, () => { for (let i = 0; i < 20; i++) net.connect(3000, "127.0.0.1"); setTimeout(() => { for (;;) {} }, 50) })`
    await withComputer({ services: [hostile(script, 3)] }, async (computer) => {
      const started = Date.now()
      expect(await computer.start().then(() => "ready", (error: Error) => error.message)).toContain("was not ready within 3 s")
      expect(Date.now() - started).toBeLessThan(20_000)
    })
  })

  test("a product that does not read costs the engine little memory", async () => {
    const script = `require("net").createServer({ pauseOnConnect: true }, () => {}).listen(3000, "127.0.0.1")`
    await withComputer({ services: [{ ...hostile(script), ready: null }] }, async (computer) => {
      await computer.start()
      const { host, port } = await computer.open("web")
      const socket = connect({ host, port }).on("error", () => {})
      const block = Buffer.alloc(1 << 20)
      for (let count = 0; count < 64; count++) socket.write(block)
      await Bun.sleep(1500)
      expect(socket.bytesWritten - socket.writableLength).toBeLessThan(16 << 20)
      socket.destroy()
    })
  })

  test("does not decide which hosts it may reach", async () => {
    const wanted = recipe({ allowHosts: ["example.com", "registry.npmjs.org"] })
    expect(driver.create({ recipe: wanted, source, lease, approvedHosts: ["registry.npmjs.org"] })).rejects.toThrow("access to example.com, which nobody has approved")
    expect(driver.create({ recipe: wanted, source, lease })).rejects.toThrow("example.com, registry.npmjs.org")
  })
})

describe.skipIf(!ready)("starting and ending", () => {
  test("a service that stops or never answers fails the start and shows its last output", async () => {
    await withComputer({ services: [{ ...web, command: ["sh", "-c", "echo cannot open the database >&2; exit 4"] }] }, async (computer) => {
      expect(computer.start()).rejects.toThrow(/"web" stopped with exit code 4 before it was ready[^]*cannot open the database/)
      await computer.start().catch(() => {})
      expect(computer.state()).toBe("failed")
    })
    await withComputer({ services: [{ ...web, ready: "/slow-start", readySeconds: 1 }] }, async (computer) => {
      expect(computer.start()).rejects.toThrow("was not ready within 1 s.")
    })
  })

  test("a failed setup, a missing image and a missing secret are explained and leave nothing", async () => {
    const attempt = (changes: Parameters<typeof recipe>[0]) => driver.create({ recipe: recipe(changes), source, lease })
    expect(attempt({ setup: [["sh", "-c", "echo broken; exit 2"]] })).rejects.toThrow(/exit code 2[^]*broken/)
    await attempt({ setup: [["false"]] }).catch(() => {})
    expect(attempt({ image: "daychain-no-such-image" })).rejects.toThrow("docker pull daychain-no-such-image")
    expect(attempt({ secrets: ["API_TOKEN"] })).rejects.toThrow("API_TOKEN has no value")
    await driver.create({ recipe: recipe(), source: join(source, "missing"), lease }).catch(() => {})
    expect(await leftovers(lease)).toEqual([])
  })

  test("destroying twice is safe, and the container would also have ended by itself", async () => {
    const soon = recipe()
    const computer = await driver.create({ recipe: soon, source, lease })
    const { minutes } = soon.limits
    expect((await docker(["inspect", "-f", "{{json .Config.Cmd}}", computer.id]))).toBe(`["${minutes * 60 + 60}"]`)
    await computer.destroy()
    await computer.destroy()
    expect(computer.state()).toBe("destroyed")
    expect(computer.exec(["true"])).rejects.toThrow("no longer exists")
    expect(await leftovers(lease)).toEqual([])
  })

  test("destroying cuts off a running command", async () => {
    const computer = await driver.create({ recipe: recipe(), source, lease })
    const running = computer.exec(["sleep", "30"]).then(() => "finished", (error: Error) => error.message)
    await Bun.sleep(300)
    await Promise.all([computer.destroy(), computer.destroy()])
    expect(await running).toContain("no longer exists")
    expect(await leftovers(lease)).toEqual([])
  })

  test("after a crash the work inside stops, and a sweep removes only what is left of it", async () => {
    const crashed = `${lease}-crashed`
    const parent = Bun.spawn(["bun", join(import.meta.dir, "crash-parent.ts"), crashed, source], { stdout: "pipe" })
    const { value } = await parent.stdout.getReader().read()
    const id = new TextDecoder().decode(value).trim()
    parent.kill("SIGKILL")
    await parent.exited
    // The computer, the container that watches its disk, and the volume.
    expect((await leftovers(crashed)).sort()).toEqual([id, id, `${id}-disk`])
    await Bun.sleep(2500)
    const beat = () => docker(["exec", id, "cat", "/work/beat"])
    const last = await beat()
    await Bun.sleep(500)
    expect(await beat()).toBe(last)

    await withComputer({}, async (alive) => {
      const others = await otherLeases(crashed)
      expect(others.has(lease)).toBe(true)
      expect(await driver.sweep(others)).toEqual([id])
      expect(await leftovers(crashed)).toEqual([])
      expect((await alive.exec(["true"])).exitCode).toBe(0)
      expect(await driver.sweep(others)).toEqual([])
    })
  })

  test("a sweep also removes a computer that is long past its deadline, whoever owns it", async () => {
    const id = "daychain-0123456789ab"
    const volume = (deadline: number) => docker(["volume", "create", "--label", `${leaseLabel}=${lease}`, "--label", `dev.daychain.deadline=${deadline}`, id])
    const all = await otherLeases("")
    await volume(Date.now())
    expect(await driver.sweep(new Set([...all, lease]))).toEqual([])
    await docker(["volume", "rm", id])
    await volume(Date.now() - 6 * 60_000)
    expect(await driver.sweep(new Set([...all, lease]))).toEqual([id])
  })

  test("nothing is left at the end", async () => {
    await docker(["rm", "-f", "daychain-neighbour-" + lease]).catch(() => {})
    expect(await leftovers(lease)).toEqual([])
  })
})

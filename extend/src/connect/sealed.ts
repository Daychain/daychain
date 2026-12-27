// Runs the program of a connector: code of strangers. It gets a container without
// a network, without the source code and without a way to write anything that
// stays. A second container beside it, from an image of ours, holds the only way
// out: a port on their own 127.0.0.1 that leads to the door. So the image of the
// program needs nothing inside, not even a shell.

import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process"
import { randomUUID } from "node:crypto"
import { Readable, Writable } from "node:stream"
import type { Duplex } from "node:stream"
import { docker } from "../../../engine/src/computer/docker"
import { startRelay } from "../../../engine/src/computer/relay"
import type { ConnectorContainers } from "../../contract"
import { steers } from "./entry"

const LABEL = "daychain.connector"
/** The image of the program: with its digest, or the id that Docker gives one that was built here. */
const EXACT = /^(?:[a-z0-9][a-z0-9._:/-]{0,200}@)?sha256:[0-9a-f]{64}$/
const MOST_SAID = 4_000

export type SealedOptions = {
  /** An image with perl, for the way out. The one that the engine uses for its computers. */
  keeper: string
  /** So that sweep() of one factory leaves the containers of another alone. */
  owner: string
}

const sealed = ["--read-only", "--cap-drop", "ALL", "--security-opt", "no-new-privileges", "--pull", "never", "--log-driver", "none", "--user", "65534:65534", "--ipc", "none"]

/** What the docker command itself is steered with. A key with such a name could lead it to another machine, or take the only way out from the program. */
const STEERS = ["PATH", "HOME", "DOCKER_HOST", "DOCKER_CONTEXT", "DOCKER_CONFIG", "DOCKER_CERT_PATH", "DOCKER_TLS_VERIFY"]
function start(args: string[], secrets: Record<string, string>): ChildProcessWithoutNullStreams {
  const wrong = Object.keys(secrets).find(steers)
  if (wrong) throw new Error(`A key for a program may not be called ${wrong}.`)
  const child = spawn("docker", args, { env: { ...Object.fromEntries(STEERS.flatMap(name => (process.env[name] ? [[name, process.env[name]]] : []))), ...secrets }, stdio: ["pipe", "pipe", "pipe"] })
  // A closed pipe shows in the end of the program instead.
  child.stdin.on("error", () => {})
  return child
}

/** The function for ConnectorsOptions.container. It never fetches an image: that happens once, after the yes of the owner, with fetchImage(). */
export function sealedContainers({ keeper, owner }: SealedOptions): ConnectorContainers {
  return async (recipe, connector, use) => {
    if (!EXACT.test(recipe.image)) throw new Error(`The program of ${connector} is not named by its digest.`)
    const name = `daychain-connector-${randomUUID().slice(0, 13)}`, label = ["--label", `${LABEL}=${owner}`, "--label", `${LABEL}.name=${connector}`]
    const { limits } = recipe, open = new Set<Duplex>(), programs = new Map<string, ChildProcessWithoutNullStreams>()
    let said = "", ended = false, count = 0
    await docker(["run", "-d", "--rm", "--init", "--name", name, ...label, "--network", "none", ...sealed, "--memory", "64m", "--memory-swap", "64m", "--cpus", "0.5", "--pids-limit", "32", "--entrypoint", "sleep", keeper, String(Math.round(limits.minutes * 60))])
    const end = async (): Promise<void> => {
      if (ended) return
      ended = true
      clearTimeout(timer)
      relay?.close()
      for (const stream of open) stream.destroy()
      // First the commands that listen to them. Docker does not remove a program whose words nobody takes any more.
      for (const child of programs.values()) child.kill("SIGKILL")
      await Promise.all([...programs.keys(), name].map(one => docker(["rm", "-f", one], 30_000).catch(() => {})))
    }
    const timer = setTimeout(() => void end(), limits.minutes * 60_000)
    timer.unref()
    let relay: Awaited<ReturnType<typeof startRelay>> | null = null
    try {
      relay = await startRelay(name, stream => { open.add(stream); stream.on("close", () => open.delete(stream)); void use.serve(stream).catch(() => stream.destroy()) })
    } catch (error) { await end(); throw error }

    const proxy = `http://127.0.0.1:${relay.proxyPort}`
    const env: Record<string, string> = { HOME: "/tmp", TMPDIR: "/tmp", HTTP_PROXY: proxy, HTTPS_PROXY: proxy, http_proxy: proxy, https_proxy: proxy, NO_PROXY: "127.0.0.1,localhost", no_proxy: "127.0.0.1,localhost", ...recipe.env }
    return {
      async line(command) {
        if (ended) throw new Error("The container has ended.")
        const program = `${name}-${++count}`
        // A key that is handed over is on the command line only by its name, because everybody on this machine can read that line.
        const child = start(["run", "-i", "--rm", "--name", program, ...label, "--network", `container:${name}`, ...sealed, "--workdir", recipe.workdir,
          "--memory", `${limits.memoryMb}m`, "--memory-swap", `${limits.memoryMb}m`, "--cpus", String(limits.cpus), "--pids-limit", String(limits.pids), "--ulimit", "core=0", "--tmpfs", "/tmp:rw,nosuid,nodev,size=64m",
          ...Object.entries(env).flatMap(([key, value]) => ["-e", `${key}=${value}`]), ...Object.keys(use.secrets).flatMap(key => ["-e", key]), recipe.image, ...command], use.secrets)
        programs.set(program, child)
        child.stderr.on("data", (part: Buffer) => { said = (said + part.toString("utf8")).slice(-MOST_SAID) })
        child.on("error", () => {})
        child.on("close", () => { child.stdout.destroy() })
        return { input: Writable.toWeb(child.stdin) as WritableStream<Uint8Array>, output: Readable.toWeb(child.stdout) as unknown as ReadableStream<Uint8Array> }
      },
      said: () => said.trim(),
      end,
    }
  }
}

/** Removes what an earlier run of this factory left behind. Called once at the start. */
export async function sweep(owner: string): Promise<number> {
  const found = (await docker(["ps", "-aq", "--filter", `label=${LABEL}=${owner}`])).split("\n").filter(Boolean)
  if (found.length) await docker(["rm", "-f", ...found])
  return found.length
}

/** Gets the image of a connector. After the yes, and only by its digest. */
export async function fetchImage(image: string): Promise<void> {
  if (!EXACT.test(image)) throw new Error("A program is only taken by its digest, for example ghcr.io/owner/name@sha256:… .")
  if (await docker(["image", "inspect", "--format", "{{.Id}}", image]).then(() => true, () => false)) return
  await docker(["pull", "--quiet", image], 15 * 60_000)
}

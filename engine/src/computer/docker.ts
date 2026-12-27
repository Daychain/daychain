// The only place that runs the docker command. Arguments are always a list.
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process"

const passedOn = ["PATH", "HOME", "DOCKER_HOST", "DOCKER_CONTEXT", "DOCKER_CONFIG", "DOCKER_CERT_PATH", "DOCKER_TLS_VERIFY"]

export class DockerError extends Error {}

export function spawnDocker(args: string[]): ChildProcessWithoutNullStreams {
  const env = Object.fromEntries(passedOn.flatMap((name) => (process.env[name] ? [[name, process.env[name]]] : [])))
  const child = spawn("docker", args, { env, stdio: ["pipe", "pipe", "pipe"] })
  // A closed pipe is reported through the exit code instead.
  child.stdin.on("error", () => {})
  return child
}

/** Runs one docker command and returns its standard output. */
export function docker(args: string[], timeoutMs = 60_000): Promise<string> {
  const child = spawnDocker(args)
  child.stdin.end()
  return finish(child, args, timeoutMs)
}

export function finish(child: ChildProcessWithoutNullStreams, args: string[], timeoutMs: number): Promise<string> {
  const action = `docker ${args[0]}`
  return new Promise((resolve, reject) => {
    const stdout: Buffer[] = []
    const stderr: Buffer[] = []
    child.stdout.on("data", (chunk: Buffer) => stdout.push(chunk))
    child.stderr.on("data", (chunk: Buffer) => stderr.push(chunk))
    const timer = setTimeout(() => {
      child.kill("SIGKILL")
      reject(new DockerError(`${action} did not finish within ${timeoutMs / 1000} seconds.`))
    }, timeoutMs)
    child.on("error", (error) => {
      clearTimeout(timer)
      reject(new DockerError(`Could not run docker: ${error.message}`))
    })
    child.on("close", (code) => {
      clearTimeout(timer)
      if (code === 0) return resolve(Buffer.concat(stdout).toString("utf8").trim())
      reject(new DockerError(`${action} failed: ${Buffer.concat(stderr).toString("utf8").trim().slice(-2000)}`))
    })
  })
}

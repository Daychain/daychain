// Keeps one computer from filling the disk that it shares with every other
// container. Docker cannot limit an ordinary volume, so the use is measured,
// from a container of its own (inside/disk.pl).
import { DockerError, spawnDocker } from "./docker.ts"
import script from "./inside/disk.pl" with { type: "text" }

/** Space that is left alone for everything else on the same disk. */
const reserveMb = 4096
const mostFiles = 1_000_000

export type DiskWatch = { close(): void }

/**
 * Makes the directories of a new volume and starts to watch it. `options` holds
 * what the container needs besides that. `onProblem` is called once, with a
 * sentence, when the computer may not go on.
 */
export function watchDisk(options: string[], volume: string, image: string, limitMb: number, onProblem: (reason: string) => void): Promise<DiskWatch> {
  const child = spawnDocker([
    "run", "--interactive", ...options,
    "--user", "0:0", "--cap-add", "CHOWN", "--cap-add", "DAC_READ_SEARCH", "--memory", "96m", "--pids-limit", "16",
    "--mount", `type=volume,src=${volume},dst=/volume,volume-nocopy`, "--mount", `type=volume,src=${volume},dst=/look,readonly,volume-nocopy`,
    "--entrypoint", "perl", image, "-e", script, String(limitMb), String(reserveMb), String(mostFiles),
  ])
  let watching = false
  let ended = false
  let said = ""
  let complaint = ""
  const end = () => {
    ended = true
    child.kill("SIGKILL")
  }

  return new Promise((resolve, reject) => {
    const stop = (reason: string) => {
      if (ended) return
      end()
      if (watching) onProblem(reason)
      else reject(new DockerError(reason))
    }
    const timer = setTimeout(() => stop("The computer's disk could not be prepared within 60 seconds."), 60_000)
    child.stderr.on("data", (chunk: Buffer) => (complaint = (complaint + chunk.toString("utf8")).slice(-2000)))
    child.stdout.on("data", (chunk: Buffer) => {
      said += chunk.toString("latin1")
      const lines = said.split("\n")
      said = lines.pop()!
      for (const line of lines) {
        const [word, amount] = line.split(" ")
        if (word === "ready") {
          clearTimeout(timer)
          watching = true
          resolve({ close: end })
        } else if (word === "full") stop(`It used ${amount} MB of disk and may use ${limitMb} MB (limits.diskMb).`)
        else if (word === "files") stop(`It made more than ${mostFiles} files.`)
        else if (word === "unreadable") stop("Its disk use could not be measured, because it hid files behind very long paths.")
        else if (watching) stop(`The disk that all containers share is nearly full: ${amount} MB are left, and ${reserveMb} MB are kept free.`)
        else stop(`There is not enough disk space for this computer: ${amount} MB are free, and ${reserveMb + limitMb} MB are needed.`)
      }
    })
    child.on("error", (error) => stop(`Could not run docker: ${error.message}`))
    child.on("close", () => {
      clearTimeout(timer)
      stop(
        watching
          ? "The program that measures its disk use stopped."
          : `The image ${image} cannot be used. It must contain perl, sh, tar, sleep and head, as Debian and Ubuntu images do. ${complaint.trim()}`,
      )
    })
  })
}

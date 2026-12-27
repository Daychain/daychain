// A validation run is only worth what its proof is worth. Whoever tried the
// product hands in a report; the files behind it are looked at here, by code
// that had no part in making them.

import { createHash } from "node:crypto"
import { constants } from "node:fs"
import { lstat, open, realpath } from "node:fs/promises"
import { join, sep } from "node:path"
import type { ValidationRun } from "../contract"

/** What makes a whole run worthless, or null. A verdict without enough proof is settled later, one by one. */
export async function proofFault(run: ValidationRun, revision: string, evidence: string): Promise<string | null> {
  if (run.revision !== revision) return `The run looked at ${run.revision}, and ${revision} was to be tried.`
  if (!/^[\w-]{1,100}$/.test(run.id)) return `The run has no usable id: ${JSON.stringify(run.id).slice(0, 120)}.`
  const twice = run.verdicts.map(verdict => verdict.assertion).find((id, index, all) => all.indexOf(id) !== index) ?? run.evidence.map(item => item.id).find((id, index, all) => all.indexOf(id) !== index)
  if (twice !== undefined) return `The run reports ${twice} twice.`
  const folder = await realpath(join(evidence, run.id)).catch(() => null)
  if (run.evidence.length && folder === null) return "The folder with the proof of this run does not exist."
  for (const item of run.evidence) {
    const wrong = await fileFault(folder!, item)
    if (wrong) return `The proof ${item.id} cannot be used: ${wrong}.`
  }
  return null
}

async function fileFault(folder: string, { file, bytes, sha256 }: ValidationRun["evidence"][number]): Promise<string | null> {
  if (!file || file.startsWith("/") || file.split("/").some(part => part === "" || part === "." || part === "..")) return "it does not name a file of the run"
  const path = join(folder, file), seen = await lstat(path).catch(() => null)
  if (!seen?.isFile()) return "the file is missing"
  // A folder on the way may be a link to somewhere else.
  if (!(await realpath(path)).startsWith(folder + sep)) return "the file lies outside the folder of the run"
  if (seen.size !== bytes) return "the file has another size than was written down"
  const hash = createHash("sha256"), handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW)
  for await (const part of handle.createReadStream()) hash.update(part as Buffer)
  return hash.digest("hex") === sha256 ? null : "the file has other content than was written down"
}

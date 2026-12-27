// The proof of one validation run: files under one folder, each with its hash,
// and an index that is replaced in one step so it is never half written.

import { createHash } from "node:crypto"
import { constants, createReadStream } from "node:fs"
import { copyFile, lstat, mkdir, open, readFile, rename } from "node:fs/promises"
import { dirname, join } from "node:path"
import type { Assertion, Evidence, EvidenceKind, ValidationRun } from "../computer/contract.ts"
import type { ModelPick } from "../contract.ts"
import { needsEyes, worldFault } from "./rules.ts"
import type { TesterEnd } from "./tester.ts"
import type { Used } from "./used.ts"
import type { World } from "./world.ts"

export const mostFileBytes = 64 * 1024 ** 2
const mostRunBytes = 512 * 1024 ** 2
const indexName = "index.json"

/** One thing the tester did and the answer it got. */
export type Step = { at: number; tool: string; input: Record<string, unknown>; ok: boolean; answer: string; evidence: string | null }

/** Who tested. `pictures` says whether the model can see them and how that is known, or is null when it was not tried. */
export type TesterRecord = ModelPick & { version: string; pictures: { seen: boolean; why: string } | null; used: Used }

/**
 * `assertions` holds what was agreed, word for word, so a stored run explains
 * itself. `ends` says how the session for each ended, which tells a model that
 * did not know apart from one that fell away. `seconds` names the model that was
 * asked as well where the first one said that nobody can try it. `worlds` holds
 * what the machine prepared for each before it was tried. A cost that nobody
 * reported is null.
 */
export type EvidenceIndex = { version: 1; assertions: Assertion[]; tester: TesterRecord; run: Omit<ValidationRun, "cost"> & { cost: number | null }; steps: Record<string, Step[]>; ends?: Record<string, TesterEnd>; seconds?: Record<string, string>; worlds?: Record<string, World> }

export type EvidenceAbout = { kind: EvidenceKind; assertion: string; extension: string; note: string }

export type EvidenceStore = {
  readonly dir: string
  /** Keeps `content`: bytes or text to write, or the path of a finished file to copy in. */
  add(about: EvidenceAbout, content: Uint8Array | string | { path: string }): Promise<Evidence>
  all(): Evidence[]
  /** Returns the SHA-256 of the written index. Whoever keeps it can later tell that nothing was rewritten. */
  writeIndex(index: EvidenceIndex): Promise<string>
}

/** Starts an empty store. Refuses a folder that already exists, so runs never mix. */
export async function createEvidence(dir: string): Promise<EvidenceStore> {
  await mkdir(dirname(dir), { recursive: true })
  await mkdir(dir, { mode: 0o700 })
  const kept: Evidence[] = []
  let total = 0
  let count = 0

  return {
    dir,
    all: () => [...kept],
    async add(about, content) {
      const id = `E${++count}`
      const file = `${about.assertion}/${id}-${about.kind}.${about.extension}`
      if (!isPlainFile(file)) throw new Error(`Evidence cannot be stored as ${JSON.stringify(file)}.`)
      const fromFile = typeof content === "object" && "path" in content
      const bytes = fromFile ? (await lstat(content.path)).size : Buffer.byteLength(content)
      if (bytes === 0) throw new Error(`The ${about.kind} is empty.`)
      if (bytes > mostFileBytes) throw new Error(`The ${about.kind} is larger than ${mostFileBytes / 1024 ** 2} MB.`)
      if (total + bytes > mostRunBytes) throw new Error(`The evidence of this run is larger than ${mostRunBytes / 1024 ** 2} MB.`)
      total += bytes
      const path = join(dir, file)
      await mkdir(dirname(path), { recursive: true })
      if (fromFile) await copyFile(content.path, path, constants.COPYFILE_EXCL)
      else await writeNew(path, content)
      const evidence: Evidence = { id, kind: about.kind, assertion: about.assertion, file, sha256: await hashFile(path), bytes, at: Date.now(), note: about.note }
      kept.push(evidence)
      return evidence
    },
    async writeIndex(index) {
      const path = join(dir, indexName)
      const next = `${path}.${++count}.tmp`
      const text = `${JSON.stringify(index, null, 2)}\n`
      await writeNew(next, text)
      await rename(next, path)
      return createHash("sha256").update(text).digest("hex")
    },
  }
}

/**
 * Checks a stored run. Returns what is wrong, one sentence each. The index lies
 * next to the files and can be rewritten with them, so only a check with the
 * digest that run() returned, kept somewhere else, shows that nothing was changed.
 */
export async function verifyEvidence(dir: string, indexDigest?: string): Promise<string[]> {
  let index: EvidenceIndex
  try {
    const bytes = await readFile(join(dir, indexName))
    if (indexDigest !== undefined && createHash("sha256").update(bytes).digest("hex") !== indexDigest) return [`${indexName} was changed after the run.`]
    index = JSON.parse(bytes.toString("utf8")) as EvidenceIndex
    if (!Array.isArray(index.run.evidence) || !Array.isArray(index.run.verdicts) || !Array.isArray(index.assertions) || typeof index.tester !== "object") throw new Error("It does not say who tested, or has no lists of behaviours, evidence and verdicts.")
  } catch (error) {
    return [`${indexName} cannot be read. ${(error as Error).message}`]
  }
  const { evidence, verdicts } = index.run
  const faults = await changedFiles(dir, evidence)
  for (const verdict of verdicts) {
    const own = evidence.filter((item) => verdict.evidence.includes(item.id))
    for (const id of verdict.evidence) if (!own.some((item) => item.id === id)) faults.push(`${verdict.assertion} refers to ${id}, which does not exist.`)
    for (const item of own) if (item.assertion !== null && item.assertion !== verdict.assertion) faults.push(`${verdict.assertion} refers to ${item.id}, which belongs to ${item.assertion}.`)
    const agreed = index.assertions.find((assertion) => assertion.id === verdict.assertion)
    const missing = (verdict.by === "tests" ? agreed && ["command"] : agreed?.requires)?.filter((kind) => !own.some((item) => item.kind === kind))
    if (verdict.result === "pass" && missing === undefined) faults.push(`${verdict.assertion} is not one of the agreed behaviours.`)
    if (verdict.result === "pass" && missing !== undefined && missing.length > 0) faults.push(`${verdict.assertion} passed without the agreed proof: ${missing.join(", ")}.`)
    const unmade = verdict.result === "pass" && verdict.by !== "tests" && agreed !== undefined ? worldFault(agreed, index.worlds?.[agreed.id]) : null
    if (unmade !== null) faults.push(`${verdict.assertion} passed, and ${unmade}.`)
    if (verdict.result === "pass" && verdict.by !== "tests" && agreed !== undefined && needsEyes(agreed) && index.tester.pictures?.seen !== true) faults.push(`${verdict.assertion} passed on a picture, and nothing shows that the tester could see it.`)
  }
  return faults
}

/** Compares stored files with what is known about them. */
export async function changedFiles(dir: string, evidence: Evidence[]): Promise<string[]> {
  const faults: string[] = []
  for (const item of evidence) {
    const fault = await fileFault(dir, item)
    if (fault !== null) faults.push(`${item.id} (${item.file}) ${fault}`)
  }
  return faults
}

async function fileFault(dir: string, item: Evidence): Promise<string | null> {
  if (!isPlainFile(item.file)) return "is outside the evidence folder."
  if (item.assertion !== null && !item.file.startsWith(`${item.assertion}/`)) return `lies in the folder of another behaviour than ${item.assertion}.`
  const path = join(dir, item.file)
  const folder = await lstat(dirname(path)).catch(() => null)
  const info = await lstat(path).catch(() => null)
  if (info === null || folder === null) return "is missing."
  if (!folder.isDirectory() || !info.isFile()) return "is not a plain file."
  if (info.size !== item.bytes) return `has ${info.size} bytes instead of ${item.bytes}.`
  return (await hashFile(path)) === item.sha256 ? null : "was changed after it was recorded."
}

/** One folder named after an assertion, and one file in it. */
const isPlainFile = (file: string) => /^[A-Z][A-Z0-9-]{1,59}\/E\d+-[a-z]+\.[a-z]+$/.test(file)

async function writeNew(path: string, content: Uint8Array | string): Promise<void> {
  const file = await open(path, "wx", 0o600)
  try {
    await file.writeFile(content)
    await file.sync()
  } finally {
    await file.close()
  }
}

async function hashFile(path: string): Promise<string> {
  const hash = createHash("sha256")
  for await (const part of createReadStream(path)) hash.update(part as Buffer)
  return hash.digest("hex")
}

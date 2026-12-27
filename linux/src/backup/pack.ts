// A backup of a factory that goes on working: the record first, then the files it points to. Proof is never changed after it
// is written and branches only grow, so what the copied record speaks of is there. The other way round it is not.

import { createPublicKey } from "node:crypto"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { remove } from "../update/files"
import { complete } from "./complete"
import { copyDatabases } from "./databases"
import { elsewhere, ofFactory, projectsIn, recordsOf } from "./elsewhere"
import { aboutIn, type LeftOut, type Who } from "./manifest"
import { type Put, sendEnd, sendFile } from "./parcel"
import { bundle, MARK, standing } from "./repositories"
import { survey } from "./survey"

const TRIES = 30
/** `at`: where it is now. `theirs`: a folder of a person, outside of the data. `project`: whose it is, when it is one of the factory's projects. */
type Repository = { name: string; at: string; theirs: boolean; project: { id: string; name: string } | null }
type Still = { databases: string[]; repositories: Repository[]; over: { files: { name: string; path: string }[]; links: string[] }; left: LeftOut[] }

/** Sends everything to the file `to`. `staging` is a folder of its own for copies, and is gone afterwards. */
export function pack(live: string, staging: string, to: number, rest = () => Bun.sleepSync(1_000)): void {
  try {
    const { databases, repositories, over, left } = still(live, staging, rest)
    const sent = new Map<string, Put>(), send = (name: string, root: string): void => { const put = sendFile(to, name, join(root, name)); if (put) sent.set(name, put) }
    for (const name of databases) send(name, staging)
    for (const { name } of repositories) for (const part of ["bundle", "config", "kept.json"]) send(join(name, MARK, part), staging)
    const { files, links } = survey(live)
    for (const link of [...links, ...over.links]) throw new Error(`Something in the factory's data is a link to another place. What it leads to would be missing from the copy, so there is none. Take the link away and make the copy again. The link is ${link}.`)
    for (const { name, path } of over.files) { const put = sendFile(to, name, path); if (put) sent.set(name, put) }
    for (const name of files) send(name, live)
    const tidied = complete({ root: staging, databases, live, repositories: repositories.map(({ at }) => at), sent, records: recordsOf(live), left: left.map(({ id }) => id) })
    const who = whoIs(live)
    sendEnd(to, aboutIn({ who, left: [...left, ...tidied] }))
  } finally { remove(staging) }
}

/**
 * The databases and the branches as they were at one moment. When a branch moves while the record is copied, the record could
 * lack a merge that the branch has: then it is all done again. A merge takes moments and comes every few minutes at most.
 */
function still(live: string, staging: string, rest: () => void): Still {
  for (let tries = TRIES; ; tries--) {
    remove(staging)
    const found = survey(live), { databases } = found, { here, away } = elsewhere(live), rows = projectsIn(live), left = [...away]
    const all: Repository[] = [
      ...found.repositories.map((name): Repository => ({ name, at: join(live, name), theirs: false, project: rows.find(({ id, ours }) => ours && name === `projects/${id}`) ?? null })),
      ...here.map(({ id, name, at, title }): Repository => ({ name, at, theirs: true, project: { id, name: title } })),
    ]
    // One project that git cannot read is no reason to have no copy of all the others. It is named, and whoever reads the list sees that it is missing.
    const can = <T>({ project }: Repository, work: () => T): T | "left" => { try { return work() } catch (error) { if (!project || full(error)) throw error; process.stderr.write(`${project.name} is not in the copy: ${(error as Error).message}\n`); left.push({ id: project.id, name: project.name, why: "unreadable" }); return "left" } }
    const stand = (it: Repository) => can(it, () => standing(it.at)), before = all.map(stand), repositories = all.filter((_, index) => before[index] !== "left"), stoodBefore = before.filter(text => text !== "left")
    copyDatabases(live, staging, databases)
    const stood = repositories.map(({ at }) => standing(at))
    // From here on they may move: where they stood is written down, and commits do not change.
    if (stood.join("\0") === stoodBefore.join("\0")) {
      const kept = repositories.map((it, index) => ({ it, more: can(it, () => bundle(it.at, join(staging, it.name, MARK), stood[index]!, it.theirs ? { only: ofFactory } : undefined)) }))
      if (kept.every(({ more }) => more)) {
        const whole = kept.flatMap(({ it, more }) => (more && more !== "left" ? [{ ...it, more }] : []))
        return { databases, repositories: whole, over: { files: whole.flatMap(({ name, at, more }) => more.files.map(file => ({ name: join(name, file), path: join(at, file) }))), links: whole.flatMap(({ name, more }) => more.links.map(link => join(name, link))) }, left }
      }
    }
    if (tries <= 1) throw new Error("The branches of the project kept moving while they were copied. Try again later.")
    rest()
  }
}
/** A disk that is full says nothing about the project. */
const full = (error: unknown): boolean => /ENOSPC|EDQUOT|no space left/i.test(`${(error as { code?: string }).code} ${(error as Error).message}`)

/** What the factory is called and known by: server/src/doors/identity.ts. With it nobody takes the copy of another factory for one of this. */
function whoIs(live: string): Who | null {
  try {
    const { name } = JSON.parse(readFileSync(join(live, "config.json"), "utf8")) as { name?: unknown }, { x } = createPublicKey(readFileSync(join(live, "factory.key"))).export({ format: "jwk" })
    return x ? { name: typeof name === "string" ? name : "Daychain", key: x } : null
  } catch { return null }
}

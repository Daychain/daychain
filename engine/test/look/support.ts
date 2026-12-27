// An engine's record on disk with everything that looks into it, and no models, computers or project behind it.

import { Database } from "bun:sqlite"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { Crew } from "../../src/contract"
import { engineHolds, nextWork } from "../../src/core/state"
import { ROLES } from "../../src/core/rules"
import { createLook, type LookDeps } from "../../src/look"
import type { Idle } from "../../src/look/waiting"
import { openBook } from "../../src/look/record"
import { createSkills } from "../../src/memory/skills"
import { routeOf, world, type World } from "../core/helpers"

const folders: string[] = []
/** Call from `afterAll`. */
export const cleanUp = (): void => folders.splice(0).forEach(dir => rmSync(dir, { recursive: true, force: true }))
export const folder = (): string => { const dir = mkdtempSync(join(tmpdir(), "daychain-look-")); folders.push(dir); return dir }

export function looking(o: Parameters<typeof world>[0] & { crew?: Crew | null; over?: Partial<LookDeps> } = {}) {
  const dir = folder(), file = join(dir, "engine.db"), w: World = world({ file, ...o }), search = new Database(join(dir, "context.db"), { create: true }), crew = o.crew ?? null, skills = createSkills({ db: search, crew, now: w.now })
  let idle: Idle[] = []
  const look = createLook({
    book: openBook(file), search: openBook(join(dir, "context.db")), read: w.store, now: w.now, holds: () => engineHolds(w.store, w.flow), idle: () => idle, breakers: () => w.store.breakers(), crew, roles: ROLES,
    skills: () => skills, memory: () => null, host: () => null, owner: "engine-1", ...o.over,
  })
  return {
    ...w, look, skills, search, dir, file,
    /** What the engine does every few seconds: it asks the scheduler what may start, and keeps why the rest waits. */
    seek(choose: Parameters<typeof nextWork>[0]["choose"] = role => routeOf(role === "senior" ? "big" : "small"), freeMb = 100_000) { const found = nextWork({ store: w.store, flow: w.flow, profile: w.profile, now: w.now(), freeMb, choose }); idle = found.waiting; return found },
    close() { look.close(); w.store.close(); search.close() },
  }
}

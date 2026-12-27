// The framework: reads a factory written in the Open Factory Spec 0.2.0, puts its
// layers together, and holds every weakening back until the owner has said yes.
// docs/framework.md says how, contract.ts says what each function promises.

import { existsSync, lstatSync, realpathSync } from "node:fs"
import { isAbsolute, join } from "node:path"
import type { Approval, Change, Choice, ChoiceKey, Digest, FactoryModule, Principal, Resolution, Result, Where } from "./contract"
import { box, boxFiles, version } from "./box"
import { FilesFault } from "./files"
import { protections } from "./guard"
import { spell } from "./library"
import { type From, naming, withName } from "./names"
import { edit, mine, owned, remove } from "./edit"
import { back, history, record } from "./history"
import { addImport, eject, make, removeImport, updateImports, upgrade } from "./parts"
import { lessen, read, type Reading, remember } from "./read"
import { look } from "./detect"
import { fillRequest, requests, saveRequest } from "./saved"
import { setUp } from "./setup"
import { addressAt, prefixOf, siteOf } from "./site"
import { spec } from "./spec"
import { approvalDigest, State } from "./state"
import { no, weigh } from "./tried"
import { write } from "./write"

export * from "./contract"
export { addImport, back, box, edit, eject, fillRequest, history, look, make, mine, naming, owned, protections, remove, removeImport, requests, saveRequest, setUp, spec, updateImports, upgrade, version, weigh }

export const resolve = async (where: Where): Promise<Resolution> => (await read(where)).resolution

/** Reads again after something was written, and keeps the result when it is approved. */
async function settle(where: Where, says?: string[]): Promise<Reading> {
  const reading = await read(where)
  remember(reading)
  record(reading, Date.now(), says)
  return reading
}

/** With no files in it, this takes the files as they are now: what is approved comes into force. */
export async function apply(where: Where, change: Change): Promise<Result<Resolution>> {
  const site = siteOf(where.tree), main = `${prefixOf(where.tree, site)}factory.yaml`, state = new State(where)
  // The state folder comes first. When it cannot be written, the project has not been touched yet.
  try {
    state.store(boxFiles, box)
    if (change.files.some(file => file.path === main && file.before === null)) state.begin(); else state.meet()
  } catch (error) {
    if (!(error instanceof FilesFault)) throw error
    return no(`${error.file} ${error.message}`, `${error.fix}.`)
  }
  // What somebody wrote by hand before is worth keeping too.
  if (change.files.length) record(await read(where), Date.now())
  const done = write(site.root, change.files, main)
  if (!done.ok) return done
  lessen(await read(where))
  return { ok: true, value: (await settle(where, change.says)).resolution }
}

export async function approve(where: Where, { digest, by, via }: { digest: Digest; by: Principal; via: Approval["via"] }): Promise<Result<Resolution>> {
  if (!/^person:./.test(by)) return no("only a person can say yes", "Say it in the app, signed in as the owner, or with daychain trust.")
  const { resolution, draft, state } = await read(where)
  if (resolution.state !== "waiting") return no(resolution.state === "ready" ? "nothing waits for a yes" : "this factory has problems that a yes does not solve", "Run daychain check to see them.")
  const values = draft.guarded.map(({ key, project, value, floor }) => ({ key, project, value, floor })), { sources } = resolution.asked!
  if (approvalDigest({ values, sources, daychain: version }) !== digest) return no("the files have changed since they were shown", "Look at them again, then say yes to what they say now.")
  state.store(boxFiles, box)
  state.keep("approval", { factory: state.meet(), digest, values, sources, daychain: version, by, at: Date.now(), via } satisfies Approval)
  return { ok: true, value: (await settle(where)).resolution }
}

export async function withdraw(where: Where): Promise<void> { (await read(where)).state.forget("approval", "in-force") }

export async function place(where: Where, repository: string, path: string): Promise<Result<Resolution>> {
  const { state, draft, site } = await read(where), places = state.places()
  if (!isAbsolute(path) || !lstatSync(path, { throwIfNoEntry: false })) return no(`${path} is not a folder on this machine`, "Give the whole path of a folder.")
  const folder = realpathSync(path), named = repository.includes(":") ? spell(repository, "", []) : null, source = named && !("problem" in named) && named.source.includes(".") ? named.source : null
  const project = draft.factory?.projects.find(item => item.id === repository)
  if (!project && !source) return no(`${repository} is not a project of this factory`, `Its projects are: ${draft.factory?.projects.map(item => item.id).join(", ") || "not known until the errors are gone"}. For a shared source, write github.com:owner/repository.`)
  if (project && site.kind === "inside") return no("this factory is inside its project", "There is nothing to say: it works in the folder it is in.")
  if (project && !existsSync(join(folder, ".git"))) return no(`${path} is not a git repository`, "Give the folder of the project itself, the one with .git in it.")
  if (project && folder === site.root) return no(`${path} holds the factory`, "Agents must not work in their own factory. Give the folder of the project.")
  state.savePlaces({ ...places, repositories: { ...places.repositories, [project ? repository : source!]: folder } })
  const { resolution } = await settle(where), address = project && addressAt(folder)
  // It can be a copy under another name, so this is said and not refused.
  if (address && !address.toLowerCase().endsWith(`:${repository.split(":").at(-1)!.toLowerCase()}`)) resolution.problems.push({ level: "warning", file: null, line: null, what: `the folder for ${repository} belongs to ${address}`, fix: "Leave it when that is a copy of the project. Otherwise give the right folder.", spec: null })
  return { ok: true, value: resolution }
}

export async function name(where: Where, model: string, from: From): Promise<Result<Resolution>> {
  const { state } = await read(where), next = withName(state.models(), model, from)
  if (!next.ok) return next
  state.saveModels(next.value)
  return { ok: true, value: (await settle(where)).resolution }
}

const CHOICES: readonly string[] = ["budgets.dayUsd", "budgets.extendUsd", "autonomy.intake", "autonomy.plan", "autonomy.change", "autonomy.merge", "autonomy.lesson", "autonomy.extend"] satisfies ChoiceKey[]
/** The least that each amount can be. With nothing for a day no work could start; with nothing for itself it only makes nothing for itself. */
const LEAST: Partial<Record<ChoiceKey, { fits: (value: number) => boolean; says: string }>> = { "budgets.dayUsd": { fits: value => value > 0, says: "Give an amount in dollars above zero." }, "budgets.extendUsd": { fits: value => value >= 0, says: "Give an amount in dollars, or 0." } }

export async function choose(where: Where, { key, value, by }: { key: ChoiceKey; value: Choice["value"] | null; by: Principal }): Promise<Result<Resolution>> {
  if (!/^person:./.test(by)) return no("only a person can set this", "Sign in as the owner.")
  if (!CHOICES.includes(key)) return no(`${key} cannot be set here`, `These can: ${CHOICES.join(", ")}.`)
  const least = LEAST[key]
  if (value !== null && (least ? typeof value !== "number" || !Number.isFinite(value) || !least.fits(value) : value !== "ask" && value !== "auto")) return no(`${key}: ${JSON.stringify(value)}`, least?.says ?? 'Give "ask" or "auto".')
  const { state } = await read(where), others = state.choices().filter(item => item.key !== key)
  if (value === null) { state.keep("choices", others); return { ok: true, value: (await settle(where)).resolution } }
  const choice: Choice = { key, value, floor: value, by, at: Date.now() }
  state.keep("choices", [...others, choice])
  // The strictest value below it, as it is today.
  const floor = (await read(where)).draft.guarded.find(item => item.key === key)?.floor
  if (floor !== undefined) state.keep("choices", [...others, { ...choice, floor }])
  return { ok: true, value: (await settle(where)).resolution }
}

({ version, spec, protections, box, resolve, look, setUp, make, mine, owned, edit, remove, requests, saveRequest, fillRequest, history, back, eject, addImport, removeImport, updateImports, upgrade, apply, approve, withdraw, place, naming, name, choose, weigh }) satisfies FactoryModule

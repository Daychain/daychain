// What people and programs can ask about projects and approvals, in the words of api/operations. Who may call is settled before: api/ knows the
// roles and what only a person may do. The one thing that is looked at here again is the owner's yes, because everything rests on it.

import { randomUUID } from "node:crypto"
import { createReadStream, mkdirSync, rmSync, statSync } from "node:fs"
import { join } from "node:path"
import type { Caller, Given, Handlers } from "../../../api/contract"
import type { Output } from "../../../api/operations"
import type { HoldReason } from "../../../engine/src/contract"
import { outsideHolds } from "../../../engine/src/core/holds"
import { approve, withdraw } from "../../../factory/src/index"
import type { Resolution } from "../../../factory/src/contract"
import type { Images } from "../engines/images"
import type { Programs } from "../engines/programs"
import { plainActor } from "../engines/socket"
import { no } from "../no"
import type { Troubles } from "../parts"
import type { Id, Millis } from "../protocol"
import { bundleOf } from "./git"
import { inOrder, inShort, sayAsk, sayAsks } from "./asks"
import { DEMO, type Projects, sentence } from "./index"
import { readiness } from "./ready"

type Project = Output<"projects.get">
type Approval = Output<"approvals.get">
export type ProjectHandlerOptions = { home: string; projects: Projects; images: Images; programs: Programs; troubles: Troubles; now: () => Millis }

export const LIFTS: Record<string, Project["holds"][number]["liftedBy"]> = { owner: "owner", itself: "itself", "server:update": "administrator", nobody: "nobody" }
/** What holds the whole factory back, for a project of which no engine runs that could say it. */
export const factoryHeld = (home: string, now: Millis): Project["holds"] => outsideHolds(join(home, "holds")).look().map(({ reason, why, since, lifts }) => ({ reason: reason as HoldReason, says: why, since: since ?? now, liftedBy: LIFTS[lifts] ?? "nobody" }))
/** The operations that go to the engine of a project. api/ adds what it reads from the record. */
const OF_ENGINE = ["goals.list", "goals.get", "goals.create", "tasks.list", "tasks.get", "questions.list", "questions.answer", "projects.pause", "projects.resume"]

/** The person who said it, as factory/ and the record want it. */
export function personOf(caller: Caller, what: string): string {
  if (caller.kind !== "person") return no("person-only", `Only a person can ${what}.`)
  if (caller.person.role !== "owner") return no("role", `Only an owner can ${what}.`)
  return `person:${plainActor(caller.person.id)}`
}
export function approvalOf(resolution: Resolution): Approval {
  const { toApprove, asks, problems, state } = resolution, short = asks.length ? inShort(resolution) : null
  // What is only shown or worth knowing does not keep work from starting.
  const wrong = problems.filter(({ level }) => level === "error" || level === "refused")
  return { digest: state === "waiting" ? toApprove : null, asks: inOrder(asks).map(ask => ({ key: ask.key, project: ask.project, why: ask.why, says: sayAsk(ask) })), problems: wrong.map(({ what, fix, file, line }) => ({ what: `${file ? `${file}${line ? `:${line}` : ""}: ` : ""}${what}`, fix })), ...(short && { inShort: short.says, folded: short.folded.length }) }
}
const MOST_LINES = 100
/** What the yes is given to. For an ordinary new project a few sentences, and how to see all the rest. Everything else is said whole. */
function yesTo(id: Id, resolution: Resolution): string[] {
  const short = inShort(resolution)
  if (!short) {
    const lines = sayAsks(resolution.asks)
    // The answer holds a hundred lines. What does not fit is never left out in silence: a yes is given to all of it.
    return lines.length <= MOST_LINES ? lines : [...lines.slice(0, MOST_LINES - 1), `${lines.length - MOST_LINES + 1} more lines are not shown here, and a yes is given to them as well. Read all of them first with: daychain approvals:get --whole --project ${id}`]
  }
  return [...short.says, ...(short.folded.length ? [`${short.folded.length} more settings are as Daychain brings them for every new project. Read all of them with: daychain approvals:get --whole --project ${id}`] : [])]
}

export function projectHandlers({ home, projects, images, programs, troubles, now }: ProjectHandlerOptions): Handlers {
  const adapterOf = (id: Id) => projects.shown().find(item => item.id === id)?.adapter
  async function projectOf(id: Id): Promise<Project> {
    if (id === DEMO.id) {
      const shown = await adapterOf(id)?.snapshot(), count = (state: string) => shown?.tasks.filter(task => task.state === state).length ?? 0
      return { id, name: DEMO.name, state: shown ? shown.state : "stopped", reason: shown ? "This is an example. Nothing in it is real, and it costs nothing." : "The example is put away.", holds: [], counts: { todo: count("ready") + count("waiting"), in_progress: count("running") + count("stuck"), in_review: count("approval"), done: count("done"), canceled: count("cancelled") },
        waiting: shown?.questions.length ?? 0, working: count("running"), spend: shown?.spend ? { today: shown.spend.today, limit: shown.spend.cap, total: shown.spend.total } : { today: 0, limit: null, total: 0 }, branch: shown?.branch ?? "", can: ["projects.get", shown ? "projects.archive" : "projects.restore"], updated: now() }
    }
    const it = projects.row(id), view = projects.view(id), up = view?.is === "up", snapshot = view?.snapshot ?? null, part = projects.part(id), answer = it.archived === null ? await adapterOf(id)?.snapshot().catch(() => undefined) : undefined
    const count = (status: string) => snapshot?.tasks.filter(task => task.status === status).length ?? 0, first = projects.waitsFor(id)
    return {
      id, name: it.name, state: it.archived !== null ? "stopped" : it.state !== "set" ? "new" : answer?.state ?? "unreachable", reason: it.archived !== null ? "It is put away. Its record stays." : answer?.reason || "Its engine does not answer.",
      holds: up ? snapshot!.holds.map(({ reason, why, since, lifts }) => ({ reason: reason as HoldReason, says: why, since: since ?? view.since, liftedBy: LIFTS[lifts] ?? "nobody" })) : it.archived === null ? factoryHeld(home, now()) : [],
      counts: { todo: count("todo"), in_progress: count("in_progress"), in_review: count("in_review"), done: count("done"), canceled: count("canceled") },
      waiting: snapshot?.questions.filter(question => question.state === "open").length ?? 0, working: up ? snapshot!.working : 0,
      spend: { today: snapshot?.spend.today ?? 0, limit: snapshot?.spend.cap ?? part?.profile.budgets.dayUsd ?? null, total: snapshot?.spend.total ?? 0 }, branch: part?.profile.branch ?? "",
      can: it.archived !== null ? ["projects.get", "projects.restore", "projects.remove"] : [
        "projects.get", "projects.rename", "projects.archive", "projects.remove", "projects.readiness", "projects.place", ...(it.state === "new" ? ["projects.found", "projects.setup"] : []),
        ...(it.state === "set" ? ["projects.result", "approvals.get", "approvals.give", "approvals.withdraw", "settings.list", "settings.get", "settings.check", "settings.set", "settings.reset", "parts.list", "parts.get", "parts.create", "parts.change", "parts.remove", "parts.eject", "parts.upgrade", "routing.get", "routing.set", "rules.list", "imports.list", "history.list", "history.back"] : []), ...(up ? OF_ENGINE : []),
      ],
      waitsFor: first?.what ?? null, since: first?.since ?? null, updated: now(),
    }
  }
  const factoryOf = async (id: Id): Promise<Resolution> => (await projects.read(id)) ?? no("not-now", "This project is not set up yet. It needs a few answers first.")

  return {
    "projects.create": { run: async (input, at) => { const job = projects.create(input, at.caller); return { data: job, job: job.id } } },
    "projects.found": {
      async run({ project }) {
        const it = projects.row(project)
        if (it.state === "making") no("not-now", "It is still being copied.")
        return await projects.describe(project)
      },
    },
    "projects.setup": {
      async run({ project, about, preset, dayUsd, maker, judge, check, start }) {
        if (!(dayUsd > 0)) no("wrong", "Give the most it may spend in a day, in dollars, more than nothing.", { at: "dayUsd" })
        await projects.setup({ project, about, preset, dayUsd, maker, judge, check, start })
        return approvalOf(await factoryOf(project))
      },
    },
    "projects.place": { run: async ({ project, folder }) => { await projects.place(project, folder); return projectOf(project) } },
    "projects.rename": { run: async ({ project, name }) => { projects.rename(project, name); return projectOf(project) } },
    "projects.archive": { run: async ({ project }) => { projects.archive(project); return projectOf(project) } },
    "projects.restore": { run: async ({ project }) => { projects.restore(project); return projectOf(project) } },
    "projects.remove": {
      run: async ({ project, name }, at) => { personOf(at.caller, "remove a project"); const job = projects.remove(project, name, at.caller); return { data: job, job: job.id } },
      async would({ project }) { const it = projects.row(project); return { would: [`Ends the engine of "${it.name}" and removes its record: goals, tasks, questions and what they cost.`, it.folder ? `Leaves its repository as it is: ${it.folder}` : "Touches no repository."], possible: it.state !== "making", costs: null, files: [], ...(it.state === "making" ? { why: "It is still being made. Try it again when that is done." } : {}) } },
    },
    "projects.readiness": { run: async ({ project }) => { if (project === DEMO.id) no("not-now", "The example is not a real project."); return readiness(project, { projects, images, programs, troubles }) } },
    "projects.result": {
      async run({ project, have = [], branch }): Promise<Given<Output<"projects.result">>> {
        projects.row(project)
        if (branch !== undefined && !/^daychain-[GT]\d+(-\d+)?$/.test(branch)) no("wrong", "Only the finished work and what work.take made is given out.")
        const part = projects.part(project), folder = part?.path ?? no("not-now", "Nothing is finished yet: this project has no repository here."), into = join(home, "run"), file = join(into, `${randomUUID()}.bundle`)
        mkdirSync(into, { recursive: true, mode: 0o700 })
        try {
          const found = await bundleOf(folder, branch ?? part!.profile.branch, have, file)
          if (found === "no-branch") return no("not-now", branch === undefined ? `Nothing is finished yet: there is no branch ${part!.profile.branch}.` : `There is no branch ${branch}. work.take makes one.`)
          if (found === "nothing") return no("not-now", branch === undefined ? "You have everything that is finished already." : `You have everything of ${branch} already.`)
          const hash = new Bun.CryptoHasher("sha256")
          for await (const chunk of Bun.file(file).stream()) hash.update(chunk)
          const bytes = statSync(file).size, body = createReadStream(file)
          body.once("close", () => rmSync(file, { force: true }))
          return { data: found, file: { got: "file", type: "application/x-git-bundle", bytes, sha256: hash.digest("hex"), fields: found, body: new ReadableStream<Uint8Array>({
            async start(to) { try { for await (const chunk of body) to.enqueue(chunk as Uint8Array); to.close() } catch (error) { to.error(error) } }, cancel() { body.destroy() },
          }) } }
        } catch (error) {
          rmSync(file, { force: true })
          throw error
        }
      },
    },
    "approvals.get": { run: async ({ project }) => approvalOf(await factoryOf(one(projects, project))) },
    "approvals.give": {
      async run({ project, seen }, at) {
        const by = personOf(at.caller, "say yes to a factory"), id = one(projects, project), where = projects.where(id) ?? no("not-now", "This project is not set up yet. It needs a few answers first.")
        const now = await factoryOf(id)
        if (now.state === "ready") no("settled", "Nothing waits for a yes.", { now: approvalOf(now) })
        if (now.toApprove !== seen) no("changed", now.toApprove ? "The files say something else now. Look at them again." : `These files cannot be used yet: ${sentence(now.problems)}`, { now: approvalOf(now) })
        const done = await approve(where, { digest: seen as `sha256:${string}`, by: by as `person:${string}`, via: "app" })
        if (!done.ok) return no("changed", sentence(done.problems), { now: approvalOf(await factoryOf(id)) })
        await projects.refresh()
        return approvalOf(done.value)
      },
      async would({ project, seen }) {
        const id = one(projects, project), now = await factoryOf(id)
        return { would: yesTo(id, now), possible: now.toApprove === seen, costs: null, files: [], ...(now.toApprove === seen ? {} : { why: now.toApprove === null ? "Nothing waits for a yes any more." : "The files say something else than what you read. Read them again with approvals.get." }) }
      },
    },
    "approvals.withdraw": {
      async run({ project }, at) {
        personOf(at.caller, "take that yes back")
        const id = one(projects, project), where = projects.where(id)
        if (where) await withdraw(where)
        await projects.refresh()
        return approvalOf(await factoryOf(id))
      },
    },
  }
}

/** The project a call is about. With only one there is nothing to say. */
export function one(projects: Projects, id: Id | undefined): Id {
  if (id !== undefined) return id === DEMO.id ? no("not-now", "The example has no factory of its own.") : projects.row(id).id
  const all = projects.rows().filter(({ archived }) => archived === null)
  if (all.length === 1) return all[0]!.id
  return all.length ? no("wrong", `Say which project: ${all.map(item => item.id).join(", ")}.`, { at: "project" }) : no("not-now", "There is no project yet. Make one with projects.create.")
}

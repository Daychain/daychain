// Protocol 2: projects as an app adds, sets up and takes them home. The work is done by the operations of the service; here it only gets the form that
// the app knows. What the service cannot do yet is said so and never looks as if it had been done.

import { type Approval, type ProjectFound, RESULT_HEADER, type ResultHead } from "../../../../shell/connect/contract/client-contract"
import type { Answer, CallAt, Given, Input, Name, Output } from "../../../../api/contract"
import type { SignedIn } from "../../auth"
import { type Call, GET, type Inside, POST, PUT, type Route } from "../../http/types"
import { no } from "../../no"
import { callerOf, refuseWith, waitsFor, yesOf } from "../yes"
import type { Uploads } from "../uploads"

/** An app waits two minutes for an answer. */
const PATIENCE_MS = 100_000

const isGiven = <T>(answer: T | Given<T>): answer is Given<T> => typeof answer === "object" && answer !== null && "data" in answer

export function projectCalls({ o, now }: Inside, uploads: Uploads | null): Route[] {
  /** One operation: of the service itself, or of api/ for what only that has. */
  async function own<N extends Name>(name: N, input: Input<N>, c: Call, who: SignedIn): Promise<{ data: Output<N>; file?: Extract<Answer, { got: "file" }> }> {
    const found = o.own?.[name]
    if (!found) return { data: await other(name, input, c, who) }
    const at: CallAt = { caller: callerOf(who), now: now(), request: "", port: null, options: {}, signal: c.req.signal }
    const answer = await (found.run as (input: Input<N>, at: CallAt) => Promise<Output<N> | Given<Output<N>>>)(input, at)
    return isGiven(answer) ? answer : { data: answer }
  }
  async function other<N extends Name>(name: N, input: Input<N>, c: Call, who: SignedIn): Promise<Output<N>> {
    const answer = await o.api?.call(callerOf(who), name, input, { signal: c.req.signal })
    if (answer?.got === "data") return answer.data as Output<N>
    if (answer?.got === "problem") return refuseWith(answer.problem)
    // It gives the factory more than it had. That needs a proof which this call has no place for, so the person is told where to say yes.
    if (answer?.got === "ask") return waitsFor(answer.ask)
    return no("not-built", "This factory cannot do that yet.")
  }
  const text = (value: unknown, what: string): string => (typeof value === "string" && value.trim() ? value.trim() : no("wrong", `"${what}" is missing.`, { at: what }))
  const approval = ({ data }: { data: Output<"approvals.get"> }): Approval => data

  /** Copying a project takes a while. The app waits for it, so the job behind it is watched here. */
  async function ended(job: Output<"jobs.get">, c: Call, who: SignedIn): Promise<Output<"jobs.get">> {
    for (const until = Date.now() + PATIENCE_MS; job.state === "waits" || job.state === "running"; ) {
      if (Date.now() > until || c.req.signal.aborted) return no("slow-down", "It is still being read. Look at the list of projects in a moment.", { retry: 10 })
      await Bun.sleep(150)
      job = (await own("jobs.get", { job: job.id }, c, who)).data
    }
    return job.state === "done" ? job : no("refused", job.says)
  }

  return [
    // Those whose questions are not answered yet, so that an app that was closed in between can go on.
    GET("/api/projects", "owner", async (c, who): Promise<ProjectFound[]> => {
      if (!o.own?.["projects.list"] || !o.own["projects.found"]) return []
      const { data } = await own("projects.list", { limit: 100, archived: false }, c, who)
      return Promise.all(data.items.filter(({ state }) => state === "new").map(async ({ id }) => (await own("projects.found", { project: id }, c, who)).data))
    }),
    POST("/api/projects", "owner", async (c, who) => {
      const name = text(c.body.name, "name"), from = c.body.from === "empty" || c.body.from === "folder" ? c.body.from : no("wrong", `"from" must be empty or folder.`, { at: "from" })
      const upload = from === "folder" ? text(c.body.upload, "upload") : undefined
      if (upload !== undefined && !uploads?.path(upload)) no("not-found", "The files of this project have not arrived. Send them again.", { at: "upload" })
      const { data } = await own("projects.create", { name, from, ...(upload !== undefined && { file: upload }) }, c, who), job = await ended(data, c, who)
      const project = job.project ?? (job.result as { project?: string } | null)?.project ?? no("broken", "The project was made, and the service does not know which one it is.")
      const { data: found } = await own("projects.found", { project }, c, who)
      return { reply: found satisfies ProjectFound, audit: { action: "projects.create", target: project, detail: `"${name}", ${from}` } }
    }),
    POST("/api/projects/:id/setup", "owner", async (c, who) => {
      const { about, preset, dayUsd, maker, judge } = c.body, project = c.params.id!
      const input = {
        project, about: text(about, "about"), preset: (["careful", "balanced", "hands-off"] as const).find(one => one === preset) ?? no("wrong", `"preset" must be careful, balanced or hands-off.`, { at: "preset" }),
        dayUsd: typeof dayUsd === "number" && Number.isFinite(dayUsd) && dayUsd >= 0 ? dayUsd : no("wrong", `"dayUsd" must be an amount in dollars.`, { at: "dayUsd" }), maker: text(maker, "maker"), judge: judge === null || judge === undefined ? null : text(judge, "judge"),
      }
      return { reply: approval(await own("projects.setup", input, c, who)), audit: { action: "projects.setup", target: project, detail: `${input.preset}, at most $${input.dayUsd} a day` } }
    }),

    GET("/api/approval", "owner", async (c, who) => approval(await own("approvals.get", {}, c, who))),
    POST("/api/approval", "owner", async (c, who) => {
      const seen = text(c.body.digest, "digest")
      // What is not there any more is said before anybody is asked for a proof.
      if (approval(await own("approvals.get", {}, c, who)).digest !== seen) return no("changed", "The files say something else now.")
      // The app names none, and a request has to say which project it is about.
      let project: string | undefined
      for (const { id } of o.work?.projects() ?? []) if (project === undefined && (await own("approvals.get", { project: id }, c, who).catch(() => null))?.data.digest === seen) project = id
      await yesOf(o)(who, "approvals.give", { ...(project === undefined ? {} : { project }), seen }, c.req.signal)
      return { reply: approval(await own("approvals.give", { seen }, c, who)), audit: { action: "approvals.give", target: seen.slice(0, 12), detail: "" } }
    }),
    POST("/api/choices", "owner", async (c, who) => {
      const key = text(c.body.key, "key"), { value } = c.body, step = /^autonomy\.(intake|plan|change|merge|publish|lesson)$/.exec(key)?.[1] as Input<"autonomy.set">["step"] | undefined
      const fits = value === null || (key === "budgets.dayUsd" ? typeof value === "number" && Number.isFinite(value) && value >= 0 : step !== undefined && (value === "ask" || value === "auto"))
      if (key !== "budgets.dayUsd" && !step) no("wrong", "That is nothing an owner sets here.", { at: "key" })
      if (!fits) no("wrong", key === "budgets.dayUsd" ? "Give an amount in dollars, or null." : "Give ask, auto or null.", { at: "value" })
      const audit = { action: step ? "autonomy.set" : "limits.set", target: key, detail: value === null ? "taken back" : String(value) }
      if (o.work?.choose) return { reply: approval({ data: await o.work.choose({ key, value: value as number | string | null }, who.person) }), audit }
      const projects = o.work?.projects() ?? []
      if (projects.length !== 1 || value === null) return no("not-built", projects.length > 1 ? "There are several projects. Set it in the settings of the one you mean." : "This factory cannot do that yet.")
      const project = projects[0]!.id
      if (step) await own("autonomy.set", { project, step, mode: value as "ask" | "auto" }, c, who)
      else await own("limits.set", { project, dayUsd: value as number }, c, who)
      return { reply: approval(await own("approvals.get", {}, c, who)), audit }
    }),

    PUT("/api/uploads/:id", "owner", async c => {
      const reply = await (uploads ?? no("not-built", "This service keeps no files.")).put(c.params.id!, c.req.body)
      return { reply, audit: { action: "files.send", target: c.params.id!, detail: `${reply.bytes} bytes` } }
    }),
    GET("/api/workstreams/:ws/result", "viewer", async (c, who) => {
      const { data, file } = await own("projects.result", { project: c.params.ws! }, c, who)
      if (!file) return no("not-now", "There is no finished work yet.")
      const { branch, commit, base } = data, head: ResultHead = { branch, commit, base }
      c.server.timeout(c.req, 0)
      return new Response(file.body, { headers: {
        "content-type": file.type, "content-length": String(file.bytes), "cache-control": "no-store", "x-content-type-options": "nosniff",
        [RESULT_HEADER]: JSON.stringify(head).replace(/[^\x20-\x7e]/g, letter => `\\u${letter.charCodeAt(0).toString(16).padStart(4, "0")}`),
      } })
    }),
  ]
}

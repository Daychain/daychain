// A workflow of the repository. This side only prepares files and reads results:
// it sets no tag, starts nothing and has no key that could. A person does that, or
// later the engine with a person's yes. A run that ended green says nothing about
// the product, so the commit of the run is compared and the address is looked at.

import { existsSync, mkdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { oneLine } from "../../../engine/src/text"
import { writeWhole } from "../../../vault/src/sealed"
import type { Handed, Id, LivePlace, Look, Order, OrderReport, PlaceId, PlaceState, Release, StepLine, Target, TargetFacts, TargetRef } from "../../contract"
import { spelled, Stop } from "../words"

/** One run, as the repository tells it. Everything in it is only data. */
export type WorkflowRun = { id: string; commit: string; ref: string; state: "waiting" | "running" | "passed" | "failed"; began: number }
export type Reads = {
  /** The workflow files that are there, by name. */
  files(): Promise<Record<string, string>>
  runs(file: string): Promise<WorkflowRun[]>
  /** The commit that a tag points to. Null: there is no such tag. */
  tag(name: string): Promise<string | null>
  visit(url: string): Promise<{ status: number; body: string }>
}
export const tagOf = (release: Id): string => `daychain/release-${release}`

/** Which workflows can be started by hand, and the inputs that they ask for. */
export function startable(files: Record<string, string>): { file: string; inputs: string[] }[] {
  return Object.entries(files).flatMap(([file, text]) => {
    let body: unknown
    try { body = Bun.YAML.parse(text) } catch { return [] }
    // YAML 1.1 reads the word "on" as true, so both are looked at.
    const on = (body as Record<string, unknown> | null)?.on ?? (body as Record<string, unknown> | null)?.true
    const has = on === "workflow_dispatch" || (Array.isArray(on) && on.includes("workflow_dispatch")), how = typeof on === "object" && on !== null && !Array.isArray(on) ? (on as Record<string, { inputs?: object } | null>) : null
    if (!has && !(how && "workflow_dispatch" in how)) return []
    return [{ file, inputs: Object.keys(how?.workflow_dispatch?.inputs ?? {}) }]
  })
}

const word = (text: string) => `'${text.replaceAll("'", `'\\''`)}'`
/** The file that the factory may propose. It takes the exact tag, checks the commit and starts one command. Nothing that is typed in reaches the shell as a command. */
export function workflowFile(o: { command: string[]; input?: string; secrets?: string[] }): string {
  const input = o.input ?? "release"
  if (!o.command.length || o.command.some(part => /[\0\r\n]/.test(part))) throw new Stop("The command for the workflow has to be a list of words.")
  const line = o.command.map(word).join(" ")
  // GitHub does this in the whole file before any shell sees it. Quotes do not stop it, and it could put a secret or typed text into the command.
  if (line.includes("${{")) throw new Stop('The command for the workflow has "${{" in it, and GitHub would fill it in. Let the command read a setting instead.')
  if (!/^[a-z][a-z0-9_-]{0,30}$/.test(input) || (o.secrets ?? []).some(name => !/^[A-Z][A-Z0-9_]{0,99}$/.test(name))) throw new Stop("An input or a secret of the workflow has a name that cannot be used.")
  return `# Puts one release of this product live. Started by hand, or by a person's yes in Daychain.
name: Put live
on:
  workflow_dispatch:
    inputs:
      ${input}:
        description: Number of the release, for example 14
        required: true
        type: string
permissions:
  contents: read
concurrency:
  group: daychain-live
  cancel-in-progress: false
jobs:
  live:
    runs-on: ubuntu-latest
    timeout-minutes: 30
    steps:
      - name: Take exactly this release
        env:
          RELEASE: \${{ inputs.${input} }}
          TOKEN: \${{ github.token }}
        run: |
          case "$RELEASE" in *[!0-9]*|"") echo "A release is a number."; exit 1 ;; esac
          git init -q .
          git -c "http.extraHeader=Authorization: Basic $(printf 'x-access-token:%s' "$TOKEN" | base64 -w0)" fetch -q --depth 1 "$GITHUB_SERVER_URL/$GITHUB_REPOSITORY" "refs/tags/daychain/release-$RELEASE"
          git checkout -q FETCH_HEAD
          test "$(git rev-parse HEAD)" = "$GITHUB_SHA" || { echo "Start this workflow on the tag of the release."; exit 1; }
      - name: Put it live
        run: ${JSON.stringify(line)}
${(o.secrets ?? []).length ? `        env:\n${o.secrets!.map(name => `          ${name}: \${{ secrets.${name} }}`).join("\n")}\n` : ""}`
}

type Kept = { order: Extract<Order, { do: "live" | "back" }>; at: number; release: { id: Id; commit: string; looks: Look[]; name: string }; done: OrderReport | null }

export function workflowTarget(ref: Extract<TargetRef, { kind: "workflow" }>, o: { reads: Reads; home: string; place(id: PlaceId): LivePlace | null; release(project: string, id: Id): Release | null; now?(): number }): Target {
  const now = o.now ?? Date.now, folder = join(o.home, "workflow"), file = join(folder, `${ref.repository.replace(/[^A-Za-z0-9.-]/g, "_")}-${ref.file.replace(/[^A-Za-z0-9.-]/g, "_")}.json`)
  const read = (): Record<Id, Kept> => (existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as Record<Id, Kept>) : {})
  const save = (all: Record<Id, Kept>) => { mkdirSync(folder, { recursive: true, mode: 0o700 }); writeWhole(file, Buffer.from(JSON.stringify(all))) }
  const line = (step: StepLine["step"], state: StepLine["state"], says: string): StepLine => ({ step, state, at: now(), ms: null, says })
  const report = (kept: Kept, state: OrderReport["state"], says: string, needs: string | null, steps: StepLine[] = []): OrderReport => ({ id: kept.order.id, place: kept.order.place, state, steps, says, needs, again: false, found: null })

  async function look(kept: Kept): Promise<OrderReport> {
    if (kept.done) return kept.done
    const { release, order } = kept, tag = tagOf(release.id), at = await o.reads.tag(tag)
    const todo = `Set the tag ${tag} on the commit ${release.commit}, and start the workflow ${ref.file} on this tag with ${ref.input} = ${release.id}.`
    if (at === null) return report(kept, "waiting", "It waits for the workflow to be started.", todo)
    if (at !== release.commit) return report(kept, "waiting", `The tag ${tag} points to another commit, so a run of it would put something else live.`, `Move the tag ${tag} to the commit ${release.commit}.`)
    // One of before counts for nothing, and neither does one of another commit, whatever its name is.
    const runs = (await o.reads.runs(ref.file)).filter(run => run.commit === release.commit && run.ref === tag && run.began >= kept.at - 60_000).sort((a, b) => b.began - a.began), run = runs[0]
    if (!run) return report(kept, "waiting", "It waits for the workflow to be started.", todo)
    if (run.state === "waiting" || run.state === "running") return report(kept, "running", "The workflow is running.", null, [line("switch", "begun", "The workflow is running.")])
    const ended = (state: OrderReport["state"], says: string, needs: string | null, steps: StepLine[]) => { const done = report(kept, state, says, needs, steps); save({ ...read(), [order.id]: { ...kept, done } }); return done }
    if (run.state === "failed") return ended("failed", "The workflow ended with an error. Nobody here can see what is live now.", "Look at the run in the repository.", [line("switch", "failed", "The workflow ended with an error.")])
    const place = o.place(order.place), host = place?.addresses[0]?.host
    if (!host) return ended("done", "The workflow ended well. Whether the product works could not be seen, because no address is known.", null, [line("switch", "done", "The workflow ended well."), line("after", "skipped", "No address is known.")])
    for (const { path, holds } of release.looks) {
      const page = await o.reads.visit(`https://${host}${path}`).catch(() => null)
      if (!page || page.status >= 400 || (holds !== null && !page.body.includes(holds))) return report(kept, "running", `The workflow ended well, but the page ${path} is not right yet.`, null, [line("switch", "done", "The workflow ended well."), line("after", "begun", page ? `It answered ${page.status}.` : "It did not answer.")])
    }
    return ended("done", `The workflow ended well, and the address answers. Which version answers cannot be seen from outside.`, null, [line("switch", "done", "The workflow ended well."), line("after", "done", `${host} answers.`)])
  }

  return {
    ref,
    async look(): Promise<TargetFacts> {
      const found = startable(await o.reads.files()), mine = found.find(one => one.file === ref.file), fits = mine?.inputs.includes(ref.input) ?? false
      return {
        at: now(), ok: fits, system: null, ports: [],
        lines: [{ what: "Workflow", ok: fits, found: mine ? (fits ? `${ref.file} can be started by hand.` : `${ref.file} has no input called ${ref.input}.`) : `${ref.file} is not there or cannot be started by hand.${found.length ? ` These can: ${found.map(one => oneLine(one.file, 80)).join(", ")}.` : ""}`, fix: fits ? null : "The factory can propose this file. It needs your yes." }],
        can: { trial: false, withoutGap: false, goBack: "by_doing_it_again", copyData: false, domains: false, logs: false, watch: false },
      }
    },
    // The workflow takes the commit itself.
    async bring() {},
    async order(order: Order, _handed: Handed): Promise<OrderReport> {
      const all = read(), known = all[order.id]
      if (known) { if (spelled(known.order) !== spelled(order)) throw new Stop("Another order has this number already."); return look(known) }
      if (order.do !== "live" && order.do !== "back") throw new Stop("A workflow can only put a release live, or put the one before live again.")
      if (order.do === "back" && order.data) throw new Stop("Daychain has no copy of the data there, so it cannot put one back.")
      const release = order.do === "live" ? order.release : o.release(order.place.split(".")[1]!, order.to)
      if (!release) throw new Stop("The release to go back to is not known any more.")
      const kept: Kept = { order, at: now(), release: { id: release.id, commit: release.commit, looks: release.how.looks, name: release.name }, done: null }
      save({ ...all, [order.id]: kept })
      return look(kept)
    },
    async report(id) { const kept = read()[id]; return kept ? look(kept) : null },
    async state(place): Promise<PlaceState | null> {
      const all = Object.values(read()).filter(kept => kept.order.place === place), lives = all.filter(kept => kept.done?.state === "done").sort((a, b) => a.at - b.at), live = lives.at(-1), last = all.sort((a, b) => a.at - b.at).at(-1), known = o.place(place)
      if (!known) return null
      const release = live && o.release(known.project, live.release.id), before = live && lives.filter(kept => kept.release.id !== live.release.id).at(-1)
      return {
        place, release: live?.release.id ?? null, since: live?.at ?? null, does: live ? "unknown" : "stopped", looked: 0, says: live ? "It was put live by the workflow. What happens there cannot be seen from here." : "Nothing is live here yet.",
        with: release ? { content: release.content, name: release.name, hosts: release.live.hosts, secrets: release.live.secrets, settings: { ...release.live.settings, ...known.settings }, limits: { ...release.live.limits, ...known.limits }, over: release.live.over, startMs: null } : null,
        left: all.filter(kept => kept.order.do === "back").map(kept => (kept.order as Extract<Order, { do: "back" }>).from), before: before ? { release: before.release.id, data: "kept", copy: null, wait: null } : null, settingsBefore: null, copied: null, faults: [], addresses: known.addresses, now: null, normal: null, order: last ? await look(last) : null,
      }
    },
    async *events() {},
    logs: async () => [],
    close: async () => {},
  }
}

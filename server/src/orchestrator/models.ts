// Which model speaks as the Orchestrator, and one reply of it. The models are those that the project's approved factory names for its foreman, from
// cheapest to strongest, over the same programs, sign-ins and keys that the project's engine uses. There is no model of our own: where nobody chose
// one, the chat says so. The first of them that can work answers, and the next one takes over only while nothing was said or done yet.

import { mkdirSync } from "node:fs"
import { join } from "node:path"
import type { HarnessProvider, ModelPick, Profile, SessionEvent } from "../../../engine/src/contract"
import { minimalEnv } from "../../../engine/src/harness/child"
import { claudeProvider } from "../../../engine/src/harness/claude"
import { codexProvider } from "../../../engine/src/harness/codex"
import { piProvider } from "../../../engine/src/harness/pi"
import { createSources } from "../../../engine/src/route/sources"
import { createHarnesses, type Harnesses } from "../../../engine/src/run/harnesses"
import { TALK_LIMITS } from "../../../engine/src/talk/types"
import { type Clock, systemClock } from "../../../engine/src/tools/clock"
import type { ResolvedFactory, ResolvedProject } from "../../../factory/src/contract"
import type { KeyRing } from "../engines/keys"
import type { Programs } from "../engines/programs"
import type { Id } from "../protocol"

/** The factory as an owner approved it, and the part of it that is this project. */
export type Approved = { id: Id; factory: ResolvedFactory; part: ResolvedProject }
/** Models for projects without factory files: engines that somebody else runs, and the example. Or for all, in tests. */
export type Given = { picks: ModelPick[]; harnesses?: HarnessProvider[] }

export type Asked = { system: string; brief: string; tools: { url: string; token: string }; on(event: Extract<SessionEvent, { type: "text" }>): void; /** Whether something was done already that must not be done twice. */ did(): boolean; /** Less than an answer usually has. */ most?: { usd?: number; minutes?: number } }
export type Ended = { how: "done" | "stopped" | "failed"; says: string; cost: number; model: string }
export type Reply = { done: Promise<Ended>; stop(): void }
export type Models = {
  /** The model that would answer first, for people. Or what is missing, in a sentence. */
  of(project: Id): { model: string } | { says: string }
  start(project: Id, asked: Asked, pick?: string | null): Reply
  /** What somebody can choose from for one conversation. */
  among(project: Id): string[]
}

const MINUTES = 5, TURNS = 40
/** One answer never costs more than this, whatever a task of the project may cost. */
const USD = TALK_LIMITS.quinAnswerUsd
export const nameOf = ({ harness, provider, model }: ModelPick): string => (provider ? `${provider}/${model}` : model ? `${harness}/${model}` : harness)

export function openModels(o: { home: string; approved(project: Id): Approved | null; keys: KeyRing; programs: Pick<Programs, "childEnv">; given?: Given | null; /** Models of tests in the place of the programs. */ harnesses?: HarnessProvider[]; clock?: Clock; minutes?: number }): Models {
  const clock = o.clock ?? systemClock(), scratch = join(o.home, "run", "chat"), known = new Map<Id, { of: string; harnesses: Harnesses; sources: ReturnType<typeof createSources> }>()

  function ladder(project: Id): { picks: ModelPick[]; profile: Pick<Profile, "providers" | "models" | "roles" | "budgets"> | null } {
    const found = o.approved(project)
    if (found) return { picks: found.part.profile.roles.orchestrator, profile: found.part.profile }
    return { picks: o.given?.picks ?? [], profile: null }
  }
  /** Kept for as long as the factory says the same, so that a program is looked at once and not for every word. */
  function setUp(project: Id): { harnesses: Harnesses; sources: ReturnType<typeof createSources> } {
    const { picks, profile } = ladder(project), of = JSON.stringify([picks, profile?.providers, profile?.models]), before = known.get(project)
    if (before?.of === of) return before
    mkdirSync(scratch, { recursive: true, mode: 0o700 })
    const sources = createSources({
      providers: profile?.providers ?? {}, models: profile?.models ?? {}, clock,
      // Asked for at the moment of use: somebody may have given it a minute ago.
      async key(name) { const now = o.approved(project); return now ? (await o.keys.of({ id: now.id, approved: now.factory }, now.part.id)).values[name] ?? null : null },
    })
    const around = o.programs.childEnv(), env = minimalEnv(around), shared = { scratch, clock, sources }, home = around["HOME"] ?? "", server = process.platform === "linux", claude = around["DAYCHAIN_CLAUDE_HOME"] || (server ? join(home, ".claude") : null)
    // The same places as in engine/src/host.ts, so that the chat uses the sign-in that the work uses.
    const programs: Record<string, () => HarnessProvider> = {
      claude: () => claudeProvider({ ...shared, env: claude ? { ...env, CLAUDE_CONFIG_DIR: claude } : env, command: [around["DAYCHAIN_CLAUDE"] || "claude"] }),
      codex: () => codexProvider({ ...shared, env, command: [around["DAYCHAIN_CODEX"] || "codex"], home: around["DAYCHAIN_CODEX_HOME"] || (server ? join(home, ".codex") : join(o.home, "codex")) }),
      pi: () => piProvider({ ...shared, env, command: [around["DAYCHAIN_PI"] || "pi"] }),
    }
    const own = [...(o.harnesses ?? []), ...(o.given?.harnesses ?? [])], wanted = [...new Set(picks.map(({ harness }) => harness))]
    const harnesses = createHarnesses([...own, ...wanted.flatMap(name => (Object.hasOwn(programs, name) && !own.some(({ id }) => id === name) ? [programs[name]!()] : []))], clock.now), made = { of, harnesses, sources }
    known.set(project, made)
    return made
  }
  const NOBODY = "Nobody has chosen a model for this conversation yet. It uses the one that this project's factory names for its foreman, once the project is set up and an owner has approved it."

  return {
    of(project) { const first = ladder(project).picks[0]; return first ? { model: nameOf(first) } : { says: NOBODY } },
    among: project => ladder(project).picks.map(nameOf),
    start(project, asked, chosen = null) {
      const { picks, profile } = ladder(project), first = picks.find(pick => nameOf(pick) === chosen), order = first ? [first, ...picks.filter(pick => pick !== first)] : picks
      let halted = false, timeUp = false, halt = (): void => {}
      const minutes = Math.min(o.minutes ?? MINUTES, asked.most?.minutes ?? MINUTES), late = clock.after(minutes * 60_000, () => { halted = timeUp = true; halt() })

      async function work(): Promise<Ended> {
        const reasons: string[] = []
        let cost = 0
        if (!order.length) return { how: "failed", says: NOBODY, cost, model: "" }
        const { harnesses, sources } = setUp(project)
        await Promise.all([harnesses.look(), sources.look()])
        for (const pick of order) {
          if (halted) break
          const no = harnesses.refuses(pick) ?? harnesses.problem(pick.harness) ?? sources.missing(pick) ?? sources.unfit(pick)
          if (no) { reasons.push(no); continue }
          let said = false, how: Extract<SessionEvent, { type: "ended" }> = { type: "ended", why: "crash", detail: "" }
          const session = harnesses.use(pick).provider.start({ attempt: 0, pick, system: asked.system, brief: asked.brief, tools: asked.tools, limits: { minutes, turns: TURNS, usd: Math.min(USD, asked.most?.usd ?? USD, profile?.budgets.taskUsd ?? USD) } })
          halt = () => void session.stop("The person stopped it.")
          if (halted) halt()
          for await (const event of session.events) {
            if (event.type === "text" && event.delta && !halted) { said = true; asked.on(event) } else if (event.type === "usage") cost += event.cost
            else if (event.type === "ended") how = event
          }
          const model = nameOf(pick), end = (as: Ended["how"], says = ""): Ended => ({ how: as, says, cost, model })
          if (halted) return end("stopped")
          if (how.why === "final") return end("done")
          if (how.why === "limit" && said) return end("failed", "It took too long and was ended here.")
          reasons.push(`${model}: ${how.detail.split("\n")[0]!.slice(0, 300) || "it ended without a word."}`)
          if (said || asked.did()) return end("failed", `The model stopped in the middle. ${reasons.at(-1)}`)
        }
        return { how: halted ? "stopped" : "failed", says: halted ? "" : `${order.length === 1 ? "The model" : "None of the models"} chosen for this conversation ${order.length === 1 ? "cannot be used" : "can be used"} now. ${reasons.join(" ")}`, cost, model: nameOf(order[0]!) }
      }
      const done = work().catch((error: Error): Ended => ({ how: "failed", says: `The model could not be asked. ${error.message}`, cost: 0, model: "" }))
        .then((end): Ended => (timeUp ? { ...end, how: "failed", says: `It did not finish within ${minutes === 1 ? "a minute" : `${minutes} minutes`} and was stopped.` } : end)).finally(late)
      return { done, stop() { halted = true; halt() } }
    },
  }
}

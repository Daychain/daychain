// What an agent can ask for while it works: a decision of the one who leads, or
// of a person. How colleagues write to each other is in ../talk/exchange.ts.

import type { Crew, Grant, Id, ModelPick, Principal } from "../contract"
import type { CoreKernel, Store } from "../core"
import { systemText } from "../context/crew"
import { askGrant } from "../core/grants"
import { DATA_RULE, fenced } from "../plan/text"
import type { Talking } from "../talk"
import { Denied } from "../tools/result"
import type { TalkDeps } from "../tools/talk"
import type { Sessions } from "./sessions"

const LEAD: Principal = "agent:orchestrator-1"

export function createTalk({ store, kernel, sessions, crew, choose, talking }: { store: Store; kernel: CoreKernel; sessions: Sessions; crew: Crew | null; talking(): Pick<Talking, "exchanges" | "between"> | null; /** The model that leads, or null when none can be reached. */ choose(): ModelPick | null }): TalkDeps {
  return {
    reach: grant => { const talk = talking(); return talk?.between ? talk.exchanges.hint(grant) : null },
    say(grant, message) {
      const talk = talking()
      if (!talk) throw new Denied("Nobody can be written to now.")
      return talk.exchanges.say(grant, message)
    },

    async answer({ text, class: about }, grant: Grant) {
      const asking = sessions.askingOf(grant.attempt), { goal, task } = subject(grant), pick = choose()
      store.addMessage({ from: grant.actor, to: [LEAD], task: grant.task, kind: "question", body: text })
      const reply = asking && pick ? await asking.ask({
        role: "orchestrator", goal, task: grant.task, pick, system: systemText("orchestrator", crew), whole: true, grant: askGrant("orchestrator", grant.task),
        prompt: `A colleague (${grant.actor}) asks you to decide something about ${about.replaceAll("_", " ")} and waits for the answer.\n\n# The question\n${fenced("question", text, 4000)}\n\n# The task\n${fenced("task", task, 20_000)}\n\nDecide it. Answer in a few plain sentences, to them, with the reason. You cannot widen what the task allows. ${DATA_RULE}`,
      }) : null
      if (!reply?.ok || !reply.text.trim()) return "Nobody can answer right now. Choose what an experienced engineer would choose, go on, and say in your handover what you chose."
      const answer = reply.text.trim().slice(0, 4000)
      store.addMessage({ from: sessions.actorOf(reply.attempt), to: [grant.actor], task: grant.task, kind: "decision", body: answer })
      return answer
    },

    async raise(question, grant) {
      const result = kernel.ask({ ...question, goal: subject(grant).goal }, grant.actor)
      // The kernel says needsPerson when the question is open. It never belongs to a model from here on.
      return result.needsPerson ? { id: result.id! } : { refused: result.note }
    },
  }

  function subject(grant: Grant): { goal: Id; task: string } {
    const task = grant.task ? store.task(grant.task) : null
    if (!task) throw new Error(`${grant.actor} works on no task.`)
    return { goal: task.goal, task: JSON.stringify(task.spec, null, 1) }
  }
}

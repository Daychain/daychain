// What the service answers about improvements, with what only api/ knows around it: what a program may still spend, and what it began.

import type { MakeOwns } from "../kit"

export const improvementOwns: MakeOwns = kit => {
  const start = kit.brought("improvements.start"), turn = kit.brought("issues.switch"), texts = kit.brought("issues.preview"), repaired = kit.brought("improvements.repaired")
  if (!start || !turn || !texts || !repaired) return {}
  return {
    // The question showed the texts, and it is worth nothing any more when they are others. So the yes to it is what the switch wants to see.
    "issues.switch": {
      ...turn,
      async run(input, at) {
        if (!at.ask || !input.on || input.what === "reads" || input.seen !== undefined) return turn.run(input, at)
        const given = await texts.run({ project: input.project, what: input.what }, at)
        return turn.run({ ...input, seen: ("data" in given ? given.data : given).seen }, at)
      },
    },
    // Only a person can say that a repair is in use. When a program asked, a person has said yes to just that.
    "improvements.repaired": { ...repaired, run: (input, at) => repaired.run(input, at.ask && at.caller.kind === "program" ? { ...at, caller: { kind: "person", person: at.caller.person, signIn: "", surface: "command" } } : at) },
    "improvements.start": {
      ...start,
      // A person says yes to it, and it still counts towards the day of the program that asked.
      spends: async input => ({ goals: 1, usd: input.budgetUsd ?? null }),
      async run(input, at) {
        const budgetUsd = input.budgetUsd ?? at.budget ?? undefined, given = await start.run({ ...input, ...(budgetUsd === undefined ? {} : { budgetUsd }) }, at), improvement = "data" in given ? given.data : given
        if (at.caller.kind === "program" && improvement.goal) kit.programs.began(at.caller.program.id, { project: input.project, kind: "goal", id: improvement.goal, budget: budgetUsd ?? null, cost: 0 })
        return given
      },
    },
  }
}

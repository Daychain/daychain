// What comes along with Daychain: eight skills in our own words, each with the
// reason why it is there and a trial task that can show whether it helps. Few,
// because every skill that is offered takes attention from the work.

import type { Role } from "../contract"
import { headOf, isMap, textField } from "../plugins/text"
import cuttingAGoal from "./skills/cutting-a-goal/SKILL.md" with { type: "text" }
import designingAScreen from "./skills/designing-a-screen/SKILL.md" with { type: "text" }
import findingTheCases from "./skills/finding-the-cases/SKILL.md" with { type: "text" }
import guardingTheEdges from "./skills/guarding-the-edges/SKILL.md" with { type: "text" }
import makingSkills from "./skills/making-skills/SKILL.md" with { type: "text" }
import tracingAChange from "./skills/tracing-a-change/SKILL.md" with { type: "text" }
import tryingItLikeACustomer from "./skills/trying-it-like-a-customer/SKILL.md" with { type: "text" }
import updatingDependencies from "./skills/updating-dependencies/SKILL.md" with { type: "text" }
import type { Trial } from "./trial"
import { trial as planning } from "./trials/cutting-a-goal"
import { trial as screens } from "./trials/designing-a-screen"
import { trial as cases } from "./trials/finding-the-cases"
import { trial as edges } from "./trials/guarding-the-edges"
import { trial as skills } from "./trials/making-skills"
import { trial as tracing } from "./trials/tracing-a-change"
import { trial as walks } from "./trials/trying-it-like-a-customer"
import { trial as updates } from "./trials/updating-dependencies"

export type BoxSkill = { name: string; description: string; roles: Role[]; text: string; /** For people: what goes wrong without it. */ why: string; trial: Trial }
const skill = (text: string, trial: Trial, why: string): BoxSkill => {
  const { meta } = headOf(text), data = isMap(meta["metadata"]) ? meta["metadata"] : {}
  return { name: textField(meta, "name")!, description: textField(meta, "description")!, roles: (textField(data, "roles") ?? "").split(/[\s,]+/) as Role[], text, why, trial }
}

export const BOX: readonly BoxSkill[] = [
  skill(cuttingAGoal, planning, "Plans come in layers, so nothing can be tried until the last task is done, and what goals forget is found by customers."),
  skill(findingTheCases, cases, "Tests of the usual case stay green while the product is wrong at the edges."),
  skill(tracingAChange, tracing, "A review of the added lines misses what they break elsewhere, and what was taken away."),
  skill(tryingItLikeACustomer, walks, "Each promise holds once, in the right order. Real use is neither, and a message that says \"saved\" is not proof."),
  skill(designingAScreen, screens, "Screens are built for the full state only, with a look of their own, and cannot be used without a mouse."),
  skill(updatingDependencies, updates, "The newest version is taken because it is the newest. That lets in changed defaults and, at worst, bad code."),
  skill(guardingTheEdges, edges, "The same few holes come back in every product: somebody else's record, a path out of the folder, an address inside, a key in the log."),
  skill(makingSkills, skills, "Skills made by a model are often general advice that changes nothing. This one is also what the factory follows when it makes a skill for itself."),
]

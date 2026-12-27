// How a setting is written today. A few have an operation of their own. All others wait for settings.set, which is written
// against its form in the catalogue and is there by itself once the factory knows it.

import type { ChangeName, Input } from "../calls"

export type Door = {
  name: ChangeName
  input: (value: unknown, project: string) => Record<string, unknown>
  /** It belongs to the service and not to a project. */
  service?: true
  /** What the record wrote down for it, to say who changed it last. Null: another change of the same name. */
  said?: (detail: string) => { value?: unknown } | null
}

const is = <N extends ChangeName>(name: N, input: (value: unknown, project: string) => Input<N>, more: Pick<Door, "service" | "said"> = {}): Door => ({ name, input: input as Door["input"], ...more })

/** "garden-shop, step: merge, mode: ask": the record writes the fields of a call like this. */
const field = (detail: string, name: string): string | null => new RegExp(`(?:^|, )${name}: ([^,]*)`).exec(detail)?.[1] ?? null

type Step = Input<"autonomy.set">["step"]
// What it makes for itself has no door yet: autonomy.set does not know that step.
const STEPS: readonly Step[] = ["intake", "plan", "change", "merge", "lesson"]
type Service = Input<"factory.change_settings">
const SERVICE: Record<string, keyof Service> = { "service.zone": "zone", "service.port": "port", "service.address": "address", "service.computersMb": "computersMb", "service.bind": "bind", "service.hosts": "hosts", "service.localSignIn": "localSignIn", "service.updatesFrom": "updatesFrom", "service.copiesIn": "copiesIn", "service.copiesKept": "copiesKept" }

export function doorOf(key: string): Door | null {
  const step = STEPS.find((each) => key === `autonomy.${each}`)
  if (step)
    return is("autonomy.set", (value, project) => ({ project, step, mode: value as "ask" | "auto" }), {
      said: (detail) => (field(detail, "step") === step ? { value: field(detail, "mode") } : null),
    })
  if (key === "budgets.dayUsd") return is("limits.set", (value, project) => ({ project, dayUsd: value as number }), { said: () => ({}) })
  if (key === "improvements.way") return is("improvements.set", (value, project) => ({ project, way: value as "off" | "ask" | "itself" }))
  if (key === "improvements.daychain") return is("improvements.set", (value, project) => ({ project, daychain: value as boolean }))
  if (key === "service.name") return is("factory.rename", (value) => ({ name: String(value) }), { service: true, said: () => ({}) })
  const own = SERVICE[key]
  if (own) return is("factory.change_settings", (value) => ({ [own]: value }), { service: true, said: (detail) => (field(detail, own) === null ? null : {}) })
  return null
}

export const LAYERS = { project: "Only this project", factory: "The whole factory", organization: "Every factory of the organization", machine: "This computer", person: "Only you" } as const
export type LayerId = keyof typeof LAYERS
/** On which layers a value can be written, by where it is kept. The factory has the last word, and says no with a reason. */
export function layersOf(lives: string, self: boolean, shared: boolean): LayerId[] {
  if (lives === "factory" || lives === "choices" || lives === "blueprint") return shared ? ["project", "factory", "organization"] : ["project", "factory"]
  if (lives === "worker" || lives === "skill") return shared ? ["factory", "organization"] : ["factory"]
  if (lives === "repository" || lives === "runner") return ["project"]
  if (lives === "record") return [self ? "person" : "factory"]
  if (lives === "policy" || lives === "models" || lives === "places" || lives === "service") return ["machine"]
  return []
}

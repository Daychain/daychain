// Where a value comes from, in words. The service names the layer and the line of the file; who changed it and when stands in
// the record, which only owners can read.

import type { Output } from "../calls"
import { dayLabel } from "../format"
import type { Setting } from "./map"

type Told = Output<"settings.list">["items"][number]
export type Layer = Told["from"]

/** A value as it counts now. */
export type Held = {
  value: unknown
  /** "device": only in this app. "service": in the settings of the service, which does not say whether somebody chose it. */
  from: Layer | "device" | "service"
  /** The file and the line. */
  where: string | null
  /** It can only be read here. */
  locked: boolean
  /** The value that counts again when this one is taken back, where that is known without asking. */
  under?: { value: unknown }
  /** Who set it, and when. `name` is null for you. */
  by?: { name: string | null; at: number }
}

/** `shared`: the factory also builds on parts of somebody else, so what comes from a shared part need not come from Daychain. */
export function whence({ from, by }: Held, shared: boolean, now: number): string {
  if (by) return `${by.name ?? "You"}, ${day(by.at, now)}`
  switch (from) {
    case "daychain":
      return "As it came with Daychain"
    case "import":
      return shared ? "From the shared parts of this factory" : "As it came with Daychain"
    case "organization":
      return "From your organization"
    case "factory":
      return "Set for this factory"
    case "project":
      return "Set for this project"
    case "machine":
      return "Set on this computer"
    case "person":
      return "Set here in the app"
    case "device":
      return "Only on this device"
    case "service":
      return "In the settings of the service"
  }
}
const day = (at: number, now: number): string => {
  const said = dayLabel(at, now)
  return said === "Today" || said === "Yesterday" ? said.toLowerCase() : said
}

/** Who fixed it. Null: it can be changed. */
export function fixedBy(entry: Setting, held: Held | null): string | null {
  if (held?.from === "organization") return "Fixed by your organization"
  if (entry.page === "organization" && entry.who === "nobody") return "Only your organization can change this"
  if (entry.who === "nobody") return entry.lives.in === "program" ? "Fixed in Daychain" : "Follows from other settings"
  return held?.locked ? "Fixed where it was set" : null
}

const KEPT: Record<Setting["lives"]["in"], string> = {
  factory: "factory.yaml", repository: "factory.yaml", runner: "the files of the factory", worker: "the files of the factory", blueprint: "the files of the factory", skill: "the files of the factory",
  lock: "daychain.lock.json", policy: "the rules of this computer", models: "the names of models on this computer", places: "the list of folders of this computer", choices: "the choices of the owner",
  service: "the settings of the service", record: "the record of the factory", vault: "the vault", device: "this app", program: "Daychain itself",
}
/** Where it is kept, for the line under a setting that cannot be written from here. */
export const keptIn = ({ lives }: Pick<Setting, "lives">): string => KEPT[lives.in]

/** "It counts at once." The same sentences as the command has. */
export const WHEN: Record<Setting["from"], string> = {
  now: "It counts at once.",
  "next session": "Agents that start from then on go by it.",
  "next task": "It counts from the next task on.",
  "after your yes": "It counts after an owner has said yes.",
  restart: "It counts after the service was started again.",
}

/** What a person has to be. */
export const WHO: Record<Setting["who"], string> = {
  owner: "An owner of the factory",
  member: "Everybody who works here",
  machine: "Whoever owns this computer",
  self: "Each person for themselves",
  nobody: "Nobody",
}

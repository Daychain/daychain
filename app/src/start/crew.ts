// Who works in every factory. What there is comes from the factory; the words for what each one does are ours, and one that
// the factory made for itself says in its own words what it does.

import type { Item } from "../calls"

/** The order in which they come into a goal. The key is the name of the kind, as the factory writes it. */
const KNOWN: Record<string, { name: string; does: string }> = {
  foreman: { name: "Foreman", does: "Leads the work, and talks with you" },
  planner: { name: "Planner", does: "Writes down what done means" },
  explorer: { name: "Explorer", does: "Finds out what is there already" },
  tester: { name: "Tester", does: "Says beforehand when it is right" },
  coder: { name: "Coder", does: "Makes it" },
  senior: { name: "Senior", does: "Makes what is hard" },
  reviewer: { name: "Reviewer", does: "Reads what others made" },
  user_tester: { name: "User tester", does: "Tries it like a customer" },
  signer: { name: "Signer", does: "Has the last word on what is delicate" },
  rescuer: { name: "Rescuer", does: "Finds another way when one is stuck" },
}

export type Colleague = { id: string; name: string; does: string }

/** `parts`: null while they are not known. Then those are there that every factory begins with. */
export function crewOf(parts: readonly Pick<Item<"parts.list">, "name" | "about">[] | null): Colleague[] {
  const order = Object.keys(KNOWN)
  const there = parts?.length ? parts.map(({ name, about }) => ({ kind: name.split("/").at(-1)!, about })) : order.map((kind) => ({ kind, about: "" }))
  const at = (kind: string): number => (order.includes(kind) ? order.indexOf(kind) : order.length)
  return there
    .sort((a, b) => at(a.kind) - at(b.kind))
    .map(({ kind, about }) => {
      const known = Object.hasOwn(KNOWN, kind) ? KNOWN[kind]! : { name: (kind.charAt(0).toUpperCase() + kind.slice(1)).replace(/[-_]/g, " "), does: about.replace(/\.$/, "") }
      return { id: `${kind}-1`, ...known }
    })
}

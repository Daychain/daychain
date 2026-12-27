import { shortOf } from "./classes"
import type { Thing } from "./waiting"

/** What one of them is, in one line. */
export function lineOf(thing: Thing): { title: string; says: string } {
  const [title, says] =
    thing.kind === "question"
      ? [thing.question.title, shortOf(thing.question)]
      : thing.kind === "request"
        ? [thing.ask.does[0] ?? thing.ask.operation, thing.ask.by.kind === "person" ? "Asked with your sign-in, at another place" : `${thing.ask.by.name} asks for it${thing.ask.by.for && !thing.ask.by.name.includes(thing.ask.by.for) ? `, for ${thing.ask.by.for}` : ""}`]
        : thing.kind === "proposal"
          ? [thing.proposal.title, "Quin wants to do this"]
          : ["New rules for the factory", "They do not count before you say yes"]
  return { title, says: [thing.place, says].filter(Boolean).join(" · ") }
}

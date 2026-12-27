// What can go wrong between a connector and its service. The text is for people,
// and the agent gets it as the answer of its tool.

/**
 * - refused: Daychain itself did not send it.
 * - sign_in: the service wants to know who asks, or no longer takes the key.
 * - moved: it points to another address. That is never followed.
 * - gone: it no longer knows this connection. A new one helps.
 * - asks_back: it wants a word from a person in the middle of a call.
 */
export type Why = "refused" | "sign_in" | "forbidden" | "moved" | "busy" | "said_no" | "gone" | "no_answer" | "too_slow" | "too_large" | "not_mcp" | "asks_back" | "stopped"

/** Whether a change can have happened. no: nothing was sent. no_effect: it was sent, and the service says that it did not do it. maybe: nobody knows. */
export type Reached = "no" | "no_effect" | "maybe"

/** Words that are not ours. `said`: what the service answered. An agent gets it only marked as such, with failing() in words.ts. `last`: the end of what a program printed, or why it did not start. That is only for the owner. */
export type Others = { said?: string; last?: string }
export class Trouble extends Error {
  override readonly name = "Trouble"
  /** `challenge` is what the service said about signing in, for signin.ts. The message is in our words alone. */
  constructor(readonly why: Why, says: string, public reached: Reached = "maybe", readonly challenge: string | null = null, readonly others: Others = {}) { super(says) }
}
/** All of it, for the owner. What others said is in quotation marks. */
export const inFull = ({ message, others: { said, last } }: Trouble): string => `${message}${said ? ` It says: "${said}"` : ""}${last ? ` Its last words: "${last}"` : ""}`

type Refusal = { why: string; says: string }
/** What the vault's door throws. It is told by its form, because this folder uses only the contract of the vault. */
const isRefusal = (error: unknown): error is Refusal => typeof error === "object" && error !== null && !(error instanceof Trouble) && typeof (error as Partial<Refusal>).why === "string" && typeof (error as Partial<Refusal>).says === "string"

/** Everything that sending can throw, as one kind of trouble. The words of others are not taken over. */
export function troubleOf(error: unknown, host: string): Trouble {
  if (error instanceof Trouble) return error
  if (isRefusal(error)) return new Trouble(["missing", "sign_in_again", "ended"].includes(error.why) ? "sign_in" : "refused", error.says, "no")
  return new Trouble("no_answer", `${host} did not answer.`)
}

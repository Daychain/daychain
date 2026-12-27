// Every way in which a call can fail, once. A code never changes its meaning. `next` says what to do in words that a model can follow and
// pass on. `retry`: the same call can help later. The codes of shell/connect/contract/client-contract.ts are all here, with the same meaning.

/** `typed`: the same for a person at a terminal, who knows commands and no calls. `{command}` is the one that was typed and `{list}` the one that lists. */
export type ErrorRow = { status: number; title: string; next: string; typed?: string; retry: boolean }

const rows = {
  "signed-out": { status: 401, title: "Not signed in", next: "Sign in again: `daychain sign-in` for a person, `daychain connect <program>` for an agent.", typed: "Sign in again: daychain sign-in.", retry: false },
  "role": { status: 403, title: "Not allowed for this role", next: "Ask somebody with the role named here. No other call does the same.", typed: "Ask somebody with the role named here.", retry: false },
  "not-allowed": { status: 403, title: "Not given to this program", next: "An owner can give it with programs.give. Do not look for another way around it.", typed: "An owner can give it with daychain programs:give. Do not look for another way around it.", retry: false },
  "person-only": { status: 403, title: "Only a person can do this", next: "Tell the person what you need and which command or page does it. You cannot do or confirm it for them.", retry: false },
  "only-here": { status: 403, title: "Only at the factory's own door", next: "Use the command on the factory's computer, or through ssh. This is never answered to a page of the web.", retry: false },
  "limit": { status: 403, title: "Over the limit of this program", next: "Wait until the time given, or ask an owner for a higher limit with programs.change.", typed: "Wait until the time given, or ask an owner for a higher limit with daychain programs:change.", retry: true },
  "not-found": { status: 404, title: "Not there", next: "Look at the list of these things and use an id from it.", typed: "{list}", retry: false },
  "gone": { status: 410, title: "Not there any more", next: "Read the whole again, then go on from the new mark.", typed: "Look at how it stands now: daychain status.", retry: false },
  "changed": { status: 409, title: "It changed", next: "Read it again. `now` has it as it is. Then decide whether you still want the change.", typed: "Look at it again. Then decide whether you still want the change.", retry: false },
  "settled": { status: 409, title: "Already settled", next: "Nothing to do. `now` shows what was decided and by whom.", typed: "There is nothing to do any more.", retry: false },
  "running": { status: 409, title: "The same call is still running", next: "Wait a moment and ask again with the same key.", typed: "Wait a moment and try the same again.", retry: true },
  "on-hold": { status: 409, title: "Work is on hold", next: "factory.status says which reason and who can end it.", typed: "daychain status says for which reason, and who can end it.", retry: false },
  "not-now": { status: 409, title: "Not possible in this state", next: "The detail says in which state it is possible.", typed: "daychain status says how it stands, and what comes next.", retry: false },
  "wrong": { status: 400, title: "Something in the call is wrong", next: "`at` names the field. operations.get shows the right form with an example.", typed: "daychain help {command} shows what it takes.", retry: false },
  "key-needed": { status: 400, title: "A key is missing", next: "Send Idempotency-Key with a new random value, and the same value when you repeat this call.", typed: "Leave --key out and one is made.", retry: false },
  "key-used": { status: 422, title: "This key belongs to another call", next: "Use a new key for a new call.", typed: "Leave --key out and a new one is made.", retry: false },
  "if-needed": { status: 428, title: "Say what you saw", next: "Read it first, then send its `version` or `seen` with the call.", typed: "Look at it first, then give the version you saw with --if.", retry: false },
  "too-large": { status: 413, title: "Too much at once", next: "Send less, or in parts. The detail names the limit.", retry: false },
  "slow-down": { status: 429, title: "Too many calls", next: "Wait the seconds given in `retry`. calls.run does several things in one call, events.wait saves asking again and again.", typed: "Wait a little and try again. daychain wait saves asking again and again.", retry: true },
  "not-built": { status: 501, title: "Not possible yet", next: "The detail says what it waits for. Nothing else does the same. Tell the person.", typed: "Nothing else does the same yet.", retry: false },
  "refused": { status: 422, title: "The factory refused it", next: "The detail has the reason, in the words of the rule that refused it.", typed: "Change what the sentence above names and try it again. daychain help {command} shows what it takes.", retry: false },
  "engine-silent": { status: 503, title: "The engine of this project does not answer", next: "Reading still works from the record. factory.doctor shows the cause.", typed: "What is on record can still be read. daychain factory:doctor shows the cause.", retry: true },
  "outside-silent": { status: 502, title: "An outside service did not answer", next: "Try again later. The detail names the service.", retry: true },
  "protocol": { status: 400, title: "This version is not known", next: "Update Daychain on the side the detail names.", retry: false },
  "broken": { status: 500, title: "A fault in Daychain", next: "Try once more. If it stays, give the request number to whoever runs the factory.", retry: true },
} as const satisfies Record<string, ErrorRow>

export type ErrorCode = keyof typeof rows
export const errors: Record<ErrorCode, ErrorRow> = rows

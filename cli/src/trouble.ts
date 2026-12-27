import type { Problem } from "../../factory/src/contract"

/** How every command ends, for scripts. One number has one meaning, also in the commands of a server. `ends` says it in words. */
export const codes = { done: 0, failed: 1, usage: 2, needsYes: 3, notYet: 4, silent: 5, undone: 6, halfway: 7, stopped: 130, unread: 141 } as const
export const ends: Record<keyof typeof codes, string> = {
  done: "It is done",
  failed: "It is not done, or something has to be put right",
  usage: "The command was written wrongly, or an answer is missing",
  needsYes: "A person has to say yes first",
  notYet: "It is not so yet, and the time to wait is over",
  silent: "The factory does not answer",
  undone: "It was begun, did not work, and everything is back as it was",
  halfway: "It stopped halfway. The same command goes on from there",
  stopped: "You stopped it",
  unread: "Whoever read the answer went away before its end, as head does",
}

/** Something a person can put right: what happened, and what to do next. */
export class Trouble extends Error {
  constructor(message: string, readonly next: string, readonly code: number = codes.failed, readonly problems: Problem[] = []) { super(message) }
}
export const usage = (message: string, next: string): Trouble => new Trouble(message, next, codes.usage)

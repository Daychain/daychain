// What the factory says about how ready a project is, in the words for a person. It answers in sentences of its own, which
// name commands and operations. Those that are known get plain words here, and one that is new is shown as it is.

import type { Output } from "../calls"
import type { Fact } from "../ui/Facts"

export type ReadyLine = Output<"projects.readiness">["lines"][number]
export type Told = { what: string; ok: boolean; /** What is to do, or who does it. */ next: string | null; /** For who wants to know more. */ more: string | null }

type Rule = [form: RegExp, say: (found: RegExpExecArray, ok: boolean) => { what: string; next?: string | null; more?: string }]

const RULES: Rule[] = [
  [/^It is being copied/, () => ({ what: "It is being copied to the factory", next: "It goes on by itself." })],
  [/^Nobody has said in which folder it is/, () => ({ what: "Nobody has said where it is", next: "Add it again, with its folder or its address." })],
  [/^It is a git repository with a commit/, () => ({ what: "The factory has its copy, and every step can be taken back" })],
  [/^There is no git repository in (.+)\.$/, ([, folder]) => ({ what: "The factory cannot find its copy any more", next: "Add the project again.", more: `It was in ${folder}.` })],
  [/^Its repository has no commit yet/, () => ({ what: "There is nothing in it yet to begin from", next: "Add it again, or begin with something small." })],
  [/^Its factory files cannot be used/, () => ({ what: "What was agreed about the team cannot be read as it is", next: "Say it to Quin, or let somebody look who knows the files." })],
  [/^It begins with a small product/, () => ({ what: "It begins with something small that works and has a test" })],
  [/^Its questions are not answered yet/, () => ({ what: "It is not set up to its end", next: "Answer a few questions, and the team can begin." })],
  [/^An owner has said yes to its factory/, () => ({ what: "An owner agreed to what the team may do" })],
  [/^Its factory waits for an owner's yes/, () => ({ what: "Nobody has agreed yet to what the team may do", next: "An owner reads it and says yes." })],
  [/^It is tested with: (.+)$/, ([, how]) => ({ what: "Its own tests were found, and run with every change", more: `It is tested with: ${how}` })],
  [/^No tests were found|^Nobody has said how it is tested/, () => ({ what: "No tests were found", next: "The team writes them for each new thing. If there are some, say how they are run." })],
  [/^It starts with: (.+)$/, ([, how]) => ({ what: "It can be started, so the team can try it", more: `It starts with: ${how}` })],
  [/^Nobody has said how it starts/, () => ({ what: "Nobody knows yet how it is started", next: "The team can make it, but nobody can try it like a customer. Say how it starts." })],
  [/^Sealed computers can run here/, () => ({ what: "The team can work in computers that are closed off from yours" })],
  [/^Agents work in sealed computers/, () => ({ what: "The closed-off computers for the team do not run", next: "Start the container program on the computer of the factory, or install one." })],
  [/^The computer image (.+?) is not/, ([, image]) => ({ what: "The system for the closed-off computers is not there yet", next: "The factory fetches it once, after an owner agreed.", more: `It is ${image}.` })],
  [/^The computer image (.+?) is here/, ([, image]) => ({ what: "The system for the closed-off computers is there", more: `It is ${image}.` })],
  [/^(.+) is signed in\.?$/, ([, who]) => ({ what: `${who} is signed in` })],
  [/^Nobody is signed in to (.+?)\.?$/, ([, who]) => ({ what: `Nobody is signed in to ${who}`, next: "Sign in to it, or let another model do the work." })],
  [/^(.+) is not installed/, ([, who]) => ({ what: `${who} is not on the computer of the factory`, next: "Put it there, or let another model do the work." })],
  [/^The keys it needs are there/, () => ({ what: "The keys that it needs are in the vault" })],
  [/^\w+\.md tells/, () => ({ what: "It says itself how to work in it" })],
  [/^No file tells agents/, () => ({ what: "Nothing in it says how to work in it", next: "The team finds out by reading, and writes down what it learns." })],
]

export function tell({ what, ok, next }: ReadyLine): Told {
  for (const [form, say] of RULES) {
    const found = form.exec(what)
    if (!found) continue
    const said = say(found, ok)
    return { ok, what: said.what, next: ok ? null : (said.next ?? next), more: said.more ?? null }
  }
  return { ok, what: what.replace(/\.$/, ""), next: ok ? null : next, more: null }
}

const LEVELS: Record<Output<"projects.readiness">["level"], string> = {
  "not-yet": "The team cannot work here yet.",
  basic: "The team can work here. Some things would help it.",
  good: "The team can work here well.",
  "very-good": "Everything is there that the team needs.",
}
export const levelOf = (level: Output<"projects.readiness">["level"]): string => LEVELS[level]

/** The little that matters when a project is new: whether it can be tried and tested, and what it needs. Only what was found is said. */
const FOUND: readonly (readonly [name: string, form: RegExp, says: string])[] = [
  ["It starts", /^It starts with/, "I found how. The team can try it like a customer"],
  ["It starts", /^Nobody has said how it starts/, "I did not find out how"],
  ["Its checks", /^It is tested with/, "I found them. They run with every change"],
  ["Its checks", /^It begins with a small product/, "One, for the small thing that it begins with"],
  ["Its checks", /^No tests were found|^Nobody has said how it is tested/, "I found none. The team writes them for each new thing"],
  ["It needs", /^The keys it needs are there/, "Keys, and they are in the vault"],
]
export const factsOf = (lines: readonly ReadyLine[]): Fact[] => FOUND.flatMap(([name, form, says]) => (lines.some(({ what }) => form.test(what)) ? [[name, says] as const] : []))

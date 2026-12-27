// The way of a wish through the factory. The steps for an owner are ours; who does each one, with which model, and whether
// somebody is asked, comes from the factory. For an engineer every stage of the factory's own file stands below, also one that
// this app has no words for.

/** A stage as the engine knows it. `role`: whose seat does it, "coder" of "coder-2". Null: the factory itself does it. */
export type Stage = { name: string; role: string | null; gets: string; gives: string; then: string }

/** What goes in and comes out of the stages that every factory begins with. */
export const STAGES: Readonly<Record<string, Stage>> = {
  understand: { name: "Understand", role: "explorer", gets: "Your wish, in your own words", gives: "What is there already, where it is, and what is still unclear", then: "Agree. A question is answered at once" },
  agree: { name: "Agree", role: "foreman", gets: "Your wish, and what is there already", gives: "A numbered list of what a person can see the product do, each with the proof it needs", then: "Plan, once it is agreed" },
  plan: { name: "Plan", role: "planner", gets: "The agreed list", gives: "Small tasks. Each names its points, the files it may change and what it has to pass", then: "Test. Build, when no test could show the difference" },
  test: { name: "Test", role: "tester", gets: "One task, and the points it serves", gives: "Tests that fail now, because the thing is not there yet", then: "Build. Rescue, when it cannot be tested as it is written" },
  build: { name: "Build", role: "coder", gets: "One task, its tests, and why an earlier try was sent back", gives: "The change, and a note of what is done, what is not and what was run", then: "Check. Take over, when it is stuck" },
  take_over: { name: "Take over", role: "senior", gets: "The task, its tests, and everything that was tried", gives: "The change, or what is wrong with the task", then: "Check. Rescue, when the task itself is wrong" },
  check: { name: "Check", role: null, gets: "The tests and the change, and nothing else that its makers left behind", gives: "What each check printed, and whether it passed", then: "Review. Back to Build, when a check failed" },
  review: { name: "Review", role: "reviewer", gets: "The task, the agreed points and the change. Not what its author says about it", gives: "A yes, or what goes wrong and where, with an example", then: "Land. Sign first, when it is delicate. Back to Build, when it is not right" },
  sign: { name: "Sign", role: "signer", gets: "The same as whoever read it, and what customers were promised", gives: "A yes that names what was looked at, or a no with an example", then: "Land, or back to Build" },
  land: { name: "Land", role: null, gets: "A change that passed every check and was found good", gives: "It is in the branch of the factory, never in the main one", then: "The next task. Try it, when none is left" },
  rescue: { name: "Rescue", role: "rescuer", gets: "The task, every try, and why each was sent back", gives: "A better or a smaller task, new tests, or why it is set aside", then: "Test or Build" },
  try: { name: "Try it", role: "user_tester", gets: "The agreed list and the running product. Never the code", gives: "For each point whether it holds, with its proof, and what felt wrong besides", then: "Report. What does not hold is repaired first" },
  report: { name: "Report", role: "foreman", gets: "The list with its proof, and what was decided on the way", gives: "What works now that did not before, and what is not proven", then: "The end. Agree, when you want something more" },
}

export type Step = {
  id: string
  name: string
  /** What happens there, in one or two sentences. */
  says: string
  /** The first one is who does it. The others come in when it is needed. */
  stages: readonly string[]
  /** What whoever does it may do, and may not. The engine holds to it, whatever somebody is told. */
  may: string
  gets: string
  /** Why a factory does it like this. */
  why: string
  /** Settings that say whether a person is asked here, each with what for. */
  asks?: readonly (readonly [key: string, what: string])[]
}

export const STEPS: readonly Step[] = [
  {
    id: "wish", name: "Your wish", stages: ["understand"],
    says: "Reads it, looks at what is there, and asks only what it cannot find out.",
    may: "Read the project. Change nothing",
    gets: "Your words, and the project as it is",
    why: "Much of what somebody would ask you stands in the project already. So it is looked up first, and you are asked only what nobody else can know.",
  },
  {
    id: "list", name: "The list", stages: ["agree", "plan"],
    says: "Writes what “finished” means. You agree, or change it. Then it is cut into small tasks.",
    may: "Read, plan and ask. Change nothing",
    gets: "Your wish, and what is there already",
    why: "“It works” only says what somebody believes. With a list of things that anybody can see, each with a proof, there is nothing to argue about at the end.",
    asks: [["autonomy.plan", "Whether the list is right, before the work begins"]],
  },
  {
    id: "tests", name: "Tests", stages: ["test"],
    says: "Writes the tests before the work is done, and shows that they fail without it.",
    may: "Write tests. Not the product",
    gets: "One task, and the points of the list that it serves",
    why: "A test that is written afterwards describes what was made, not what was asked for. Whoever makes it cannot change its tests.",
  },
  {
    id: "make", name: "Make", stages: ["build", "take_over", "rescue"],
    says: "Works in an own copy of the project, on a computer of its own, and runs every check before it hands over.",
    may: "Change the files of its task. Not the tests, and reach no address that you did not open",
    gets: "One task, its tests, and why an earlier try was sent back",
    why: "Each part of the project has one writer at a time, so nobody undoes what a colleague does. When something fails again and again, somebody looks whether the task is wrong, before a stronger model is asked.",
  },
  {
    id: "read", name: "Read", stages: ["review"],
    says: "Somebody who did not make it reads every change.",
    may: "Read, and send it back. Not write",
    gets: "The task, the list and the change. Not what its author says about it",
    why: "A model likes its own work, and overlooks its own mistakes more easily than those of another one.",
    asks: [["autonomy.change", "Whether each change is right, before it goes on"]],
  },
  {
    id: "sign", name: "Sign", stages: ["sign"],
    says: "Has the last word where a mistake is expensive: money, data, who may do what.",
    may: "Say yes or no. Nothing else",
    gets: "The same as whoever read it, and what customers were promised",
    why: "Most changes need one reader. Where a mistake would hurt somebody, a second one tries the dangerous cases, and nothing goes in without that yes.",
  },
  {
    id: "try", name: "Try", stages: ["try"],
    says: "Uses the finished product like a customer, for each point of the list.",
    may: "Open the test copy. Never see the code, and never the live one",
    gets: "The list, and the running product",
    why: "Something can pass every test and still be a page that does not open. So somebody who has never seen the code uses it.",
  },
]
/** The last step is yours, and nobody else does it. */
export const YOURS = {
  id: "yes", name: "Your yes",
  says: "Only what goes to customers, money, law, data and less protection.",
  why: "A factory that asks about everything has taken no work from you. What it decided without you stands on a list that you can read.",
  asks: [
    ["autonomy.publish", "Before something reaches your customers"],
    ["autonomy.merge", "Before finished work goes into the branch of the factory"],
    ["autonomy.intake", "Before a report from outside becomes work"],
    ["autonomy.lesson", "Before the team is told what it learned"],
    ["autonomy.extend", "Before something goes in that the factory made for itself"],
  ],
} as const

const KNOWN = Object.keys(STAGES)
/** All stages that a factory has, in the order of the work. One that we have no words for stands at the end, with the name it has in the file. */
export function stagesOf(names: Iterable<string>): string[] {
  const at = (name: string): number => (KNOWN.includes(name) ? KNOWN.indexOf(name) : KNOWN.length)
  return [...new Set(names)].sort((a, b) => at(a) - at(b))
}
export const stageName = (stage: string): string => (Object.hasOwn(STAGES, stage) ? STAGES[stage]!.name : plain(stage))
export const seatOf = (stage: string): string | null => (Object.hasOwn(STAGES, stage) ? STAGES[stage]!.role : null)

/** "@daychain/failing-test-first" → "Failing test first". Whose it is stands beside it in words. */
export function plain(name: string): string {
  const last = (name.split("/").at(-1) ?? name).replace(/[-_]+/g, " ").trim()
  return last.charAt(0).toUpperCase() + last.slice(1)
}
/** The other way round: a name that a file can have. */
export const fileName = (title: string): string =>
  title.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60).replace(/-+$/, "")

const joined = new Intl.ListFormat("en-GB")
/** "Mara and Timo". */
export const sayAll = (names: readonly string[]): string => joined.format(names)
/** "Mara, Timo and 3 others". */
export function sayNames(names: readonly string[], most = 3): string {
  if (names.length <= most) return sayAll(names)
  return `${names.slice(0, most - 1).join(", ")} and ${names.length - most + 1} others`
}

/** Several things that each say one thing, as sentences behind each other. Like every line of a list it ends without a full stop. */
export const sentences = (...all: readonly (string | false | null | undefined)[]): string =>
  all
    .map((each) => (each || "").trim())
    .filter(Boolean)
    .map((each) => (/[.!?…]$/.test(each) ? each : `${each}.`))
    .join(" ")
    .replace(/(?<!\.)\.$/, "")

/** What a skill says about itself holds two things: what it is about, and when it helps. Its first sentence is enough for a list. */
export function firstSentence(text: string): string {
  const line = text.trim().split("\n")[0] ?? ""
  return /^.*?[.!?](?=\s|$)/.exec(line)?.[0] ?? line
}

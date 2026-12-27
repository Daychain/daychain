// The words of the app, one list, so that a thing has the same name on every screen. From section 2 of docs/product.md.
// The words for how something is (Working, Waits for you, Done) stand with their marks in states.ts.

type Word = {
  one: string
  many: string
  /** What it stands for, in words that go into a hint. */
  means: string
  /** What the code and other programs call it. These never stand on a screen. */
  not: readonly string[]
}

export const WORDS = {
  factory: { one: "Factory", many: "Factories", means: "One running Daychain with its own people, limits and record.", not: ["workspace", "engine"] },
  project: { one: "Project", many: "Projects", means: "What a factory works on.", not: ["workstream"] },
  goal: { one: "Goal", many: "Goals", means: "What should be true at the end.", not: ["mission", "order"] },
  wish: { one: "Wish", many: "Wishes", means: "Your own words, before they are a goal.", not: ["prompt"] },
  doneMeans: { one: "Done means", many: "Done means", means: "The list of promises you agreed with.", not: ["contract", "assertions"] },
  point: { one: "Point", many: "Points", means: "One line of what you agreed with.", not: ["assertion"] },
  proven: { one: "Proven", many: "Proven", means: "It was tried, and it holds.", not: ["pass"] },
  notRight: { one: "Not right", many: "Not right", means: "It was tried, and it does not hold.", not: ["fail"] },
  notProven: { one: "Not proven", many: "Not proven", means: "Nobody could see yet whether it holds.", not: ["unproven"] },
  proof: { one: "Proof", many: "Proof", means: "What was seen, and where.", not: ["evidence", "artifact"] },
  task: { one: "Task", many: "Tasks", means: "One piece of the plan.", not: ["ticket"] },
  try: { one: "Try", many: "Tries", means: "One run of a colleague at a task.", not: ["attempt"] },
  change: { one: "Change", many: "Changes", means: "What was made for one task.", not: ["diff", "patch", "pull request"] },
  sentBack: { one: "Sent back", many: "Sent back", means: "Somebody who read it found something.", not: ["refused", "rejected"] },
  inProject: { one: "In the project", many: "In the project", means: "Accepted, and part of it.", not: ["merged"] },
  testCopy: { one: "Test copy", many: "Test copies", means: "The product, running, only for you.", not: ["preview", "staging"] },
  live: { one: "Live", many: "Live", means: "What your customers have.", not: ["deployed"] },
  goBack: { one: "Go back", many: "Go back", means: "The version before is live again.", not: ["roll back"] },
  colleague: { one: "Colleague", many: "Colleagues", means: "An agent of the factory, by name.", not: ["worker", "seat"] },
  // The service gives him this name too. As soon as it can be another one, it comes from there, and only this line goes.
  lead: { one: "Quin", many: "Quin", means: "Who leads the work of a project, and talks with you.", not: ["foreman", "orchestrator"] },
  guest: { one: "Outside agent", many: "Outside agents", means: "An agent of somebody else, working here within limits.", not: ["MCP client"] },
  improvement: { one: "Improvement", many: "Improvements", means: "Something that should be better.", not: ["issue", "ticket"] },
  connection: { one: "Connection", many: "Connections", means: "Another service that the team may use.", not: ["integration", "connector"] },
  vault: { one: "Vault", many: "Vault", means: "Where keys and passwords are.", not: ["secrets store"] },
  limit: { one: "Limit", many: "Limits", means: "What may be used at most.", not: ["budget", "cap"] },
} as const satisfies Record<string, Word>

/** Sentences and labels that return on many screens. A button says what happens, and three dots mean that one more window follows. */
export const SAY = {
  more: "For who wants to know more",
  notNow: "Not now",
  neverMind: "Never mind",
  close: "Close",
  tryAgain: "Try again now",
  copyDetails: "Copy the details",
  somethingElse: "Something else",
  advised: "Advised",
  notYet: "Later",
  keepAsIs: "Keep it as it is",
  send: "Send",
  addFile: "Add a picture or a file",
  takeAway: "Take away",
  // Trouble, always in these three parts.
  stillWorks: "What still works",
  weDo: "What we do",
  youCan: "What you can do",
  // A yes that only a person can give.
  onlyYou: "This window comes from the app, and only you can press in it. No answer is never a yes.",
  // Something that looks like a key stands in a field where others read it.
  looksLikeKey: "This looks like a key or a password. It was not sent, because everybody in the talk could read it.",
  toVault: "Put it in the vault",
} as const

const NUMBERS = ["Nothing", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten"]
/** A number at the start of a sentence: "Four things wait for you". Above ten it is written in digits. */
export const inWords = (count: number): string => NUMBERS[count] ?? String(count)

/** How many of a thing, inside a sentence: "3 goals", "1 goal", "no goals". */
export const howMany = (count: number, word: keyof typeof WORDS): string => {
  const { one, many } = WORDS[word]
  return `${count === 0 ? "no" : count} ${(count === 1 ? one : many).toLowerCase()}`
}

/** How far the points of a goal are: "3 of 6 proven". */
export const provenOf = (proven: number, all: number): string => (all ? `${proven} of ${all} proven` : "Nothing agreed yet")

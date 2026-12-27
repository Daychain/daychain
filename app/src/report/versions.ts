// What a version brought, in the words of whoever uses it. At most four lines, the most useful first, and only what is really
// there: a line leads to it. Who makes a new version writes its lines here, above the last ones, and sets NEWEST in state.ts.

export type Line = { lead: string; says: string; /** The action that leads there. */ go: string; name: string }
export type News = { version: string; lines: readonly Line[] }

export const NEWS: readonly News[] = [
  {
    version: "0.1",
    lines: [
      { lead: "One question at a time.", says: "Home shows what waits for you in full, and you answer right there. The rest goes on.", go: "go.home", name: "Home" },
      { lead: "Say it once.", says: "One line in Improvements is enough when something is not right. You see what comes next, and why.", go: "go.improvements", name: "Improvements" },
      { lead: "Look into your factory.", says: "Who does each step, what they are told, and what a change would do before it holds.", go: "go.factory", name: "How this factory works" },
      { lead: "The flag.", says: "When Daychain itself is not right, you see every word and the picture before anything goes out.", go: "report", name: "Report a problem" },
    ],
  },
]

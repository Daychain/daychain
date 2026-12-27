// The list of improvements: from a report to better. Everything outside this folder uses this file and nothing else in here.
//
//   reports.ts       what comes in, from which source, and how it is cleaned
//   same.ts          which reports are about the same thing, joining and taking apart
//   order.ts         points, and the reason for each place in words
//   improvements.ts  the life of an improvement, as people, the foreman and the tracker change it
//   start.ts         when one may start, and the goal that is made of it
//   results.ts       what a goal gave, whether a number got better
//   progress.ts      what goes on by itself: goals, watching, going quiet, tidying up
//   public.ts        the only words that may leave
//   github.ts        the window on a tracker, with its own files beside it (github-README.md)
//   sources.ts       what the factory reports by itself, read from the engines. engines.ts: the engines, as factory.ts wants them
//   inlets.ts        addresses to which other services send reports. inlet-forms.ts: what each of them writes
//   calls.ts         the answers to improvements.*, signals.* and issues.* of api/. join.ts puts all of it into the service
//   store.ts         its tables. factory.ts: what it needs of the engine and the service. numbers.ts: every guess, in one place

export type { Factory, GoalNow, GoalOrder, Limits, Measured, News } from "./factory"
export type { About, Change, Fact, Improvement, Issue, Kind, Order, Proof, PublicText, Report, Said, Sample, Settings, Severity, Source, State, Taken, Try, Verdict, Way, Who, Whole } from "./types"
export { openLoop, type Loop, type LoopOptions } from "./loop"
export * as reports from "./reports"
export { type Connection, type GitHub, type Known, openGitHub, type Preview, type Text, type TrackerNews } from "./github"
export type { Inlets } from "./inlets"
export { joinLoop, type Joined, type JoinOptions, type LoopTelling } from "./join"

// A made-up factory for the tests of this page and for looking at what no factory can do yet. It keeps what is changed, so
// that a wish can be walked through to its end.

import type { Row } from "../connect/use"
import type { Wish, Usage } from "./wishes"

/** The rows of the table for what no factory can do yet. Taken from the catalogue; `way.test.ts` holds them against it. */
export const SOON = {
  "wishes.list": "get /wishes", "wishes.add": "once /wishes", "wishes.build": "once /wishes/{wish}/build owner", "wishes.settle": "once /wishes/{wish}/settle owner",
  "wishes.undo": "safe /wishes/{wish}/undo owner", "wishes.usage": "get /wishes/usage", "parts.test": "once /parts/{kind}/{name}/test owner",
} as const

type Asked = { method: string; path: string; body: Record<string, unknown> }
export const page = (items: readonly unknown[] = []) => ({ items, next: null, mark: null })

const wish = (id: string, title: string, state: Wish["state"], more: Partial<Wish> = {}): Wish => ({ id, title, times: 4, tasks: 3, state, made: null, ...more })
const made = (kind: NonNullable<Wish["made"]>["kind"], says: string[], trial: NonNullable<Wish["made"]>["trial"], needsYes = false): Wish["made"] => ({ kind, says, trial, needsYes, seen: `sha256:${kind}` })
const WISHES: readonly Wish[] = [
  wish("ws_1", "Dates and clocks", "in", { made: made("skill", ["How a test sets its own date, so that it also passes at the end of a month.", "Two tasks failed only on the last day of a month."], "better") }),
  wish("ws_2", "Prices end in two digits", "waiting", { times: 6, tasks: 4, made: made("check", ["A program that looks at every price on every page.", "It runs before a change is read."], "better", true) }),
  wish("ws_3", "Names of plants in Latin", "trying", { made: made("skill", ["Where the right name stands."], null) }),
  wish("ws_4", "Sizes of pictures", "collecting", { times: 2, tasks: 1 }),
  wish("ws_5", "How we name branches", "put_aside", { made: made("skill", ["How a branch is called."], "same") }),
]
const USED: readonly Usage[] = [
  { part: "skill dates-and-clocks", by: "factory", offered: 41, opened: 12, helped: 9 },
  { part: "skill short-mails", by: "person", offered: 18, opened: 1, helped: 0 },
  { part: "check prices", by: "factory", offered: 0, opened: 0, helped: 0 },
]

/** The wishes. Undefined: the question is about something else. */
export function wishFactory(no: (status: number, code: string, detail: string) => unknown) {
  const has = { wishes: structuredClone(WISHES) as Wish[], used: structuredClone(USED) as Usage[] }
  const answer = ({ method, path, body }: Asked): unknown => {
    const [, noun, id, what] = path.split("?")[0]!.split("/")
    if (noun !== "wishes") return undefined
    if (method === "GET") return page(id === "usage" ? has.used : has.wishes)
    if (!id) {
      const one = wish(`ws_${has.wishes.length + 1}`, String(body.what), "collecting", { times: 0, tasks: 0 })
      has.wishes.push(one)
      return one
    }
    const one = has.wishes.find((each) => each.id === id)
    if (!one) return no(404, "not-found", "This is not on the list any more.")
    if (what === "settle") {
      if (body.seen !== one.made?.seen) return no(409, "changed", "It is another one by now. Look at it again.")
      one.state = body.take ? "in" : "refused"
    } else if (what === "undo") one.state = "taken_out"
    else one.state = "making"
    return one
  }
  return { has, answer }
}

type Told = Row<"settings.list">
const setting = (key: string, value: unknown, more: Partial<Told> = {}): Told => ({ key, value, about: "", from: "daychain", where: null, locked: false, protected: false, ...more }) as Told
const worker = (name: string, names: string[], stages: string[], more: Partial<Told> = {}): Told[] => [
  setting(`workers/${name}/instructions`, `You are the ${name.split("/").at(-1)}.`, more), setting(`workers/${name}/names`, names, more), setting(`workers/${name}/model`, "claude-code/sonnet"),
  ...stages.map((stage) => setting(`blueprint/${stage}/worker`, name)),
]
/** The settings of a small factory: four colleagues, two skills, and what is asked. */
export const TOLD: readonly Told[] = [
  ...worker("@daychain/planner", ["Grace"], ["plan"]), ...worker("@daychain/coder", ["Mara", "Timo", "Iris"], ["build"]), ...worker("@daychain/reviewer", ["Greta", "Hal"], ["review"]), ...worker("@daychain/senior", ["Ada"], ["take_over"]),
  setting("workers/@daychain/coder/voices", { Mara: { is: "Quick and practical.", sounds: ["Yep, that was me."] }, others: { is: "Likes small, clean work.", sounds: [] } }),
  setting("skills/short-mails", "How we write mails. Use it when you write to a customer.", { from: "factory", where: "skills/short-mails/SKILL.md" }), setting("skills/short-mails/roles", ["coder", "senior"]),
  setting("skills/@daychain/handing-over", "How to hand work to the next one."), setting("skills/@daychain/handing-over/roles", ["planner", "coder", "senior"]),
  setting("autonomy.plan", "ask"), setting("autonomy.change", "auto"), setting("autonomy.publish", "ask"), setting("autonomy.merge", "auto"), setting("autonomy.lesson", "auto"), setting("autonomy.extend", "auto"),
]
/** What a person said, as the memory has it. */
export const note = (id: string, words: string, more: object = {}): Row<"memory.find"> =>
  ({ id, project: "shop", kind: "decision", title: words, body: words, status: "current", scope: ["**"], by: { kind: "person", id: "anna", name: "Anna", for: null }, evidence: [], at: Date.now() - 60_000, version: `v-${id}`, objection: null, ...more }) as unknown as Row<"memory.find">

// The played agents of the made-up factory. They work through the real engine: its tools, its checks, its judges and its
// record. What they write stands in garden.ts.

import { createHash } from "node:crypto"
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import type { ComputerDriver } from "../../../engine/src/contract"
import type { Engine } from "../../../engine/src/engine"
import type { UserTest } from "../../../engine/src/run/goal"
import { type Cast, finish, GOOD, type Seat } from "../../../engine/test/engine/support"
import { idOf, type Piece, promisesOf, QUESTIONS, testFileOf, type Wish } from "./garden"

const PICTURES = join(import.meta.dir, "pictures")
/** Where agents stop until somebody tells them to go on. */
export function createStops() {
  type Order = "go" | "question"
  const waiting = new Set<(order: Order) => void>()
  return {
    /** How many stand still. */
    count: () => waiting.size,
    /** Until somebody says what is next, or the session ends. */
    next: (signal: AbortSignal): Promise<Order> =>
      new Promise((resolve, reject) => {
        const hear = (order: Order): void => {
          waiting.delete(hear)
          resolve(order)
        }
        waiting.add(hear)
        signal.addEventListener("abort", () => {
          waiting.delete(hear)
          reject(new Error("The session was stopped."))
        })
      }),
    /** Tells the first that stands still. False: nobody does. */
    tell(order: Order): boolean {
      const [first] = waiting
      first?.(order)
      return !!first
    },
  }
}

export function createTeam({ engine, now, pass, stops, wishes }: { engine: () => Engine; now: () => number; pass: (minutes: number) => void; stops: ReturnType<typeof createStops>; wishes: Wish[] }) {
  const pieces = wishes.flatMap((wish) => wish.pieces)
  /** Promises that do not hold the next time somebody tries them, by their id. */
  const broken = new Map<string, { seen: string; picture: string }>()
  for (const wish of wishes) if (wish.fails) broken.set(idOf(wish, wish.fails.promise), wish.fails)
  /** A test, by its own words, holds when these lines are in the file that it is about. */
  const tests = new Map(pieces.map((piece) => [piece.test, { file: piece.file, lines: piece.code, says: piece.accept[0]! }]))
  let asked = 0

  const wishOf = (seat: Seat): Wish => {
    const attempt = engine().read.attempt(seat.spec.attempt)!
    const goal = engine().read.goal(attempt.goal)!
    return wishes.find((wish) => wish.title === goal.title) ?? plain(goal.title, goal.body)
  }
  const pieceOf = (seat: Seat): Piece => {
    const { title, paths } = seat.spec_!
    const piece = pieces.find((each) => each.file === paths[0])
    return piece?.title === title ? piece : repair(seat, piece)
  }

  /** Whatever somebody else wishes for while the factory runs is made in one part. */
  function plain(title: string, text: string): Wish {
    const known = wishes.find((wish) => wish.title === title)
    if (known) return known
    const n = wishes.length + 1
    const wish: Wish = {
      title, text, area: `WISH${n}`, assumptions: [],
      promises: [
        { title: "People find it", behaviour: "A person opens the shop and sees it on the first page.", picture: "search-found.png", seen: "It was on the first page." },
        { title: "It works the first time", behaviour: "The person presses it and sees that it was done.", picture: "cancel-done.png", seen: "One press was enough, and the page said so." },
        { title: "It works on a phone", behaviour: "The person opens the same page on a phone and can press everything with a thumb.", picture: "search-found.png", seen: "Everything could be pressed on a phone." },
        { title: "A mistake is said in words", behaviour: "The person leaves a field empty and sees a sentence that says which one.", picture: "search-none.png", seen: "The page named the field that was empty." },
      ],
      pieces: [{ key: `wish${n}`, title: title.slice(0, 80), goal: text.slice(0, 300) || title, accept: ["It does what was asked for."], keeps: [1, 2, 3, 4], file: `src/wish/part${n}.ts`, code: `export const part${n} = ${JSON.stringify(title)}\n`, test: `test("it is there", () => {\n  expect(part${n}).toBeTruthy()\n})\n`, kickoff: "It is one small part. Please begin.", done: "It is there now.", stops: "made" }],
    }
    wishes.push(wish)
    pieces.push(...wish.pieces)
    for (const piece of wish.pieces) tests.set(piece.test, { file: piece.file, lines: piece.code, says: piece.accept[0]! })
    return wish
  }
  /** What the factory plans on its own because a promise did not hold. */
  function repair(seat: Seat, broken: Piece | undefined): Piece {
    const { title, goal, accept, paths } = seat.spec_!
    const lines = "/** What cannot be bought costs nothing here. */\nexport const costs = (plant: Plant): number => (plant.stock > 0 ? plant.price : 0)\n"
    const test = 'test("the sum leaves out what is sold out", () => {\n  expect([rose, { ...fern, stock: 0 }].map(costs)).toEqual([12, 0])\n})\n'
    tests.set(test, { file: paths[0]!, lines, says: accept[0]! })
    return { key: title, title, goal, accept, keeps: [], file: paths[0]!, code: `${broken?.code ?? ""}\n${lines}`, test: `${broken?.test ?? ""}\n${test}`, kickoff: "", done: "The sum leaves out what is sold out now.", stops: "made" }
  }

  /** What an agent asks next: something that nobody has to answer already. */
  function next() {
    const open = new Set(engine().read.questions().filter(({ answer }) => answer === null).map(({ question }) => question))
    return QUESTIONS.find(({ question }) => !open.has(question)) ?? QUESTIONS[asked++ % QUESTIONS.length]!
  }

  /** Stands still until it is told to go on. Meanwhile it can be told to ask something. */
  async function stop(seat: Seat): Promise<void> {
    while ((await stops.next(seat.signal)) === "question") await seat.call("ask", next() as never)
  }
  const work = (seat: Seat, minutes: number, use: { fresh: number; output: number; cost: number }): void => {
    pass(minutes)
    seat.usage(use)
  }

  const cast: Partial<Cast> = {
    contract: (seat) => {
      work(seat, 6, { fresh: 14_000, output: 2_600, cost: 0.11 })
      const wish = wishOf(seat)
      return { assumptions: wish.assumptions, assertions: promisesOf(wish) }
    },
    checker: (seat) => {
      work(seat, 3, { fresh: 9_000, output: 900, cost: 0.05 })
      return { assertions: wishOf(seat).promises.map((_, i) => ({ id: idOf(wishOf(seat), i + 1), test: "Open the shop, do what it says and compare what is on the page.", needs: [], aid: "", early: false, adds: [], testable: true, problem: "" })), missing: [] }
    },
    plan: (seat) => {
      work(seat, 5, { fresh: 21_000, output: 3_100, cost: 0.14 })
      const wish = wishOf(seat)
      return { tasks: wish.pieces.map((piece) => ({ key: piece.key, title: piece.title, goal: piece.goal, accept: piece.accept, paths: [piece.file], testPaths: [testFileOf(piece)], read: [], check: "test", fulfils: piece.keeps.map((promise) => idOf(wish, promise)), depends: piece.after ?? [], kind: "feature", difficulty: 2, kickoff: piece.kickoff })) }
    },
    async tester(seat) {
      const piece = pieceOf(seat)
      work(seat, 6, { fresh: 18_000, output: 1_900, cost: 0.08 })
      await seat.call("write", { path: seat.spec_!.testPaths[0] ?? testFileOf(piece), content: piece.test })
      await finish(seat, `I wrote down what has to be true: ${piece.accept[0]}`)
    },
    async coder(seat) {
      const piece = pieceOf(seat)
      work(seat, 9, { fresh: 46_000, output: 5_200, cost: 0.31 })
      await seat.call("read", { path: "README.md" })
      if (piece.asks && seat.nth === 1) await seat.call("ask", piece.asks as never)
      await seat.call("write", { path: seat.spec_!.paths[0]!, content: piece.code })
      if (piece.stops === "made" && seat.nth === 1) {
        seat.say(`I am at ${piece.title.toLowerCase()}. The first check passes, and I am looking at names with two words now.`)
        await stop(seat)
      }
      await seat.call("run", { check: "test" })
      work(seat, 4, { fresh: 12_000, output: 1_100, cost: 0.09 })
      await finish(seat, piece.done)
    },
    async reviewer(seat) {
      const piece = pieceOf(seat)
      work(seat, 5, { fresh: 24_000, output: 1_300, cost: 0.12 })
      if (piece.stops === "read" && seat.nth === 1) {
        seat.say("I read the search box now. The label is there. I try what happens when nothing is found.")
        await stop(seat)
      }
      return { verdict: "accept", why: "I read every line and tried it. It does what the task says, and nothing else.", earlier: [], findings: [] }
    },
    whole: () => ({ verdict: "accept", why: "The parts fit together, and nothing is there twice.", earlier: [], findings: [] }),
    orchestrator: () => "Do it the simplest way that keeps the promise. It can be changed later.",
  }

  /** Tries the promises and brings a picture for each. */
  const userTest: UserTest = async ({ assertions, revision, evidence, onUsage }) => {
    const id = `run-${crypto.randomUUID().slice(0, 8)}`
    const folder = join(evidence, id)
    mkdirSync(folder, { recursive: true })
    pass(8)
    const at = now()
    const all = wishes.flatMap((wish) => wish.promises.map((promise, i) => ({ id: idOf(wish, i + 1), ...promise })))
    const seen = assertions.map(({ id: assertion, title }) => {
      const held = all.find((each) => each.id === assertion)
      const wrong = broken.get(assertion)
      broken.delete(assertion)
      const picture = wrong?.picture ?? held?.picture ?? "search-found.png"
      copyFileSync(join(PICTURES, picture), join(folder, `${assertion}.png`))
      const bytes = readFileSync(join(PICTURES, picture))
      return { assertion, title, ok: !wrong, says: wrong?.seen ?? held?.seen ?? "It was there.", bytes }
    })
    void onUsage
    return {
      id, revision, startedAt: at - 8 * 60_000, endedAt: at, model: "user", cost: 0.19, discovered: [],
      verdicts: seen.map(({ assertion, ok, says }) => ({ assertion, result: ok ? ("pass" as const) : ("fail" as const), observed: says, evidence: [`e-${assertion}`] })),
      evidence: seen.map(({ assertion, title, bytes }) => ({ id: `e-${assertion}`, kind: "screenshot" as const, assertion, file: `${assertion}.png`, sha256: createHash("sha256").update(bytes).digest("hex"), bytes: bytes.length, at, note: title })),
    }
  }

  return {
    cast: { ...GOOD, ...cast },
    userTest,
    /** The next one who tries this promise finds that it does not hold. */
    breakPromise(assertion: string): void {
      broken.set(assertion, { seen: "The page came up, and the sentence was not on it.", picture: "cancel-late.png" })
    },
    /** A place where the checks are worked out here: a test holds when the file that it is about is as it should be. */
    checked: (driver: ComputerDriver): ComputerDriver => ({
      ...driver,
      async create(order) {
        const computer = await driver.create(order)
        const root = computer.recipe.workdir
        const read = (path: string): string => (existsSync(join(root, path)) ? readFileSync(join(root, path), "utf8") : "")
        return {
          ...computer,
          async exec(command, options) {
            if (command[0] !== "check") return computer.exec(command, options)
            const folder = join(root, "test")
            const written = existsSync(folder) ? readdirSync(folder).map((name) => read(`test/${name}`)).join("\n") : ""
            const faults = [...tests].filter(([test, { file, lines }]) => written.includes(test) && !read(file).includes(lines)).map(([, { file, says }]) => `${file}: "${says}" is not so yet.`)
            return { command, exitCode: faults.length ? 1 : 0, stdout: faults.join("\n") || "All tests passed.", stderr: "", truncated: false, timedOut: false, ms: 900 }
          },
        }
      },
    }),
  }
}

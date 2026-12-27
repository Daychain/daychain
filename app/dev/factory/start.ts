// The two ways of the mock with a real engine:
//
//   bun dev/mock.ts engine    one factory with a new project. What somebody wishes for is really planned, made and tried. Each
//                             part stands still while it is made, so that it can be looked at, until the order "go" comes.
//   bun dev/mock.ts goals     three factories. The first has goals in every state, a question and proof with pictures, the
//                             second a new project, and the third does not answer until it is told to come back.
//
// MOCK_PORT is the first port, 4195 when nothing is said. Each factory takes three: its door, its orders, and the service behind it.

import { type Factory, makeFactory, PEOPLE } from "./factory"
import { openFront } from "./front"

type Way = "engine" | "goals"
type Plan = { name: string; project: string; holds: "goals" | "new"; away?: true }
const WAYS: Record<Way, Plan[]> = {
  engine: [{ name: "Garden", project: "Garden shop", holds: "new" }],
  goals: [{ name: "Garden", project: "Garden shop", holds: "goals" }, { name: "Studio", project: "Booking page", holds: "new" }, { name: "Harbour", project: "Tide table", holds: "new", away: true }],
}

export const isWay = (word: string): word is Way => Object.hasOwn(WAYS, word)

export async function start(way: Way, first: number): Promise<void> {
  const open: { factory: Factory; front: ReturnType<typeof openFront>; name: string; port: number; says: string }[] = []
  let ending = false
  const end = async (): Promise<void> => {
    if (ending) return
    ending = true
    await Promise.all(open.map(({ factory, front }) => Promise.all([front.stop(), factory.stop()])))
    process.exit(0)
  }
  process.on("SIGINT", end).on("SIGTERM", end)

  console.log("It takes about half a minute until everything is there.")
  // Side by side, and each is known at once, so that all of them end when this ends.
  await Promise.all(WAYS[way].map(async ({ name, project, holds, away }, i) => {
    const port = first + i * 3
    const factory = await makeFactory({ name, project, port: port + 2, holds })
    const front = openFront({ port, factory, name })
    open[i] = { factory, front, name, port, says: away ? "away until it is told to come back" : factory.first }
    if (away) await front.order("away")
    if (ending) await Promise.all([front.stop(), factory.stop()])
  }))
  for (const { name, port, says } of open) console.log(`${name}: http://127.0.0.1:${port}, ${says}`)

  const [one, ...others] = open
  console.log(`
Sign in with ${Object.entries(PEOPLE).map(([word, [person, role]]) => `"${word}" (${person}, ${role})`).join(", ")}.
The app: VITE_DAYCHAIND=http://127.0.0.1:${one!.port}${others.length ? ` DAYCHAIN_FACTORIES="${others.map(({ name, port }) => `${name}=//127.0.0.1:${port}`).join(",")}"` : ""} npx vite

Orders, typed here or sent with: curl -X POST http://127.0.0.1:${one!.port + 1}/question
${await one!.front.order("help")}
${others.length ? `Another factory hears them with its name in front, for example "${others.at(-1)!.name.toLowerCase()} back", or at its own port: ${others.map(({ name, port }) => `${name} ${port + 1}`).join(", ")}.` : ""}`)

  for await (const line of console) {
    const [word = "", ...rest] = line.trim().split(/\s+/)
    if (!word) continue
    const other = open.find(({ name }) => name.toLowerCase() === word.toLowerCase())
    console.log(await (other ?? one!).front.order(other ? rest.join(" ") : line))
  }
  // No keyboard, as in the background: it goes on until it is stopped.
  await new Promise(() => {})
}

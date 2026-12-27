// What the made-up Garden shop builds: its goals, what is promised for each, and the parts it is made in. The engine that
// works through it is a real one. Only the models are played, by team.ts, and this is what they write.

import type { Assertion } from "../../../engine/src/contract"

/** One part of a goal, and the files that it leaves behind. */
export type Piece = {
  key: string
  title: string
  goal: string
  accept: string[]
  /** The numbers of the promises that it keeps. */
  keeps: number[]
  after?: string[]
  file: string
  code: string
  test: string
  /** What the one who planned it says to the one who makes it. */
  kickoff: string
  /** What the maker says at the end. */
  done: string
  /** Where it stops until somebody says "go": while it is made, or while it is read. */
  stops?: "made" | "read"
  /** What the maker asks a person first. */
  asks?: { question: string; class: string; advice: string; options: { label: string; leadsTo: string }[] }
}
export type Wish = {
  title: string
  text: string
  area: string
  assumptions: string[]
  /** `now`: when the trial begins, for one in which time goes by. */
  promises: { title: string; behaviour: string; picture: string; seen: string; now?: string }[]
  pieces: Piece[]
  /** Waits for a person's yes to its plan. */
  waits?: true
  /** Where it rests while the app is worked on: how many agents of the whole factory stand still then, and how many tasks are done. Left out: it is finished. */
  rests?: { stand: number; done: number }
  /** The number of the promise that does not hold the first time that it is tried. */
  fails?: { promise: number; seen: string; picture: string }
}

const code = (...lines: string[]): string => `${lines.join("\n")}\n`
const NEWS = { question: "May the newsletter go to everybody who ever ordered something?", class: "data_policy", advice: "Only to those who asked for it. The others gave their address for their order and not for this.", options: [{ label: "Only who asked for it", leadsTo: "The list begins empty, and a box at the checkout fills it." }, { label: "Everybody", leadsTo: "The first letter goes to all customers. Some of them will complain." }] }

export const WISHES: Wish[] = [
  {
    title: "Orders can be cancelled within an hour",
    text: "Somebody who ordered by mistake calls us today. They should be able to cancel it themselves within an hour, and get the money back.",
    area: "CANCEL",
    assumptions: ["The hour begins when the order is placed."],
    promises: [
      { title: "The button is there for an hour", behaviour: "A person opens an order that was placed ten minutes ago and sees a button with the words Cancel this order.", picture: "cancel-button.png", seen: "The order from ten minutes ago shows the button Cancel this order." },
      { title: "The order says that it is cancelled", behaviour: "The person presses Cancel this order, and the page says Order cancelled with the amount that is paid back.", picture: "cancel-done.png", seen: "After the press the page says Order cancelled, and that 34.50 is paid back." },
      { title: "After an hour the button is gone", behaviour: "A person opens an order that was placed two hours ago and sees the sentence This order is being packed, with no button to cancel it.", picture: "cancel-late.png", seen: "The order from two hours ago says that it is being packed. There is no button." },
      { title: "A cancelled order stays in the list", behaviour: "The person opens the list of their orders and sees the cancelled one with the word Cancelled beside it.", picture: "cancel-list.png", seen: "The list has the order with the word Cancelled." },
    ],
    pieces: [
      { key: "rule", title: "The rule of one hour", goal: "Decide in one place whether an order can still be cancelled.", accept: ["An order can be cancelled for sixty minutes and not a minute longer."], keeps: [1, 3], file: "src/orders/rule.ts", kickoff: "Please keep the hour in one place, because the page and the mail both need it.", done: "The rule stands in one place now, and both ends of the hour are tested.",
        code: code("const HOUR = 60 * 60 * 1000", "", "/** An order can be cancelled for one hour. */", "export function canCancel(order: { placed: number }, now: number): boolean {", "  return now - order.placed < HOUR", "}"), test: code('import { canCancel } from "../src/orders/rule"', "", 'test("the hour ends after sixty minutes", () => {', "  expect(canCancel({ placed: 0 }, 59 * 60 * 1000)).toBe(true)", "  expect(canCancel({ placed: 0 }, 60 * 60 * 1000)).toBe(false)", "})") },
      { key: "button", title: "The button on the order", goal: "Show the button while the hour lasts, and what happened after it was pressed.", accept: ["The page says what is paid back."], keeps: [2], after: ["rule"], file: "src/orders/page.ts", kickoff: "The rule is there already. Use it, and do not count the hour again.", done: "The button is on the page, and the page says how much is paid back.",
        code: code('import { canCancel } from "./rule"', "", "export function orderPage(order: Order, now: number): string {", '  if (order.cancelled) return `Order cancelled. ${order.total} is paid back.`', '  return canCancel(order, now) ? button("Cancel this order") : "This order is being packed."', "}"), test: code('test("the page says what is paid back", () => {', '  expect(orderPage({ ...order, cancelled: true }, 0)).toContain("34.50 is paid back")', "})") },
      { key: "list", title: "Cancelled orders in the list", goal: "Keep a cancelled order in the list, with a word that says so.", accept: ["The word Cancelled stands beside the order."], keeps: [4], after: ["rule"], file: "src/orders/list.ts", kickoff: "People look for it later, so it must not disappear.", done: "Cancelled orders stay in the list and say so.",
        code: code("export const listLine = (order: Order): string =>", '  [order.number, order.total, order.cancelled ? "Cancelled" : ""].filter(Boolean).join("  ")'), test: code('test("a cancelled order says so in the list", () => {', '  expect(listLine({ ...order, cancelled: true })).toContain("Cancelled")', "})") },
    ],
  },
  {
    title: "The basket remembers what is in it",
    text: "People put plants in the basket in the evening and come back the next day. The basket should still be full.",
    area: "BASKET",
    assumptions: ["The basket is kept for thirty days."],
    promises: [
      { title: "The basket is full the next day", now: "Tuesday 08:30", behaviour: "A person puts two plants in the basket, loads the page again the next day and sees both plants in the basket.", picture: "basket-full.png", seen: "Both plants were still in the basket the next day." },
      { title: "The number beside the basket is right", behaviour: "The person opens the start page again and sees the number 2 beside the basket.", picture: "basket-full.png", seen: "The number beside the basket was 2." },
      { title: "A plant that is sold out says so", behaviour: "A plant in the basket sold out overnight, and the person sees the words Sold out beside it.", picture: "basket-sold.png", seen: "The fern has the words Sold out beside it." },
      { title: "The sum leaves out what is sold out", behaviour: "With a plant for 12.00 and a sold-out one for 8.50 in the basket, the person sees the sum 12.00.", picture: "basket-sold.png", seen: "The sum was 12.00." },
    ],
    rests: { stand: 1, done: 2 },
    fails: { promise: 4, seen: "The sum was 20.50. It still counted the plant that is sold out.", picture: "basket-wrong.png" },
    pieces: [
      { key: "keep", title: "Keep the basket for thirty days", goal: "Keep what is in the basket between two visits.", accept: ["The basket is the same after the browser was closed."], keeps: [1, 2], file: "src/basket/keep.ts", kickoff: "Nothing about the person belongs in it, only the plants.", done: "The basket is kept for thirty days. Nothing about the person is in it.",
        code: code("const DAYS = 30", "", "export const keep = (basket: Basket): Kept => ({ plants: basket.plants, until: Date.now() + DAYS * 86_400_000 })"), test: code('test("the plants are kept", () => {', "  expect(keep({ plants: [fern, rose] }).plants).toHaveLength(2)", "})") },
      { key: "sold", title: "Sold-out plants in the basket", goal: "Say beside a plant in the basket that it is sold out.", accept: ["The words Sold out stand beside the plant."], keeps: [3, 4], after: ["keep"], file: "src/basket/lines.ts", kickoff: "Leave the plant in the basket, so that nobody wonders where it went.", done: "A plant that is sold out says so and stays in the basket.",
        code: code("export const basketLine = (plant: Plant): string =>", '  plant.stock > 0 ? `${plant.name}  ${plant.price}` : `${plant.name}  Sold out`'), test: code('test("a plant without stock says so", () => {', '  expect(basketLine({ ...fern, stock: 0 })).toContain("Sold out")', "})") },
    ],
  },
  {
    title: "Customers can search for plants",
    text: "People ask us for plants by name, often by the Latin one, and often with a typing mistake. They should find them on their own.",
    area: "SEARCH",
    rests: { stand: 3, done: 2 },
    assumptions: ["Only plants that are in the shop are searched, no pages of text."],
    promises: [
      { title: "A plant is found by its name", behaviour: "A person types fern into the search box and sees three ferns in the list.", picture: "search-found.png", seen: "Three ferns came up." },
      { title: "The Latin name works too", behaviour: "The person types Nephrolepis and sees the sword fern as the first plant.", picture: "search-found.png", seen: "The sword fern was the first in the list." },
      { title: "A typing mistake still finds it", behaviour: "The person types lavendar and sees four lavender plants.", picture: "search-found.png", seen: "Four lavender plants came up." },
      { title: "Nothing found says so", behaviour: "The person types bicycle and sees the sentence No plant has this name.", picture: "search-none.png", seen: "The page said No plant has this name." },
      { title: "Sold-out plants say so in the results", behaviour: "The person types rose, and the rose that is sold out has the words Sold out beside it.", picture: "search-found.png", seen: "The climbing rose had the words Sold out beside it." },
    ],
    pieces: [
      { key: "index", title: "Index of all plants", goal: "Put every plant into one index that is made anew when a plant changes.", accept: ["Every plant is in the index."], keeps: [1], file: "src/search/index.ts", kickoff: "Everything else stands on this, so please do it first and keep it small.", done: "All 412 plants are in the index. It is made anew when a plant changes.",
        code: code("export type Entry = { id: string; names: string[] }", "", "/** Every name under which somebody may look for a plant. */", "export const entryOf = (plant: Plant): Entry => ({ id: plant.id, names: [plant.name, plant.latin].map((name) => name.toLowerCase()) })", "", "export const makeIndex = (plants: Plant[]): Entry[] => plants.map(entryOf)"), test: code('test("every plant is in the index", () => {', "  expect(makeIndex(plants)).toHaveLength(plants.length)", "})") },
      { key: "latin", title: "Find plants by Latin name", goal: "Find a plant by its Latin name as well, old or new.", accept: ["Nephrolepis finds the sword fern."], keeps: [2], after: ["index"], file: "src/search/latin.ts", kickoff: "Many Latin names have an old form. The old one has to work too.", done: "Latin names work now, the old ones as well.",
        code: code("const OLD: Record<string, string> = { \"cineraria maritima\": \"jacobaea maritima\" }", "", "export const latinOf = (words: string): string => OLD[words.toLowerCase()] ?? words.toLowerCase()"), test: code('test("an old Latin name finds the plant", () => {', '  expect(latinOf("Cineraria maritima")).toBe("jacobaea maritima")', "})") },
      { key: "typing", title: "Typing mistakes still find the plant", goal: "Find a plant when one or two letters are wrong.", accept: ["Lavendar finds lavender."], keeps: [3], after: ["index"], stops: "made", file: "src/search/near.ts", kickoff: "Two letters at most. With three, people get plants that they never asked for.", done: "One or two wrong letters are fine now.",
        code: code("/** How many letters are different. */", "export function apart(a: string, b: string): number {", "  let wrong = Math.abs(a.length - b.length)", "  for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) wrong += 1", "  return wrong", "}", "", "export const isNear = (a: string, b: string): boolean => apart(a, b) <= 2"), test: code('test("a typing mistake is near", () => {', '  expect(isNear("lavendar", "lavender")).toBe(true)', '  expect(isNear("bicycle", "lavender")).toBe(false)', "})") },
      { key: "box", title: "Search box on the plant list", goal: "Put a box on the plant list that finds plants while somebody types.", accept: ["The box has a label.", "Nothing found says so."], keeps: [4], after: ["index"], stops: "read", file: "src/search/box.ts", kickoff: "Please give it a label that a screen reader can say.", done: "The box is on the plant list. It has a label, and says so when nothing was found.",
        code: code('import { makeIndex } from "./index"', "", "export function searchBox(plants: Plant[], words: string): string {", "  const found = makeIndex(plants).filter((entry) => entry.names.some((name) => name.includes(words.toLowerCase())))", '  return found.length ? list(found) : "No plant has this name."', "}"), test: code('test("nothing found says so", () => {', '  expect(searchBox(plants, "bicycle")).toBe("No plant has this name.")', "})") },
      { key: "soldout", title: "Sold-out plants in the results", goal: "Show sold-out plants in the way that was decided.", accept: ["A sold-out plant says so."], keeps: [5], after: ["index"], file: "src/search/stock.ts", kickoff: "I do not know what we want here. Please ask before you decide it.", done: "Sold-out plants are in the results, with a note.",
        code: code("export const resultLine = (plant: Plant): string =>", '  plant.stock > 0 ? plant.name : `${plant.name}  Sold out`'), test: code('test("a plant without stock has a note", () => {', '  expect(resultLine({ ...rose, stock: 0 })).toContain("Sold out")', "})"),
        asks: { question: "May search show plants that are sold out?", class: "promise", advice: "Show them with a note. People come back for a plant that they have seen, and nobody is surprised when the note is there.", options: [{ label: "Show them with a note", leadsTo: "The plant is in the list with the words Sold out." }, { label: "Leave them out", leadsTo: "Only plants that can be bought are found." }] } },
    ],
  },
  {
    title: "The start page loads in under a second",
    text: "On a phone the start page takes four seconds. Most people are gone by then.",
    area: "START",
    waits: true,
    assumptions: ["It is measured on a phone with an ordinary line.", "The big picture at the top stays."],
    promises: [
      { title: "The start page is there within a second", behaviour: "A person opens the start page on a phone and sees the first plants within one second.", picture: "search-found.png", seen: "The first plants were there after 0.8 seconds." },
      { title: "The big picture comes without a jump", behaviour: "While the big picture at the top comes in, the plants below it stay where they are.", picture: "search-found.png", seen: "Nothing moved." },
      { title: "The page works while pictures are missing", behaviour: "With pictures switched off, the person sees the name and the price of each plant.", picture: "search-found.png", seen: "Names and prices were there." },
      { title: "The basket can be used at once", behaviour: "The person presses Add to basket one second after the page came up and sees the number 1 beside the basket.", picture: "basket-full.png", seen: "The number was 1." },
    ],
    pieces: [
      { key: "pictures", title: "Smaller pictures for phones", goal: "Send every phone a picture that has its own size.", accept: ["A phone gets no picture that is wider than its screen."], keeps: [1, 3], file: "src/start/pictures.ts", kickoff: "Most of the four seconds are pictures. Begin there.", done: "A phone gets pictures in its own size.", code: code("export const widthFor = (screen: number): number => [400, 800, 1600].find((width) => width >= screen) ?? 1600"), test: code('test("a phone gets a small picture", () => {', "  expect(widthFor(390)).toBe(400)", "})") },
      { key: "place", title: "Keep a place for the big picture", goal: "Keep the place of the big picture free until it is there.", accept: ["Nothing moves when it comes."], keeps: [2, 4], file: "src/start/place.ts", kickoff: "It is only the height that is missing.", done: "The place is kept free, and nothing moves.", code: code("export const placeOf = (picture: { width: number; height: number }): string => `${picture.width} / ${picture.height}`"), test: code('test("the place has the form of the picture", () => {', '  expect(placeOf({ width: 16, height: 9 })).toBe("16 / 9")', "})") },
    ],
  },
]

/** What an agent asks when somebody types "question". One after the other. */
export const QUESTIONS: NonNullable<Piece["asks"]>[] = [
  NEWS,
  { question: "May we use the photos of the grower on our own pages?", class: "legal", advice: "Ask the grower first. The delivery note says nothing about photos.", options: [{ label: "Wait for the grower", leadsTo: "The pages keep our own photos until they answer." }, { label: "Use them now", leadsTo: "The photos go in today. We take them out if the grower objects." }] },
  { question: "Shall the shop promise delivery within two days?", class: "promise", advice: "Say three days. Last month one in five parcels took longer than two.", options: [{ label: "Three days", leadsTo: "The page promises what we keep almost always." }, { label: "Two days", leadsTo: "It sounds better, and some people will complain." }] },
  { question: "May people order without an account?", class: "direction", advice: "Yes. Most people who stop, stop at the page that asks for one.", options: [{ label: "Yes, without one", leadsTo: "The order asks for a name, an address and nothing else." }, { label: "No, with an account", leadsTo: "Everybody makes one first, and can look at old orders." }] },
  { question: "How long do we keep the addresses of people who ordered once?", class: "data_policy", advice: "Two years, as long as they can send something back.", options: [{ label: "Two years", leadsTo: "Older ones are deleted every night." }, { label: "Until they ask", leadsTo: "Nothing is deleted by itself." }] },
]

/** What is said when somebody types "talk", in turn: a word, a sentence, and more than fits on two lines. */
export const SMALL_TALK = [
  "Thank you.",
  "Take the green of the leaves for the button, not the green of the sign.",
  "The people who come on Saturday look at the pictures first. After that they read the price, and only then the name of the plant. Keep them in this order on a small phone as well, also when a name takes two lines.",
  "No hurry with this one.",
  "In the shop we say sold out, never not available. Please use the same words everywhere on the page.",
]

export const idOf = (wish: Wish, promise: number): string => `VAL-${wish.area}-${String(promise).padStart(3, "0")}`
export const promisesOf = (wish: Wish): Assertion[] => wish.promises.map(({ title, behaviour, now }, i) => ({ id: idOf(wish, i + 1), who: "your customers", title, ...(now ? { given: { now } } : {}), behaviour, surface: "web", requires: ["screenshot"] }))
export const testFileOf = (piece: Piece): string => `test/${piece.file.split("/").slice(1).join("-").replace(/\.ts$/, ".test.ts")}`

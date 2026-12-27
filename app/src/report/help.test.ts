import { describe, expect, it } from "vitest"
import "../tab-types"
import { ACTIONS } from "../actions"
import { keysOf } from "../keys"
import { titleOf } from "../settings/titles"
import { splitTab, typeOf } from "../tabs"
import { groupsOf } from "./AllKeys"
import { ANSWERS } from "./answers"
import { addressOf, forReading, PAGE_IDS } from "./pages"
import { indexOf, partsOf, search, sentenceFor } from "./search"

const docs = import.meta.glob<string>("../../../docs/*.md", { query: "?raw", import: "default", eager: true })
const parts = PAGE_IDS.flatMap((id) => forReading(partsOf(id, docs[`../../../docs/${id}.md`]!)))
const answers = indexOf(ANSWERS, ({ asks, says, find }) => ({ title: `${asks} ${find}`, text: says }))
const best = (question: string): string | undefined => search(question, answers)[0]?.it.id

describe("the answers", () => {
  it("lead to something that is in the app", () => {
    const actions = new Set(ACTIONS.map(({ id }) => id))
    // These pages come with operations that not every factory has, so an answer about them shows only there.
    const later = new Set(["go.vault"])
    const missing = ANSWERS.filter(({ go }) => ("page" in go ? !typeOf(splitTab(go.page).kind) || !titleOf(splitTab(go.page).arg) : !actions.has(go.action) && !later.has(go.action)))
    expect(missing.map(({ id }) => id)).toEqual([])
  })
  it("name parts of docs/ that are there", () => {
    const missing = ANSWERS.filter(({ more }) => more && !parts.some(({ page, id }) => page === more.page && id === more.part)).map(({ id, more }) => `${id}: ${more!.page}.${more!.part}`)
    expect(missing).toEqual([])
  })
  it.each([
    ["how do I stop it from spending too much", "limit"], ["stop everything", "stop"], ["where do I put my password", "key"], ["invite my colleague", "invite"], ["can I use my iphone", "phone"], ["how do i put it live", "live"],
    ["is anything lost when it is offline", "away"], ["claude code", "agents"], ["shortcuts", "keys"], ["does my data leave this computer", "leaves"], ["how do I know it is tested", "proof"], ["github issues", "github"], ["split the window", "beside"],
  ])("finds the answer to “%s”", (question, id) => expect(best(question)).toBe(id))
  it("finds nothing for words that nothing is about", () => expect(best("zeppelin")).toBeUndefined())
  it("says nothing about a question without a word that tells", () => expect(best("how do I")).toBeUndefined())
})

describe("the pages", () => {
  it("are there as files", () => expect(PAGE_IDS.filter((id) => !addressOf(id))).toEqual([]))
  it("have an address for each part, and only one", () => {
    const all = parts.map(({ page, id }) => `${page}.${id}`)
    expect(all.length).toBe(new Set(all).size)
    expect(parts.filter(({ id }) => !id)).toEqual([])
  })
  it("leave out what is for whoever builds it", () => expect(parts.filter(({ title }) => /others|sources|what was run|for the owner/i.test(title)).map(({ title }) => title)).toEqual([]))
  it("take no heading from inside a program", () => expect(partsOf("x", "# One\n\n```sh\n# not one\n```\n\n## Two\ntext").map(({ title }) => title)).toEqual(["One", "Two"]))
  it("can be searched, and show the sentence that has the words", () => {
    const found = search("read by mara", indexOf(parts, ({ title, text }) => ({ title, text })), 5)
    expect(found.some(({ it }) => it.page === "messages")).toBe(true)
    expect(sentenceFor("limit day", "The first. A limit holds for a day.\n| a table about a limit for a day |")).toBe("A limit holds for a day.")
  })
})

describe("the page of all keys", () => {
  it("has every action that has a key", () => {
    const shown = groupsOf(ACTIONS).flatMap(({ lines }) => lines.map(({ id }) => id))
    expect(shown.sort()).toEqual(ACTIONS.filter((action) => keysOf(action).length).map(({ id }) => id).sort())
  })
})

// What a person looks at before anything goes out, and the three switches. Whoever turns one on that writes has seen the first texts letter for letter,
// and their yes counts for those texts and that place.

import { sha256 } from "../../../engine/src/text"
import { no } from "../no"
import type { Id } from "../protocol"
import type { GitHub, GitHubOptions, Preview } from "./github"
import type { Coming, createGive } from "./github-give"
import { person, type Places } from "./github-place"
import { type GitHubStore, type Link, SWITCHES } from "./github-store"
import { issueText, markOf, remarkText } from "./github-words"
import type { Loop } from "./loop"
import { DAY } from "./numbers"
import type { PublicText } from "./types"

const EXAMPLE: Extract<PublicText, { ok: true }> = { ok: true, title: "Paying fails when the basket holds two of the same", sentence: "Customers can pay for more than one of the same thing.", state: "watching", says: "Proven in the factory. It is watched to see whether it comes back.", proof: ["Proven on 3 January 2027: 1 point.", "A basket with two of the same plant can be paid"], revision: null, mayClose: false }

export type SwitchOptions = {
  o: GitHubOptions
  store: GitHubStore
  loop: Loop
  give: ReturnType<typeof createGive>
  places: Places
  now: () => number
  show: (link: Link) => ReturnType<GitHub["get"]> & {}
  /** Something is due now. */
  soon: () => void
}
export function openSwitches({ o, store, loop, give, places, now, show, soon }: SwitchOptions): Pick<GitHub, "preview" | "previewOf" | "post" | "turn"> {
  const { here, open, asked, look, compare, news } = places

  async function preview(project: Id, which: "remarks" | "issues"): Promise<Preview> {
    const link = here(project), place = await asked(link.tracker, () => open(link, "A person looked at the texts").place())
    if (place.id !== link.place) no("not-now", compare(link, place)!)
    // As it would be there now, and not as it was when it was connected.
    return texts({ ...link, name: place.name, url: place.url, owner: place.owner, public: place.public ? 1 : 0 }, which)
  }
  /** The one text of this improvement, and a mark of exactly this text for exactly this place. */
  async function one(number: number): Promise<{ link: Link; shown: Awaited<ReturnType<GitHub["previewOf"]>> }> {
    const of = loop.get(number) ?? no("not-found", `There is no improvement with the number ${number}.`), link = here(of.project), place = await asked(link.tracker, () => open(link, "A person looked at the texts").place())
    if (place.id !== link.place) no("not-now", compare(link, place)!)
    if (of.issue) no("settled", `Issue ${of.issue.number} stands for it already.`)
    if (of.about === "team") no("not-now", "How the team works stays here. It says nothing to anybody else.")
    if (!["new", "ready", "working"].includes(of.state)) no("not-now", "It is over, so nobody needs an issue for it.")
    const as: Link = { ...link, name: place.name, url: place.url, owner: place.owner, public: place.public ? 1 : 0 }, { written } = give.fresh(as, of)
    if (!written.ok) return no("not-now", `It stays in the factory: ${written.why}`)
    const { title, text } = written
    return { link: as, shown: { improvement: number, name: as.name, public: place.public, title, text, seen: sha256(JSON.stringify([as.place, as.owner, as.public, title, text])).slice(0, 32) } }
  }
  function texts(link: Link, which: "remarks" | "issues"): Preview {
    const { coming, staying } = which === "remarks" ? give.needs(link) : give.issues(link)
    const all = coming.flatMap((one): Coming[] => (!one.written.ok ? [] : "row" in one ? [{ improvement: one.root.number, issue: one.row.number, title: "", text: one.written.text }] : [{ improvement: one.of.number, issue: null, title: one.written.title, text: one.written.text }]))
    const mark = markOf(which === "remarks" ? "remark" : "improvement", link.salt, 0), made = which === "remarks" ? remarkText(EXAMPLE, { mark, with_: null, change: null }) : issueText(EXAMPLE, mark)
    const first = all.slice(0, 5), example = all.length || !made.ok ? null : { improvement: 0, issue: null, title: made.title, text: made.text }
    return { switch: which, name: link.name, public: link.public === 1, first, all: all.length, example, staying, seen: sha256(JSON.stringify([which, link.place, link.owner, link.public, first, example])).slice(0, 32) }
  }

  return {
    preview,
    previewOf: async number => (await one(number)).shown,
    async post(number, { seen }, by) {
      const who = person(by, "makes an issue of an improvement"), { link, shown } = await one(number)
      if (seen !== shown.seen) no("changed", "The text changed since you looked at it. Look again.", { at: "seen", now: shown })
      // The person saw to whom it goes. From now on the place is compared with that.
      store.setLink(link, { name: link.name, url: link.url, ...(link.remarks || link.issues ? {} : { owner: link.owner, public: link.public, asks: null }), write_next: 0 })
      store.ask(link, number, who.name, now())
      soon()
      return show(here(link.project))
    },
    async turn(project, which, on, { seen, days }, by) {
      person(by, on ? "switches this on" : "switches this off")
      if (!SWITCHES.includes(which)) no("wrong", "There is no such switch.", { at: "switch" })
      if (days !== undefined && !(which === "reads" && on && Number.isInteger(days) && days > 0 && days < 100_000)) no("wrong", "A number of days goes with switching on what comes in, and with nothing else.", { at: "days" })
      const link = here(project)
      if (!on) { store.setLink(link, { [which]: 0 }); return show(here(project)) }
      if (which === "reads") {
        const place = await asked(link.tracker, () => look(link, true))
        if (place.id !== link.place) no("not-now", compare(link, place)!)
        // Only at the beginning, or when somebody says it anew: whoever switches it off and on again does not want everything once more.
        const anew = days !== undefined ? { cursor: open(link, "Issues come in").begin(now() - days * DAY) } : {}
        store.setLink(link, { reads: 1, read_next: 0, ...anew })
      } else {
        const place = await asked(link.tracker, () => look(link, true))
        if (place.id !== link.place) no("not-now", compare(link, place)!)
        const as: Link = { ...link, name: place.name, url: place.url, owner: place.owner, public: place.public ? 1 : 0 }, shown = texts(as, which)
        if (!seen) no("if-needed", "Look at the first texts before you switch this on.", { at: "seen", now: shown })
        if (seen !== shown.seen) no("changed", "The texts changed since you looked at them. Look again.", { at: "seen", now: shown })
        // Both switches write to the same place, so a place that changed is agreed to for both. The other one stays off until it is turned on as well.
        store.setLink(link, { [which]: 1, name: as.name, url: as.url, owner: as.owner, public: as.public, asks: null, write_next: 0 })
        o.clear?.(news(link, "asks"))
      }
      soon()
      return show(here(project))
    },
  }
}

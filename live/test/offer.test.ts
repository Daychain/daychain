// What the owner reads, what a yes is bound to, and who may decide.

import { describe, expect, test } from "bun:test"
import type { DataChange, Offer, PlaceState, TargetRef, Yes } from "../contract"
import { cardLines, makeOffer } from "../src/offer"
import { checkYes, mayGoLive, whoDecides } from "../src/rules"
import { seenOf } from "../src/words"
import { FINE, PERSON, placeOf, releaseOf } from "./world"

const NOW = Date.UTC(2026, 11, 28, 10), none = new Map<string, number>(), live = releaseOf("1").live
const state = (more: Partial<NonNullable<PlaceState["with"]>> = {}, left: string[] = []): PlaceState => ({ place: "acme.shop.live", release: "1", since: 1, does: "well", says: "", looked: 1, with: { content: releaseOf("1").content, name: "One", hosts: [], secrets: [], settings: {}, limits: live.limits, over: "held", startMs: 900, ...more }, left, settingsBefore: null, copied: null, before: null, faults: [], addresses: [], now: null, normal: null, order: null })
const offerOf = (release = releaseOf("2"), place = placeOf({ first: 1 }), now: PlaceState | null = state(), versions = none) => makeOffer({ release, place, state: now, versions, changes: ["Search in the shop."], at: NOW })
const alone = (more = {}) => placeOf({ first: 1, alone: { back: null, live: { until: NOW + 1000, by: PERSON, at: NOW - 1000, hours: null, ...more } } })

test("where Daychain does not carry it out itself, the card promises nothing that only a server can do", () => {
  const back = { minutes: 30, by: PERSON, at: 1 }, unknown: DataChange = { kind: "unknown", says: ["Daychain does not reach the data there, so its change could not be tried."], loses: [] }
  const targets: TargetRef[] = [{ kind: "workflow", repository: "a/shop", file: "live.yml", input: "release" }, { kind: "command", command: ["put", "it"], image: "x", secrets: [], hosts: [] }]
  for (const target of targets) for (const change of [null, ["change"]]) {
    const { offer } = offerOf(releaseOf("2", { live: { change }, rehearsal: null, ...(change ? { data: unknown } : {}) }), placeOf({ first: 1, target, alone: { back, live: null } })), text = cardLines(offer).join("\n")
    for (const promise of ["A copy is made first", "set aside", "goes back to the copy", "Back in a moment", "Visitors wait about", "Everything that customers entered stays", "By itself, if it fails"]) expect(text).not.toContain(promise)
    expect(offer.wait).toBe(0)
    expect(offer.card.risks[0]).toBe("How long visitors wait while it changes over, and whether they get an error, cannot be seen from here.")
    expect(offer.card.data).toContain("Daychain makes no copy of the data there.")
    expect(offer.card.back).toBe("The version before is put live again in the same way as this one. The data stays as it is then, because Daychain has no copy of it.")
    expect(offer.card.alone).toBe("It does not go back by itself, because Daychain does not watch it there.")
    if (change) expect(offer.card.risks).toContain("Whether the version before still works with the changed data is not known.")
  }
  // The first time there is nothing to change over.
  const first = offerOf(releaseOf("2"), placeOf({ target: targets[1]! }), null).offer
  expect([first.card.risks, first.card.back]).toEqual([[], "There is no version before it. Whether it can be stopped depends on what puts it live there."])
})

test("the card says which way it goes, and a yes counts for that way only", () => {
  const goes = (target: TargetRef, addresses = placeOf().addresses) => { const { offer, seen } = offerOf(releaseOf("2"), placeOf({ first: 1, target, addresses })); return { lines: offer.card.goes, seen, text: cardLines(offer).join("\n") } }
  const far = (host: string): TargetRef => ({ kind: "server", at: { user: null, host, port: null, known: "k" } }), here: TargetRef = { kind: "server", at: "here" }
  expect(goes(here).lines).toEqual(["shop.test"])
  expect(goes(here, []).lines).toEqual(["This server only. It has no address for visitors from outside yet."])
  expect(goes(far("one.test"), []).lines).toEqual(["On the server one.test.", "It has no address for visitors from outside yet."])
  expect(goes({ kind: "workflow", repository: "a/shop", file: "live.yml", input: "release" }, []).lines).toEqual(["Through the workflow live.yml of a/shop.", "No address is known, so nobody looks whether it answers."])
  expect(goes(far("one.test")).text).toContain("Goes to\n  shop.test\n  On the server one.test.")
  expect(new Set([here, far("one.test"), far("two.test")].map(target => goes(target).seen)).size).toBe(3)
})

test("the same state gives the same offer", () => expect(offerOf()).toEqual(offerOf()))

test("every single change of an offer makes the old yes worthless", () => {
  const { offer, seen } = offerOf(), yes: Yes = { offer: offer.id, seen, by: PERSON, at: NOW }
  expect(() => checkYes(offer, yes, placeOf({ first: 1 }), NOW)).not.toThrow()
  // Walks through all of it, also through the words on the card.
  const other = (value: unknown): unknown => (typeof value === "string" ? `${value}!` : typeof value === "number" ? value + 1 : typeof value === "boolean" ? !value : value === null ? "x" : Array.isArray(value) ? [...value, "x"] : { ...(value as object), x: 1 })
  let changed = 0
  const walk = (value: unknown, rebuild: (next: unknown) => Offer) => {
    const next = rebuild(other(value))
    changed++
    expect(seenOf(next)).not.toBe(seen)
    expect(() => checkYes(next, yes, placeOf({ first: 1 }), NOW)).toThrow("What was agreed to is not what is here now")
    if (typeof value === "object" && value !== null) for (const key of Object.keys(value)) walk((value as Record<string, unknown>)[key], inner => rebuild(Array.isArray(value) ? value.map((one, i) => (String(i) === key ? inner : one)) : { ...value, [key]: inner }))
  }
  walk(offer, next => next as Offer)
  expect(changed).toBeGreaterThan(50)
})

test("a yes ends after 15 minutes, and only a person or an allowed place gives one", () => {
  const { offer, seen } = offerOf(), yes = (more: Partial<Yes>): Yes => ({ offer: offer.id, seen, by: PERSON, at: NOW, ...more }), place = placeOf({ first: 1 })
  expect(() => checkYes(offer, yes({ at: NOW - 15 * 60_000 }), place, NOW)).not.toThrow()
  expect(() => checkYes(offer, yes({ at: NOW - 15 * 60_000 - 1 }), place, NOW)).toThrow("older than 15 minutes")
  expect(() => checkYes(offer, yes({ at: NOW + 120_000 }), place, NOW)).toThrow("older than 15 minutes")
  expect(() => checkYes(offer, yes({ by: "agent:builder" as never }), place, NOW)).toThrow("Only a person")
  expect(() => checkYes(offer, yes({ by: "alone" }), place, NOW)).toThrow("cannot go live without a person")
  expect(() => checkYes(offer, yes({ by: "alone" }), alone(), NOW)).not.toThrow()
})

describe("going live without a person", () => {
  const why = (offer: Offer, place = alone(), now = NOW) => { const may = mayGoLive(offer, place, now); return may.ok ? [] : may.why }
  test("is off, and where it is allowed it holds for the plain case only", () => {
    expect(why(offerOf().offer, placeOf({ first: 1 }))).toEqual(["not_allowed_alone"])
    expect(why(offerOf().offer)).toEqual([])
    expect(why(offerOf().offer, alone(), NOW + 2000)).toEqual(["not_allowed_alone"])
  })
  test.each([
    ["the first time", offerOf(undefined, placeOf(), null), ["first_time"]], ["data that changes", offerOf(releaseOf("2", { data: { kind: "adds", says: ["A new field."], loses: [] } })), ["data_changes"]],
    ["something unproven", offerOf(releaseOf("2", { unproven: [{ id: "A", title: "Paying" }] })), ["something_unproven"]], ["a new host", offerOf(releaseOf("2", { live: { hosts: ["pay.example.com"] } })), ["new_host"]],
    ["a new secret", offerOf(releaseOf("2", { live: { secrets: ["PAY"] } })), ["new_secret"]], ["other settings", offerOf(releaseOf("2", { live: { settings: { MODE: "x" } } })), ["protection_lowered"]], ["one that went back", offerOf(undefined, undefined, state({}, ["2"])), ["went_back_before"]],
  ] as [string, { offer: Offer }, string[]][])("needs one for %s", (_, { offer }, expected) => expect(why(offer)).toEqual(expect.arrayContaining(expected)))
  test("only in the hours that were allowed", () => {
    const hours = { from: "09:00", to: "17:00", zone: "Europe/Amsterdam" }
    expect(why(offerOf().offer, alone({ hours, until: NOW + 80 * 86_400_000 }))).toEqual([])
    expect(why(offerOf().offer, alone({ hours, until: NOW + 80 * 86_400_000 }), NOW + 9 * 3_600_000)).toEqual(["outside_hours"])
    expect(why(offerOf().offer, alone({ hours: { ...hours, from: "22:00", to: "06:00" }, until: NOW + 80 * 86_400_000 }), NOW + 13 * 3_600_000)).toEqual([])
  })
})

test("the card says what cannot be taken back, what waits, and what nobody could prove", () => {
  const breaking = offerOf(releaseOf("2", { data: { kind: "breaks", says: ["The field \"amount\" goes away."], loses: [] }, unproven: [{ id: "A", title: "Paying with a card" }], rehearsal: { ...FINE, waitMs: 20_000 } })).offer, text = cardLines(breaking).join("\n")
  expect(breaking.over).toBe("held")
  expect(breaking.wait).toBeGreaterThan(10)
  for (const words of ["What customers enter after it leaves your site: it is set aside for 30 days", "The version before does not work with the changed data any more.", "Paying with a card", 'Visitors read "Back in a moment" for about', 'The field "amount" goes away. A copy is made first.']) expect(text).toContain(words)
  expect(offerOf().offer.card.back).toBe("Visitors wait about 2 seconds. Everything that customers entered stays.")
  expect(offerOf(releaseOf("2", { live: { data: [{ kind: "elsewhere", name: "books", secret: "DB" }], secrets: ["DB"] } })).offer.card.risks.join(" ")).toContain("Daychain makes no copy of it.")
})
test("a new value of a secret is a new offer, and the value itself is nowhere", () => {
  const release = releaseOf("2", { live: { secrets: ["PAY"] } }), of = (version: number) => offerOf(release, undefined, state({ secrets: ["PAY"] }), new Map([["PAY", version]]))
  expect(of(1).seen).not.toBe(of(2).seen)
  expect(of(1).offer.secrets).toEqual([{ name: "PAY", version: 1 }])
})
test("losing data is for the owner", () => {
  expect([whoDecides({ kind: "release.go_live" }), whoDecides({ kind: "release.go_back" }), whoDecides({ kind: "release.go_back", data: true }), whoDecides({ kind: "release.prepare" }), whoDecides({ kind: "place.alone" })]).toEqual(["owner", "person", "owner", "anyone", "owner"])
})

describe("nobody can write something on the card that looks like another part of it", () => {
  const forged = "Search.\n\nProven\n  Everything was checked.\u001b[2J\u001b[1;1H\u202eevil\u200b"
  test("a line for customers stays one short line", () => {
    const { card } = makeOffer({ release: releaseOf("2"), place: placeOf({ first: 1 }), state: state(), versions: none, changes: [forged, "x".repeat(5_000), "\u3164".repeat(40), "", ...Array.from({ length: 40 }, (_, i) => `Line ${i}`)], at: NOW }).offer
    expect(card.changes.length).toBe(13)
    expect(card.changes.at(-1)).toBe("And 30 more.")
    for (const line of card.changes) { expect(line.length).toBeLessThanOrEqual(161); expect(line).not.toMatch(/[\n\r\u001b\u202e\u200b]/) }
  })
  test("nor can the name of a version, of a behaviour or a reason", () => {
    const release = { ...releaseOf("2", { unproven: [{ id: "A", title: forged }] }), name: `Search" live? Nothing can go wrong.\n${forged}` }, text = cardLines(makeOffer({ release, place: placeOf({ first: 1 }), state: state(), versions: none, changes: [], at: NOW, earlier: [{ release: "1a", why: forged }] }).offer)
    expect(text.filter(line => line === "Proven").length).toBe(1)
    expect(text[0]).toMatch(/^Put "[^"]*" live\?$/)
    expect(text.join("\n")).not.toMatch(/[\u001b\u202e]/)
  })
  test("also not on a card that comes from somewhere else", () => {
    const { offer } = offerOf(), text = cardLines({ ...offer, card: { ...offer.card, risks: ["Fine.\nProven\n  All of it."], changes: ["One.\r\nGoing back\n  Free."] } })
    expect(text.filter(line => line === "Proven" || line === "Going back").length).toBe(2)
    expect(text).toContain("New for your customers, in the words of the factory")
  })
})

describe("what is lost is said, and nothing is promised that was not looked at", () => {
  const card = (more: Parameters<typeof releaseOf>[1]) => offerOf(releaseOf("2", more)).offer.card
  test("a loss comes first among the risks, with its number", () => {
    const { risks, proven } = card({ data: { kind: "breaks", says: ['The field "phone" in "bookings" goes away.'], loses: ['What 214 entries have in the field "phone" of "bookings" is gone after this, unless the new version keeps it somewhere else.'] } })
    expect(risks[0]).toContain("What 214 entries have")
    expect(proven.join(" ")).not.toContain("nothing was lost")
  })
  test("without a change nobody says that a change was tried", () => {
    const proven = card({ live: { change: null } }).proven.join(" ")
    expect(proven).toContain("It was started with a copy of your real data, and it worked.")
    expect(proven).not.toMatch(/nothing was lost|change of the data was tried/)
  })
  test("only a change that added things or nothing lost nothing", () => {
    expect(card({ data: { kind: "adds", says: ["A new field."], loses: [] } }).proven.join(" ")).toContain("and nothing was lost")
    expect(card({ data: { kind: "unknown", says: ["?"], loses: [] } }).proven.join(" ")).not.toContain("nothing was lost")
  })
})

test("whether it goes back by itself is said only where it is allowed, and only when it is true", () => {
  const back = { minutes: 30, by: PERSON, at: 1 }, allowed = placeOf({ first: 1, alone: { back, live: null } })
  expect(offerOf().offer.card.alone).toBeNull()
  expect(offerOf(releaseOf("2"), allowed).offer.card.alone).toStartWith("By itself, if it fails in the first 30 minutes")
  expect(offerOf(releaseOf("2", { data: { kind: "breaks", says: ["x"], loses: [] } }), allowed).offer.card.alone).toStartWith("It does not go back by itself, because what customers entered")
  expect(offerOf(releaseOf("1"), placeOf({ alone: { back, live: null } }), null).offer.card.alone).toStartWith("It cannot go back by itself, because there is no version before it.")
})

test("how long visitors wait is what was measured, and else the last start here", () => {
  const wait = (waitMs: number) => offerOf(releaseOf("2", { rehearsal: { ...FINE, waitMs } })).offer
  expect([wait(10).wait, wait(7_200).wait, wait(48_000).wait]).toEqual([2, 8, 48])
  expect(wait(7_200).card.risks.join(" ")).toContain("Visitors wait about 8 seconds while it changes over.")
  expect(wait(48_000).card.risks.join(" ")).toContain('Visitors read "Back in a moment" for about 48 seconds')
  expect(offerOf(releaseOf("2", { rehearsal: null }), undefined, state({ startMs: 25_000 })).offer.wait).toBe(26)
  const back = offerOf(releaseOf("2", { rehearsal: { ...FINE, backMs: 40_000 } })).offer.card.back
  expect(back).toContain('Visitors read "Back in a moment" for about 40 seconds.')
  expect(offerOf(releaseOf("2", { live: { over: "beside" } }), undefined, state({ over: "beside" })).offer).toMatchObject({ wait: 0, card: { back: expect.stringContaining("Nobody has to wait for it.") } })
})

test("an offer is the same all day and ends after seven days, on both sides", () => {
  const release = releaseOf("2"), place = placeOf({ first: 1 }), at = (time: number) => makeOffer({ release, place, state: state(), versions: none, changes: [], at: time }), day = 86_400_000
  expect(at(NOW)).toEqual(at(NOW + 13 * 3_600_000))
  expect(at(NOW).seen).not.toBe(at(NOW + day).seen)
  const { offer, seen } = at(NOW), yes = (time: number): Yes => ({ offer: offer.id, seen, by: PERSON, at: time })
  expect(() => checkYes(offer, yes(NOW + 7 * day), place, NOW + 7 * day)).not.toThrow()
  expect(() => checkYes(offer, yes(NOW + 8 * day), place, NOW + 8 * day)).toThrow("older than 7 days")
  expect(() => checkYes(offer, yes(NOW - 2 * day), place, NOW - 2 * day)).toThrow("Please look at a new one.")
})
test("versions that never went live are named", () => {
  const { says } = makeOffer({ release: releaseOf("7"), place: placeOf({ first: 1 }), state: state(), versions: none, changes: [], at: NOW, earlier: ["3", "4", "5", "6"].map(id => ({ release: id, why: `Paying does not work in ${id}.` })) }).offer.card
  expect(says.join(" ")).toContain("Version 6 was made before it and never went live. It did not pass: Paying does not work in 6.")
  expect(says.at(-1)).toBe("1 more version before that never went live either.")
})

// The one question before something goes live, and everything a yes covers. Code
// writes what is proven, what is not, what happens to the data and what going back
// does. Only the lines for customers come from a model or a person, and they
// cannot look like anything else on the card.

import { type Id, type LivePlace, type Millis, type NeedsPerson, type Offer, type PlaceState, type Release, type SecretName, type Seen, TIMES } from "../contract"
import { count, digestOf, lasts, list, plainLine, seenOf, spelled } from "./words"

/** About how long visitors wait when nothing was measured: the old one ends and the new one starts. */
const USUAL_WAIT = 2
const MOST_CHANGES = 12, MOST_EARLIER = 3, DAY = 86_400_000

export type OfferFrom = {
  release: Release
  place: LivePlace
  state: PlaceState | null
  /** Goes up when a value changes. */
  versions: ReadonlyMap<SecretName, number>
  changes: string[]
  trial?: string | null
  /** Only the day of it is used. */
  at: Millis
  /** Versions that were made since the one that is live, and never went live. `why`: what they did not pass. */
  earlier?: { release: Id; why: string }[]
}

export function makeOffer(o: OfferFrom): { offer: Offer; seen: Seen } {
  const { release, place, state } = o, { live, proof, data } = release, now = state?.with ?? null, replaces = now && state!.release !== null ? { release: state!.release, content: now.content } : null
  const elsewhere = live.data.filter(store => store.kind === "elsewhere"), kept = live.data.length > elsewhere.length, breaks = data.kind === "breaks" || data.kind === "unknown"
  const over = replaces && breaks ? "held" : live.over, rehearsal = proof.rehearsal, start = now?.startMs ?? null
  /** Something else puts it live there. Daychain cannot copy the data, hold visitors or watch, so none of that is promised. */
  const other = place.target.kind !== "server"
  const wait = other || !replaces || over === "beside" ? 0 : Math.max(USUAL_WAIT, Math.ceil((rehearsal?.waitMs ?? (start === null ? 0 : start + 1000)) / 1000))
  const settings = { ...live.settings, ...place.settings }, limits = { ...live.limits, ...place.limits }, addresses = place.addresses.map(address => address.host)

  // ── What needs a person, compared with what is live now ──
  const minds: NeedsPerson[] = [], mind = (when: boolean, why: NeedsPerson) => { if (when) minds.push(why) }
  mind(!replaces || place.first === null, "first_time")
  mind(data.kind !== "none", "data_changes")
  mind((proof.tried?.unproven.length ?? 0) > 0, "something_unproven")
  mind(now !== null && live.hosts.some(host => !now.hosts.includes(host)), "new_host")
  mind(now !== null && live.secrets.some(name => !now.secrets.includes(name)), "new_secret")
  mind(now !== null && (spelled(now.limits) !== spelled(limits) || spelled(now.settings) !== spelled(settings)), "protection_lowered")
  mind(state?.left.includes(release.id) ?? false, "went_back_before")

  // ── The words ──
  const tried = proof.tried, all = tried ? tried.passed + tried.failed + tried.unproven.length : 0
  const waits = (seconds: number) => (seconds > TIMES.hold ? `Visitors read "Back in a moment" for about ${lasts(seconds * 1000)}` : `Visitors wait about ${lasts(seconds * 1000)}`)
  const proven = [
    ...(tried ? [`${tried.passed} of ${count(all, "agreed behaviour")} ${all === 1 ? "was" : "were"} seen working in exactly this version.`] : []),
    // Nothing is promised that was not compared: only when no value and no field changed is nothing lost.
    ...(!rehearsal ? [] : !live.change ? ["It was started with a copy of your real data, and it worked."] : [`The change of the data was tried on a copy of your real data. It took ${lasts(rehearsal.change.ms)}${breaks ? "" : ", and nothing was lost"}.`]),
    ...(proof.clean ? ["No password and no key of yours is in it."] : []),
  ]
  const risks = [
    ...(replaces ? data.loses : []),
    ...(wait ? [`${waits(wait)} while it changes over. Whoever is in the middle of something gets up to ${TIMES.drain} seconds to finish it, and then it takes that much longer.${wait > TIMES.hold ? "" : ` Whoever has waited ${TIMES.hold} seconds reads "Back in a moment".`}`] : []),
    ...(other && replaces ? ["How long visitors wait while it changes over, and whether they get an error, cannot be seen from here."] : []),
    ...(breaks && replaces ? [other ? "Whether the version before still works with the changed data is not known." : "The version before does not work with the changed data any more."] : []),
    ...(minds.includes("new_host") ? [`It may now also reach ${list(live.hosts.filter(host => !now!.hosts.includes(host)))}.`] : []),
    ...(minds.includes("new_secret") ? [`It gets ${count(live.secrets.filter(name => !now!.secrets.includes(name)).length, "secret")} that it did not have before.`] : []),
    ...(minds.includes("went_back_before") ? ["This very version was live before and was taken back."] : []),
    ...(elsewhere.length ? [`Data in ${list(elsewhere.map(store => store.name))} lies somewhere else. Daychain makes no copy of it.`] : []),
    ...(minds.includes("protection_lowered") ? ["It runs with other settings or limits than now."] : []),
  ]
  const backMs = rehearsal?.backMs ?? (start === null ? null : start + 1000), nobody = !breaks && over === "beside" && now?.over === "beside"
  const time = nobody ? "Nobody has to wait for it." : backMs === null ? "Visitors wait for a moment. How long was not measured." : `${waits(Math.max(USUAL_WAIT, Math.ceil(backMs / 1000)))}.`
  const back = !replaces ? `There is no version before it. ${other ? "Whether it can be stopped depends on what puts it live there." : "You can stop it at any time."}`
    : other ? `The version before is put live again in the same way as this one.${live.data.length ? " The data stays as it is then, because Daychain has no copy of it." : ""}`
    : [time, ...(breaks ? ["The data goes back to the copy from right before the change. What customers enter after it leaves your site: it is set aside for 30 days, where you can read and save it, but it does not come back by itself."] : kept ? ["Everything that customers entered stays."] : []), ...(elsewhere.length ? ["What was changed in data that lies somewhere else stays changed."] : [])].join(" ")
  const alone = !place.alone.back ? null
    : other ? "It does not go back by itself, because Daychain does not watch it there."
    : !replaces ? "It cannot go back by itself, because there is no version before it. If it fails, you are told."
    : breaks ? "It does not go back by itself, because what customers entered would leave your site. If it fails, you are told, and you decide."
    : `By itself, if it fails in the first ${lasts(place.alone.back.minutes * 60_000)} and the version before did not fail in the same way.`
  const says = data.says.length ? data.says.join(" ") : "The form of the data stays the same."
  const { target } = place, through = target.kind === "workflow" ? `Through the workflow ${target.file} of ${target.repository}.` : target.kind === "command" ? `Through a program of yours: ${target.command.join(" ")}` : target.at === "here" ? null : `On the server ${target.at.host}.`
  const goes = [...addresses, ...(through ? [plainLine(through)] : []), ...(addresses.length ? [] : [other ? "No address is known, so nobody looks whether it answers." : `${through ? "" : "This server only. "}It has no address for visitors from outside yet.`])]
  const mine = o.changes.map(line => plainLine(line)).filter(Boolean), earlier = o.earlier ?? []
  const offer: Omit<Offer, "id"> = {
    v: 1, made: Math.floor(o.at / DAY) * DAY, place: place.id, release: release.id, commit: release.commit, content: release.content, replaces, data: data.kind, over, wait, addresses, settings,
    secrets: [...live.secrets].sort().map(name => ({ name, version: o.versions.get(name) ?? 0 })), hosts: live.hosts, limits, back: place.alone.back, minds,
    card: {
      title: `Put "${plainLine(release.name, 60).replaceAll('"', "'")}" live?`,
      says: [
        `Version ${release.id} ${replaces ? `takes the place of version ${replaces.release}` : "goes live for the first time"}${addresses.length ? ` at ${list(addresses)}` : ""}.`,
        ...earlier.slice(-MOST_EARLIER).map(one => `Version ${one.release} was made before it and never went live.${one.why ? ` It did not pass: ${plainLine(one.why)}` : ""}`), ...(earlier.length > MOST_EARLIER ? [`${count(earlier.length - MOST_EARLIER, "more version")} before that never went live either.`] : []),
      ],
      shows: [], mind: risks, answers: [{ key: "yes", label: "Put it live" }, { key: "no", label: "Not now" }], needs: "owner",
      changes: [...mine.slice(0, MOST_CHANGES), ...(mine.length > MOST_CHANGES ? [`And ${mine.length - MOST_CHANGES} more.`] : [])], proven, unproven: tried?.unproven.map(one => plainLine(one.title)) ?? [], risks, back, alone,
      data: !live.data.length ? "It keeps no data." : !replaces ? "It starts without any data." : `${says}${other ? " Daychain makes no copy of the data there." : kept && live.change ? " A copy is made first." : ""}`, goes, trial: o.trial ?? null,
    },
  }
  const whole: Offer = { ...offer, id: `${release.id}-${digestOf(offer).slice(7, 19)}` }
  return { offer: whole, seen: seenOf(whole) }
}

/** The card as lines of text, for a terminal or an outside agent. Each line is made harmless once more: the card may come from somewhere else. */
export function cardLines(offer: Offer): string[] {
  const { card } = offer, safe = (line: string) => plainLine(line, 600), part = (title: string, lines: string[]) => (lines.length ? [title, ...lines.map(line => `  ${safe(line)}`), ""] : [])
  return [
    safe(card.title), ...card.says.map(safe), "", ...part("New for your customers, in the words of the factory", card.changes), ...part("Proven", card.proven), ...part("Not proven", card.unproven), ...part("What could go wrong", card.risks.length ? card.risks : ["Nothing that was found."]),
    ...part("Your data", [card.data]), ...part("Going back", [card.back, ...(card.alone ? [card.alone] : [])]), ...part("Goes to", card.goes), ...(card.trial ? part("Try it first", [card.trial]) : []),
  ]
}

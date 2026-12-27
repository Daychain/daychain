// Who decides. All of it is code: no model is asked, and what a product or a
// repository says changes nothing here.

import { type Alone, ALONE_DAYS, LIVE_NEEDS, type LiveAction, type LivePlace, type Millis, type NeedsPerson, type Offer, OFFER_DAYS, type Order, type Permission, PLACE_NAME, WATCH, type Yes, YES_MINUTES } from "../contract"
import { checkSettings } from "./recipe"
import { seenOf, spelled, Stop } from "./words"

const DAY = 86_400_000
const SAYS: Record<NeedsPerson, string> = {
  not_allowed_alone: "Going live here is always asked.",
  first_time: "It is the first time that something goes live here.",
  new_place: "It is a new place.",
  new_address: "It gets a new address.",
  new_host: "It may reach an address outside that it could not reach before.",
  new_secret: "It gets a secret that it did not have before.",
  data_changes: "The data of your customers changes.",
  something_unproven: "Something in it could not be proven.",
  protection_lowered: "It gets other limits or settings than now.",
  went_back_before: "It was live before and had to go back.",
  outside_hours: "It is outside the hours that you allowed.",
  costs_money: "It costs money.",
}

function inside(hours: NonNullable<Alone["live"]>["hours"], now: Millis): boolean {
  if (!hours) return true
  const clock = new Intl.DateTimeFormat("en-GB", { timeZone: hours.zone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(now)
  return hours.from <= hours.to ? clock >= hours.from && clock < hours.to : clock >= hours.from || clock < hours.to
}

const isPerson = (by: unknown): boolean => typeof by === "string" && /^person:\S+$/.test(by)

/**
 * Throws when nobody who may ask for it did. The keeper sees no person: it takes the word of the factory for who asked, and refuses what
 * even the factory does not say that a person wanted. `place`: as it is now, null when it is new.
 */
export function checkAsker(order: Order, place: LivePlace | null, now: Millis): void {
  switch (order.do) {
    // The yes is looked at when it is carried out, together with what is live then.
    case "live": case "trial": case "rehearse": case "copy": case "check": return
    case "back": if (order.by !== "alone" && !isPerson(order.by)) throw new Stop("Only a person can go back to the version before."); return
    case "remove": if (order.by === "alone" ? place?.kind !== "trial" : !isPerson(order.by)) throw new Stop("Only a person can close a place."); return
    case "settings": if (!isPerson(order.by)) throw new Stop("Only a person can change a place."); return checkPlace(order, place, now)
    default: if (!isPerson(order.by)) throw new Stop("Only a person can do this.")
  }
}

const whole = (value: unknown, low: number, high: number) => Number.isInteger(value) && (value as number) >= low && (value as number) <= high
const HOST = /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)*[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$|^\[[0-9a-f:.]{2,45}\]$/
function checkPlace({ place: id, to, by }: Extract<Order, { do: "settings" }>, had: LivePlace | null, now: Millis): void {
  if (to.id !== id || to.id !== `${to.factory}.${to.project}.${to.name}` || !PLACE_NAME.test(to.name)) throw new Stop("A place has a name that does not fit what it is for.")
  if (to.kind !== "live" || (had && had.kind !== "live")) throw new Stop("Only a place that customers use has settings of its own.")
  if (had && (had.factory !== to.factory || had.project !== to.project || had.name !== to.name)) throw new Stop("A place keeps its name and its project.")
  checkSettings(to.settings, to.limits)
  // Names that end so belong to the places themselves.
  const hosts = to.addresses.map(address => address.host)
  if (hosts.some(host => !HOST.test(host) || /(^|\.)localhost$/.test(host)) || new Set(hosts).size !== hosts.length) throw new Stop("A place has an address that cannot be used.")
  if (!whole(to.keep.logDays, 1, 3650) || !whole(to.keep.copies.daily, 0, 365) || !whole(to.keep.copies.weekly, 0, 520) || !whole(to.keep.releases, 1, 50)) throw new Stop("How long things are kept has to be a whole number that makes sense.")
  const { back, live } = to.alone
  for (const [given, before] of [[back, had?.alone.back], [live, had?.alone.live]] as const) if (given && spelled(given) !== spelled(before)) {
    if (given.by !== by || given.at > now + 60_000 || now - given.at > YES_MINUTES * 60_000) throw new Stop("What a place may do without asking has to be allowed by the person who asks for it, and just now.")
  }
  if (back && !whole(back.minutes, 1, WATCH.close.mostMinutes)) throw new Stop(`Going back by itself can be allowed for at most ${WATCH.close.mostMinutes / 60} hours after going live.`)
  if (live && !(live.until <= live.at + ALONE_DAYS * DAY)) throw new Stop(`Going live without asking can be allowed for at most ${ALONE_DAYS} days.`)
  if (live?.hours && !(/^([01]\d|2[0-3]):[0-5]\d$/.test(live.hours.from) && /^([01]\d|2[0-3]):[0-5]\d$/.test(live.hours.to) && zone(live.hours.zone))) throw new Stop("The hours for going live without asking cannot be read.")
}
const zone = (name: string): boolean => { try { new Intl.DateTimeFormat("en-GB", { timeZone: name }); return true } catch { return false } }

/** Whether a release may go live without being asked. Everything that is not clearly allowed needs a person. */
export function mayGoLive(offer: Offer, place: LivePlace, now: Millis): Permission {
  const why = new Set<NeedsPerson>(offer.minds), alone = place.alone.live
  if (offer.place !== place.id) why.add("new_place")
  if (place.first === null || offer.replaces === null) why.add("first_time")
  if (offer.data !== "none") why.add("data_changes")
  if (offer.card.unproven.length) why.add("something_unproven")
  if (!alone || alone.until <= now || alone.until > alone.at + ALONE_DAYS * DAY) why.add("not_allowed_alone")
  else if (!inside(alone.hours, now)) why.add("outside_hours")
  return why.size ? { ok: false, why: [...why], says: [...why].map(one => SAYS[one]) } : { ok: true }
}

/** Throws a plain sentence when this yes does not carry this offer, at this place, now. */
export function checkYes(offer: Offer, yes: Yes, place: LivePlace, now: Millis): void {
  if (yes.offer !== offer.id || yes.seen !== seenOf(offer)) throw new Stop("What was agreed to is not what is here now, so nothing was done. Please look at it again.")
  if (yes.at >= offer.made + (OFFER_DAYS + 1) * DAY || offer.made > now + 60_000) throw new Stop(`This card is older than ${OFFER_DAYS} days. Please look at a new one.`)
  if (yes.at > now + 60_000 || now - yes.at > YES_MINUTES * 60_000) throw new Stop(`The yes is older than ${YES_MINUTES} minutes. Please look at it again.`)
  if (yes.by !== "alone") { if (!isPerson(yes.by)) throw new Stop("Only a person can put something live."); return }
  const may = mayGoLive(offer, place, now)
  if (!may.ok) throw new Stop(`This cannot go live without a person. ${may.says.join(" ")}`)
}

/** Who may do something. Going back with loss of data needs the owner. */
export const whoDecides = (action: Pick<LiveAction, "kind"> & { data?: boolean }): "owner" | "person" | "anyone" => (action.kind === "release.go_back" && action.data ? "owner" : LIVE_NEEDS[action.kind])

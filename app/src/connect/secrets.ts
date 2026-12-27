// What a key is in words, and what to do about one that cannot be used.

import type { State } from "../states"
import { putting } from "./asked"
import { plainName } from "./say"
import type { Row } from "./use"

export type Secret = Row<"secrets.list">

export const KIND: Record<NonNullable<Secret["kind"]>, string> = { key: "A key", password: "A password", sign_in: "A sign-in", client: "Name and key of an app" }

/** `act`: what puts it right. Null: nothing has to be done. */
export const IS: Record<Secret["state"], { mark: State; says: string; means: string; act: string | null }> = {
  ready: { mark: "done", says: "It can be used", means: "", act: null },
  missing: { mark: "stuck", says: "Nobody has put it in yet", means: "What needs it waits, and goes on by itself once it is there.", act: "Put it in" },
  sign_in_again: { mark: "stuck", says: "Somebody has to sign in again", means: "What needs it waits, and goes on by itself after that.", act: "Sign in again" },
  ended: { mark: "stuck", says: "Its time is over", means: "It is not sent any more. What needs it waits until there is a new one.", act: "Put in a new one" },
  refused: { mark: "stuck", says: "The service did not take it any more", means: "What needs it waits until there is a new one.", act: "Put in a new one" },
  closed: { mark: "out", says: "The place where it is kept is locked", means: "What needs it waits, and goes on by itself once that place is open again.", act: null },
}
const FIRST: readonly Secret["state"][] = ["missing", "sign_in_again", "ended", "refused", "closed", "ready"]
export const inOrder = (all: readonly Secret[]): Secret[] => [...all].sort((a, b) => FIRST.indexOf(a.state) - FIRST.indexOf(b.state) || titleOf(a).localeCompare(titleOf(b)))

/** What a person calls it: what it is for. Its name in the files stands under it. */
export const titleOf = ({ about, name }: Pick<Secret, "about" | "name">): string => about.trim().replace(/\.$/, "") || name

/** Who uses it, for the middle of a sentence. The factory says it as a kind and a name: "connector linear", "provider acme", "forge garden-shop". */
export function userOf(by: string, named: (id: string) => string | undefined = () => undefined): string {
  const [what = "", ...rest] = by.split(" ")
  const name = rest.join(" ")
  if (!name) return plainName(by)
  const known = named(name) ?? plainName(name)
  switch (what) {
    case "connector":
      return known
    case "provider":
      return `models of ${known}`
    case "computer":
      return `the product of ${known}, while it is tried`
    case "forge":
      return `the code of ${known}`
    case "person":
      return "somebody who tried whether it works"
    default:
      return `${plainName(what).toLowerCase()} ${name}`
  }
}

/** For the beginning of one. */
export const upper = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1)

const WHOSE: Record<Secret["of"], string> = { machine: "Every factory on that computer", factory: "This factory", project: "One project", person: "One person" }
export const sayOf = ({ of, whose }: Pick<Secret, "of" | "whose">): string => (whose ? (of === "project" ? `The project ${whose}` : `Only ${whose}`) : WHOSE[of])

const PLACE: Record<string, string> = { file: "In the vault of the factory", keychain: "In the Keychain of the factory's computer", given: "Whoever runs the factory's computer gave it", "1password": "In 1Password", hashicorp: "On a vault server of your own", command: "A program on the factory's computer gives it" }
export const sayPlace = (place: string): string => (Object.hasOwn(PLACE, place) ? PLACE[place]! : `In ${place}`)

export const DAY = 86_400_000
/** So long before its end it is said that it ends. */
export const SOON = 14 * DAY
export const endsSoon = ({ ends, state }: Pick<Secret, "ends" | "state">, now: number): boolean => state === "ready" && !!ends && ends - now < SOON

/** Asks for a new value, with everything that is known about the old one. */
export const replacing = (of: Secret): void =>
  putting.set({ do: of.state === "missing" ? "add" : "replace", name: of.name, about: titleOf(of), hosts: of.hosts ?? [], kind: of.kind === "password" || of.kind === "client" ? of.kind : "key", fixed: true })

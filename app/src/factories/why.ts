// Why a factory cannot be reached, in the words of the client contract, and what to do about it. No text of ssh or of a
// server is ever shown.

import { WORDS } from "../../../shell/connect/contract/client-contract"
import type { AddStep } from "./connect"

export type Why = Extract<AddStep, { step: "problem" }>["why"]
type Of = { name: string; server: string; login: string | null }

/** What belongs to adding one, and is no state of a factory. */
const ADDING = {
  "not-an-address": "This is no address that can be used. Behind ssh it looks like anna@studio.example.com, or only studio when your ssh settings have that name. On the web it begins with https://.",
  "wrong-code": "This code is not right. Look at it once more: it has twelve letters and digits.",
  "code-ended": "This code was used already, or its time is over. Ask for a new one.",
  "not-saved": "The factory let you in, and this computer could not keep it. Its disk may be full, or your keychain locked. Your code still counts.",
} as const

export function sayWhy(why: Why, { name, server, login }: Of): string {
  const says: string = why in WORDS ? WORDS[why as keyof typeof WORDS].says : ADDING[why as keyof typeof ADDING]
  const filled = says.replace(/\{(name|server|login)\}/g, (_, part: string) => (part === "name" ? name : part === "server" ? server : login || "your login"))
  return says.startsWith("{name}") ? filled[0]!.toUpperCase() + filled.slice(1) : filled
}

/** What a person can do, where the sentence of the contract only says what is wrong. */
const DO: Partial<Record<Why, string>> = {
  "no-network": "Connect it to a network, and try again.",
  "server-silent": "It may be off, or only be reached from another network. Look at the address, too.",
  "factory-down": "Ask whoever looks after that computer to start it.",
  "too-much-data": "Try it again. When it stays like this, ask whoever looks after that computer.",
  certificate: "Nothing was sent to it. Whoever looks after it can renew it.",
  "app-too-old": "Update the app, and try again.",
  "not-saved": "Make room or unlock it, and try again.",
  moved: "Ask whoever looks after it for the new address.",
}
export const doOf = (why: Why): string => DO[why] ?? ""

/** Whether another address can be the way on, beside trying it again. */
export const mayBeElsewhere = (why: Why): boolean => ["server-silent", "login-refused", "no-daychain", "login-not-allowed", "moved", "certificate"].includes(why)

const TITLES: Partial<Record<Why, string>> = {
  "no-network": "This computer is offline",
  "server-silent": "The computer does not answer",
  "factory-down": "The factory on it does not run",
  "factory-updating": "It is being updated",
  "server-unknown": "Its key has to be compared first",
  "server-key-changed": "It shows another key than before",
  "login-refused": "It did not let you log in",
  "between-refused": "The computer on the way did not let you through",
  "no-daychain": "There is no Daychain on it",
  "login-not-allowed": "Your login may not reach this factory",
  "other-factory": "Another factory answers there",
  "not-proven": "It cannot prove who it is",
  certificate: "Its certificate is not good",
  "app-too-old": "This app is too old for it",
  "factory-too-old": "The Daychain on it is too old",
  moved: "It has moved",
  "signed-out": "This device is signed out there",
  "sign-in-locked": "Your keychain is locked",
  "too-much-data": "It sent too much",
  "not-an-address": "That is not an address",
  "wrong-code": "The code is not right",
  "code-ended": "The code does not count any more",
  "not-saved": "It could not be kept on this computer",
}
export const titleOf = (why: Why): string => TITLES[why] ?? "It did not work"

/** What comes next: a code again, another address, or the same step once more. */
export const nextOf = (why: Why): "code" | "address" | "again" => (why === "wrong-code" || why === "code-ended" ? "code" : why === "not-an-address" ? "address" : "again")

/** At which of the four steps it stands: where it leads, whose computer it is, which factory, being let in. */
export const stepOf = (why: Why): 0 | 1 | 2 | 3 =>
  ["no-network", "server-silent", "not-an-address", "between-refused"].includes(why) ? 0 : ["server-unknown", "server-key-changed", "login-refused", "certificate"].includes(why) ? 1 : ["wrong-code", "code-ended", "not-saved", "signed-out", "sign-in-locked", "too-much-data"].includes(why) ? 3 : 2

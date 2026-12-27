// Sentences of this folder. Whatever others wrote goes through quote() before it stands in one, so that it can never be taken for the service's own.

import { cut, line } from "../../../api/src/words"
import { redactOutside } from "../../../engine/src/loop/redact"

export { count, few, listed, quote, upper } from "../../../api/src/words"

/** One line, as it is stored: nothing hidden in it, nothing cut in half. */
export const oneLine = (text: string, most: number): string => cut(line(text), most)
/** The same for what somebody typed or an engine said. Keys go before it is cut, so that no half of one stays. */
export const typed = (text: string, most: number): string => oneLine(redactOutside(text), most)

/** The name of an improvement for people and programs, as every command takes it. */
export const idOf = (number: number): string => `im_${number}`
/** How bad something is, by its number. */
export const BAD = ["it is only a detail", "it is a small thing", "it is bad", "it could hardly be worse"] as const

/** Each line on its own, so that nothing in a text can end the quote. Every sign that some program takes for the end of a line counts as one. */
export const quoted = (text: string): string => text.split(/\r\n|[\n\r\u000B\u000C\u0085\u2028\u2029]/).map(one => `> ${one}`.trimEnd()).join("\n")

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]
export const day = (at: number): string => { const d = new Date(at); return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}` }

export const times = (n: number): string => (n === 1 ? "once" : n === 2 ? "twice" : `${n <= 12 ? ["three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"][n - 3] : n.toLocaleString("en-US")} times`)
/** "2.5 seconds", "9 of 10". A share is told as cases, because that is what was counted. */
export const amount = (value: number, unit: string, cases: number): string => (unit === "share" ? `${Math.round(value * cases)} of ${cases}` : `${Math.round(value * 10) / 10} ${unit}`)

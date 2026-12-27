// The closed network of each place, and the wall between the products and the
// server itself. A closed network of Docker has no way out, but it still leads to
// every program that listens on the server, for example its SSH. The rule here
// closes that way too.

import { spawn } from "node:child_process"
import { Later, Stop } from "../words"

export type Net = { subnet: string; gateway: string; bridge: string; /** Keeps the first few for databases. */ address(n: number): string }

/** 2,048 places with 29 addresses each, in a range that home and office networks seldom use. */
export const MOST_PLACES = 2_048
const USUAL = 213
let second = USUAL
/** Another range for a second keeper on the same server, for example for tests: "10.215". It gets networks and a wall of its own, so neither of the two can touch what belongs to the other. Said once, before anything is made. */
export function useRange(range: string): void {
  const found = /^10\.(\d{1,3})$/.exec(range), number = Number(found?.[1])
  if (!found || number > 255) throw new Stop('A range is written like "10.215".')
  second = number
}
const table = () => (second === USUAL ? "dc_live" : `dc_live_10_${second}`)
const prefix = () => (second === USUAL ? "dcl" : `dcr${second.toString(16).padStart(2, "0")}`)
export const OUT_PORT = 3128
export const FIRST_PRODUCT = 6, LAST_PRODUCT = 30

export function netOf(index: number): Net {
  if (!(index >= 0 && index < MOST_PLACES)) throw new Later("There is no free network for another place on this server.")
  const base = index * 32, address = (n: number) => `10.${second}.${base >> 8}.${(base & 255) + n}`
  return { subnet: `${address(0)}/27`, gateway: address(1), bridge: `${prefix()}${index.toString(16).padStart(3, "0")}`, address }
}

/** Which network an address belongs to. Null when it is none of ours. */
export function indexOf(address: string): number | null {
  const parts = address.replace(/^::ffff:/, "").split(".").map(Number)
  return parts.length === 4 && parts[0] === 10 && parts[1] === second ? Math.floor((parts[2]! * 256 + parts[3]!) / 32) : null
}

/** Only answers, and the one door to approved names, come from a product to the server. In a table of our own, so no other rule is touched. */
export const wall = (): string => `table inet ${table()}
delete table inet ${table()}
table inet ${table()} {
  chain in {
    type filter hook input priority -10; policy accept;
    iifname != "${prefix()}*" accept
    ct state established,related accept
    ip saddr 10.${second}.0.0/16 ip daddr 10.${second}.0.0/16 tcp dport ${OUT_PORT} accept
    drop
  }
}
`

export type Guard = { up(): Promise<void>; stands(): Promise<boolean>; down(): Promise<void> }

function nft(args: string[], input = ""): Promise<{ code: number; text: string }> {
  return new Promise(resolve => {
    const child = spawn("nft", args, { stdio: ["pipe", "pipe", "pipe"] })
    let text = ""
    child.stdout.on("data", (part: Buffer) => (text += part))
    child.stderr.on("data", (part: Buffer) => (text += part))
    child.stdin.on("error", () => {})
    child.on("error", () => resolve({ code: 127, text: "nft is not installed." }))
    child.on("close", code => resolve({ code: code ?? 1, text }))
    child.stdin.end(input)
  })
}

export const firewall = (): Guard => ({
  async up() {
    const { code, text } = await nft(["-f", "-"], wall())
    if (code !== 0) throw new Stop(`The wall between the products and this server could not be put up, so no product is started. ${text.trim().split("\n")[0] ?? ""}`)
  },
  stands: async () => (await nft(["list", "table", "inet", table()])).text.includes(`"${prefix()}*"`),
  down: async () => void (await nft(["delete", "table", "inet", table()])),
})

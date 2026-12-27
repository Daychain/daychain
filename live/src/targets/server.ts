// A server of the owner, through the door of its keeper. For the server on which
// the factory runs that is a socket, and for another one a pipe over SSH. This
// side holds nothing: whoever got no answer asks again with the same number.

import { spawn } from "node:child_process"
import type { Socket } from "node:net"
import { Duplex } from "node:stream"
import { spawnDocker } from "../../../engine/src/computer/docker"
import type { Copy, Handed, Id, LivePlace, LogLine, Order, OrderReport, PlaceEvent, PlaceId, PlaceState, Release, SetAside, Target, TargetFacts, TargetRef } from "../../contract"
import { askKeeper, askOnce, type Line } from "../keeper/door"
import { Stop } from "../words"

export type ServerTarget = Target & { places(): Promise<LivePlace[]>; copies(place: PlaceId): Promise<Copy[]>; aside(place: PlaceId, copy: Id): Promise<SetAside> }

export function serverTarget(ref: Extract<TargetRef, { kind: "server" }>, line: Line): ServerTarget {
  return {
    ref,
    look: () => askOnce<TargetFacts>(line, { ask: "look" }),
    async bring(release: Release, image: ReadableStream<Uint8Array> | null) {
      // Without an image first: mostly it is there already, because factory and keeper use the same Docker.
      const had = await askOnce<{ had: boolean }>(line, { ask: "bring", release, bytes: 0 }).then(() => true, (error: Error) => { if (image && /not on this server/.test(error.message)) return false; throw error })
      if (!had) await askOnce(line, { ask: "bring", release, bytes: release.bytes }, { bytes: image as unknown as AsyncIterable<Uint8Array> })
    },
    order: (order: Order, handed: Handed) => askOnce<OrderReport>(line, { ask: "order", order, secrets: [...handed.secrets.keys()] }, { secrets: handed.secrets }),
    report: order => askOnce<OrderReport | null>(line, { ask: "report", order }),
    state: place => askOnce<PlaceState>(line, { ask: "state", place }).catch(error => { if (/no such place/.test((error as Error).message)) return null; throw error }),
    events: (after, signal) => askKeeper(line, { ask: "events", after }, { signal }) as AsyncIterable<PlaceEvent>,
    logs: (place, o) => askOnce<LogLine[]>(line, { ask: "logs", place, ...o }),
    places: () => askOnce<LivePlace[]>(line, { ask: "places" }),
    copies: place => askOnce<Copy[]>(line, { ask: "copies", place }),
    aside: (place, copy) => askOnce<SetAside>(line, { ask: "aside", place, copy }),
    close: async () => {},
  }
}

/** The door of a keeper on another server, through a program that passes bytes on: `ssh … keeper line --door …`. The words are a list and never go through a shell on this side. */
export const lineOver = (words: string[]): Line => () => {
  const child = spawn(words[0]!, words.slice(1), { stdio: ["pipe", "pipe", "ignore"] }), both = Duplex.from({ writable: child.stdin, readable: child.stdout } as never)
  child.on("error", error => both.destroy(error))
  both.on("close", () => child.kill())
  return both as unknown as Socket
}

/** The image as one stream, for a server that has another Docker. */
export async function* savedImage(name: string): AsyncIterable<Uint8Array> {
  const child = spawnDocker(["save", name])
  child.stdin.end()
  const ended = new Promise<number | null>(resolve => { child.on("close", resolve); child.on("error", () => resolve(null)) })
  for await (const part of child.stdout) yield part as Buffer
  if ((await ended) !== 0) throw new Stop("The image could not be read.")
}

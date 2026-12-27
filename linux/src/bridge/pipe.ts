// Carries channels between the pipe to the app and the factory's door. It understands frames, and nothing of what is in them.
//
// The brakes. When the app reads slowly, every door connection stops reading, so nothing piles up here. When the door takes the bytes of one channel
// slowly, that channel may keep `held` bytes here. Past that the bridge stops reading the pipe if it is the only channel, as when a project is sent;
// beside others it breaks that one off, because waiting for it would hold up all the others.

import { BRIDGE_FRAME as FRAME } from "../contract"
import { DoorLine } from "./door-line"
import { frame, readFrames } from "./frames"

const HELD = 1024 * 1024

type Pipe = { from: NodeJS.ReadableStream; to: NodeJS.WritableStream }

/** Ends with 0 when the app closes the pipe, and with 1 after bytes that are no frame. */
export function carry({ from, to }: Pipe, door: string): Promise<0 | 1> {
  const channels = new Map<number, DoorLine>()
  let full = false, waitsFor: DoorLine | null = null

  const send = (bytes: Buffer): void => {
    if (to.write(bytes) || full) return
    full = true
    for (const line of channels.values()) line.pause()
    to.once("drain", () => {
      full = false
      for (const line of channels.values()) line.resume()
    })
  }

  function open(channel: number): void {
    const over = (kind: number) => { if (channels.get(channel) !== line) return; channels.delete(channel); send(frame(kind, channel)); goOn(line) }
    const line = new DoorLine(door, {
      data(bytes) { for (let at = 0; at < bytes.length; at += FRAME.mostBytes) send(frame(FRAME.data, channel, bytes.subarray(at, at + FRAME.mostBytes))) },
      end: () => over(FRAME.end), gone: () => over(FRAME.gone), taken: () => goOn(line),
    })
    channels.set(channel, line)
    if (full) line.pause()
  }

  function pass(channel: number, bytes: Buffer): void {
    const line = channels.get(channel)
    line?.write(bytes)
    if (!line || line.held < HELD) return
    if (channels.size > 1) return drop(channel, true)
    waitsFor = line
    from.pause()
  }
  function goOn(line: DoorLine): void {
    if (waitsFor !== line) return
    waitsFor = null
    from.resume()
  }

  function drop(channel: number, tell: boolean): void {
    const line = channels.get(channel)
    channels.delete(channel)
    if (!line) return
    line.close()
    if (tell) send(frame(FRAME.gone, channel))
    goOn(line)
  }

  return new Promise((done) => {
    const stop = (code: 0 | 1) => { for (const channel of [...channels.keys()]) drop(channel, false); done(code) }
    const read = readFrames((kind, channel, bytes) => {
      if (kind === FRAME.open) { if (channels.has(channel)) throw new Error("This channel is open already."); open(channel) }
      else if (kind === FRAME.data) pass(channel, bytes)
      else if (kind === FRAME.end) channels.get(channel)?.end()
      else drop(channel, false)
    })
    from.on("data", (piece: Buffer) => { try { read(piece) } catch { stop(1) } })
    from.on("end", () => stop(0)).on("error", () => stop(0))
    to.on("error", () => stop(0))
  })
}

// The pictures that prove something, kept for as long as the window lives. A proof never changes, so one that was fetched
// stands in the result, in the talk and at its point, and stays when the factory does not answer any more.

import { useEffect, useState } from "react"
import type { Id } from "@protocol"
import { useCalls, useStatus } from "../calls"
import type { Seen } from "./words"

/** A picture stands upright or lies. Only the picture itself says which. */
export type Shape = "phone" | "window"
export type Shot = { url: string; shape: Shape }

/** By the digest of the file, the one that was used last at the end. */
const kept = new Map<string, Shot>()
const MOST = 60

function keep(digest: string, shot: Shot): void {
  kept.set(digest, shot)
  const [oldest] = kept
  if (kept.size <= MOST || !oldest) return
  kept.delete(oldest[0])
  // What is on screen stays there: an address is only needed to load the picture.
  URL.revokeObjectURL(oldest[1].url)
}

/** Whether this file is a picture at all, and how it lies. A file from a check is only believed when the browser can draw it. */
const shapeOf = (url: string): Promise<Shape | null> =>
  new Promise((done) => {
    const image = new Image()
    image.onload = () => done(image.naturalHeight > image.naturalWidth ? "phone" : "window")
    image.onerror = () => done(null)
    image.src = url
  })

/** One picture: `shot` once it is here, `bad` when it cannot be had now. Then it is asked for again when the factory is back. */
export function useShot(project: Id, { run, id, sha256 }: Seen): { shot: Shot | null; bad: boolean } {
  const calls = useCalls()
  const here = useStatus().is !== "away"
  const [end, setEnd] = useState<{ of: string; bad: boolean } | null>(null)
  const there = kept.has(sha256)
  useEffect(() => {
    if (there || !here) return
    const stop = new AbortController()
    void (async () => {
      const answer = await calls.file("proof.get", { project, run, proof: id }, stop.signal)
      if (stop.signal.aborted) return
      if (answer.got !== "file") return setEnd({ of: sha256, bad: true })
      const url = URL.createObjectURL(answer.file)
      const shape = await shapeOf(url)
      if (!shape || kept.has(sha256)) URL.revokeObjectURL(url)
      else keep(sha256, { url, shape })
      if (!stop.signal.aborted) setEnd({ of: sha256, bad: !shape })
    })()
    return () => stop.abort()
  }, [calls, project, run, id, sha256, here, there])
  const shot = kept.get(sha256) ?? null
  return { shot, bad: !shot && (!here || (end?.of === sha256 && end.bad)) }
}

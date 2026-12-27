// What becomes of what the command writes. A slow reader gets all of it, because everything waits for it. A reader that has seen enough, as `head`
// has, ends the command without a word. A disk that is full is told, because half an answer looks like a whole one.

import type { WriteStream } from "node:tty"

type Broken = NodeJS.ErrnoException
/**
 * Gives what went wrong so far. The next thing that a command wants to say then fails, so that it puts everything away and ends. It can also go wrong
 * after the last word was said, because a pipe takes what it is given only bit by bit: `late` hears that.
 */
export function hear({ stdout, stderr }: { stdout: WriteStream; stderr: WriteStream }, late: (why: Broken) => void): () => Broken | null {
  let broken: Broken | null = null
  stderr.on("error", () => {})
  stdout.on("error", (why: Broken) => {
    if (broken) return
    broken = why
    stdout.write = () => { throw why }
    late(why)
  })
  return () => broken
}

/** That is how a shell sees a program whose reader has gone, and it is no fault. */
export const seenEnough = (why: Broken): boolean => why.code === "EPIPE"
export const saysOf = (why: Broken): string => `The answer is not whole: ${{ ENOSPC: "the disk is full", EDQUOT: "your part of the disk is used up", EFBIG: "the file may not become larger", EIO: "the disk or the terminal does not take it" }[why.code ?? ""] ?? why.message}.`

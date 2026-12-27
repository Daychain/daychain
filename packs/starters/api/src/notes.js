// Notes in one file. A note is only kept once the file is written.

import { randomUUID } from "node:crypto"
import { mkdir, readFile, rename, writeFile } from "node:fs/promises"
import { dirname } from "node:path"

export const LONGEST = 2000

export async function openNotes(file) {
  let notes = await readFile(file, "utf8").then(JSON.parse, error => { if (error.code === "ENOENT") return []; throw error })
  let last = Promise.resolve()
  /** One change after the other, so that two at the same time do not lose a note. */
  const change = make => {
    const result = last.then(async () => {
      const next = make(notes)
      await mkdir(dirname(file), { recursive: true })
      await writeFile(`${file}.new`, JSON.stringify(next, null, 2))
      await rename(`${file}.new`, file)
      notes = next
    })
    last = result.catch(() => {})
    return result
  }
  return {
    all: () => notes,
    async add(text) {
      const note = { id: randomUUID(), text, at: new Date().toISOString() }
      await change(now => [note, ...now])
      return note
    },
    /** Says whether there was such a note. */
    async remove(id) {
      let found = false
      await change(now => { found = now.some(note => note.id === id); return now.filter(note => note.id !== id) })
      return found
    },
  }
}

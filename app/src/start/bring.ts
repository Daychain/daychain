// Making a project out of what somebody chose. A folder is brought as a copy: the factory reads that copy and works in it,
// and the folder on this computer is not written to.
//
//   In the desktop app, for the factory on this Mac: the app knows where the folder is, and the factory copies it with its
//   history. From a page, or for a factory somewhere else: the files go there, as they are now, without the history.

import { useCallback, useEffect, useRef, useState } from "react"
import { call, inApp } from "../../../shell/ui/calls"
import { useCalls, useChange, wordsOf, type Problem } from "../calls"
import type { Factory } from "../factory"
import { useName } from "../ask/name"
import { useStore } from "../store"
import { native } from "../native"
import { bundleOf } from "./bundle"
import { look, MOST_BYTES, MOST_FILES, nameFrom, sizeOf, type Found } from "./folder"
import { isNear } from "./where"

export type Starter = "web" | "api" | "cli" | "none"

export type Bringing =
  | { is: "nothing" }
  /** Looks through the folder, here on this computer. */
  | { is: "looking" }
  /** It was looked through, and nothing left this computer. The person sees what would go. */
  | { is: "seen"; found: Found }
  | { is: "packing"; done: number; all: number }
  | { is: "sending"; bytes: number }
  /** The factory makes the project. `says` is its own sentence about it. */
  | { is: "making"; says: string }
  /** `plain`: the folder is no repository. Then its files can still be brought. */
  | { is: "wrong"; what: string; now: string; plain: boolean }

const NOTHING: Bringing = { is: "nothing" }

/** Whether the app can hand over a folder by where it is. */
export const useByPath = (factory: Factory): boolean => useStore(native, ({ info }) => inApp() && !!info?.calls.includes("path_choose")) && isNear(factory)

function tooMuch(found: Found): string | null {
  if (!found.pieces.length) return "There is nothing in this folder that the team could work on."
  if (found.pieces.length <= MOST_FILES && found.bytes <= MOST_BYTES) return null
  const largest = found.largest.map(({ path, bytes }) => `${path} (${sizeOf(bytes)})`).join(", ")
  return `It is ${sizeOf(found.bytes)} in ${found.pieces.length} files, and a page can bring ${sizeOf(MOST_BYTES)} in ${MOST_FILES}. The largest are ${largest}.`
}

export function useBring(onMade: (project: string) => void) {
  const name = useName()
  const calls = useCalls()
  const create = useChange("projects.create")
  const [state, setState] = useState<Bringing>(NOTHING)
  const stop = useRef<AbortController | null>(null)
  useEffect(() => () => stop.current?.abort(), [])

  const failed = useCallback((why: Problem, plain = false) => setState({ is: "wrong", ...wordsOf(why, name), plain }), [name])

  const send = create.send
  const make = useCallback(
    async (input: Parameters<typeof send>[0], plain = false): Promise<void> => {
      setState({ is: "making", says: "" })
      const end = await send(input, { says: "the project" })
      if (end.is === "done") {
        // The job ends with what was found, and says for which project.
        const { project } = end.data as unknown as { project?: string }
        if (!project) return setState({ is: "wrong", what: "The factory has it and did not say under which name.", now: "It stands with your projects.", plain: false })
        setState(NOTHING)
        onMade(project)
      } else if (end.is === "no" || end.is === "lost") failed(end.why, plain)
    },
    [send, failed, onMade],
  )

  return {
    state: state.is === "making" && create.now.is === "works" ? { ...state, says: create.now.job.says } : state,
    busy: ["looking", "packing", "sending", "making"].includes(state.is),
    reset: () => (stop.current?.abort(), setState(NOTHING)),

    /** Asks for a folder in the window of the system. */
    async choose(): Promise<void> {
      const chosen = await call("path_choose", { what: "folder" }).catch(() => null)
      if (!chosen) return
      const called = nameFrom(chosen.path.split("/").filter(Boolean).at(-1) ?? "") || "My project"
      await make({ name: called, from: "repository", repository: chosen.path }, true)
    },
    /** Looks through the files that the browser gave. */
    async see(files: Iterable<File>): Promise<void> {
      setState({ is: "looking" })
      const found = await look(files).catch(() => null)
      if (!found) return setState({ is: "wrong", what: "This folder could not be read.", now: "It may be empty. Choose another one.", plain: false })
      const much = tooMuch(found)
      setState(much ? { is: "wrong", what: found.pieces.length ? "This folder is too large to bring from here." : "This folder has nothing to work on.", now: much, plain: false } : { is: "seen", found })
    },
    /** Brings what was seen. */
    async bring(found: Found): Promise<void> {
      const mine = (stop.current = new AbortController())
      const all = found.pieces.length
      setState({ is: "packing", done: 0, all })
      try {
        const bundle = await bundleOf(found.pieces, { at: Date.now(), stop: mine.signal, told: (done) => (done % 50 === 0 || done === all) && !mine.signal.aborted && setState({ is: "packing", done, all }) })
        setState({ is: "sending", bytes: bundle.size })
        const answer = await calls.bring({ name: `${found.name || "folder"}.bundle`, for: "project" }, bundle, mine.signal)
        if (mine.signal.aborted) return
        if (answer.got === "data") await make({ name: nameFrom(found.name) || "My project", from: "folder", file: answer.data.file })
        else if (answer.got === "problem") failed(answer.problem)
        else setState({ is: "wrong", what: "The folder did not arrive.", now: "The line broke on the way. Nothing was made of it, and you can bring it again.", plain: false })
      } catch {
        if (!mine.signal.aborted) setState({ is: "wrong", what: "A file of this folder could not be read.", now: "It may have changed just now. Choose the folder again.", plain: false })
      }
    },
    make,
  }
}

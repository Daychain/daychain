// Whether there is a newer Daychain, and where changing over to it is.

import { useReadSoon } from "../change/soon"
import type { Got, Job } from "../calls"
import { usePick } from "../remember"
import { useGoing, useDoes } from "./read"
import type { Output } from "./words"

type Check = Output<"updates.check">
const NOTHING = {} as const
const NAMES = ["updates.install", "updates.go_back", "backups.restore"] as const

export type NewerNow = {
  /** Null: it is not known, or not asked for. */
  check: Got<Check> | null
  now: Check | null
  /** The newer one, when there is one. */
  offer: Check | null
  /** The person said that they keep theirs. Then it is still there, and asks nothing. */
  keeps: boolean
  keep: (on: boolean) => void
  /** Nobody gave this factory an address for newer versions. That is a choice, and no trouble. */
  silent: boolean
  install: ReturnType<typeof useDoes<"updates.install">>
  /** The change over that goes on now, whoever began it. */
  working: Job | null
}

/** `from`: the address of the list. Null: none. Undefined: not known yet. */
export function useNewer(from: string | null | undefined): NewerNow {
  const check = useReadSoon("updates.check", from ? NOTHING : null)
  const install = useDoes("updates.install")
  const running = useGoing(NAMES, null)
  const [kept, setKept] = usePick("version/kept", "")
  const now = check?.data ?? null
  const offer = now && now.newest !== now.have ? now : null
  return { check: from ? check : null, now, offer, keeps: !!offer && kept === offer.newest, keep: (on) => setKept(on && offer ? offer.newest : ""), silent: from === null, install, working: install.now.is === "works" ? install.now.job : running }
}

/** The words of a release as single lines. A model or a person wrote them, so they are text and nothing else. */
export const notesIn = (notes: string): string[] =>
  notes
    .split("\n")
    .map((line) => line.replace(/^\s*(?:[-*•]|#+|\d+[.)])\s+/, "").trim())
    .filter(Boolean)

import { useEffect, useState } from "react"
import { fateOf, useCalls, useList } from "../calls"
import { useName } from "../ask/name"
import { useApp } from "../here"
import { useStore } from "../store"
import { WindowLine } from "../ui/Trouble"
import { useBroken } from "./Away"
import { useNames } from "./Trouble"
import { useFix, type Ways } from "./useFix"
import { tell, worstFirst, type Page, type Told } from "./words"

const PAGE = { limit: 200 } as const

type Props = {
  ways?: Ways
  /** Opens the page with all that is wrong. */
  onAll?: () => void
  /** The page that is open now. A line does not stand on the page that it leads to. */
  on?: Page | "trouble"
}

type Line = Pick<Told, "title" | "line" | "mark" | "fix"> & { key: string; closes: boolean }

/** Shorter than this is a blip, and nobody is told of it. */
const LATE_MS = 5_000
function useLate(away: boolean): boolean {
  const [late, setLate] = useState(false)
  useEffect(() => {
    setLate(false)
    if (!away) return
    const timer = setTimeout(() => setLate(true), LATE_MS)
    return () => clearTimeout(timer)
  }, [away])
  return away && late
}

/** Closed lines, until the window is opened anew. The same trouble that comes back later is told again. */
const closed = new Set<string>()

/**
 * The one line under the top bar, for what touches the whole window of the factory you are in: it does not answer, it is
 * not known what became of something you sent, or something is wrong with the factory itself. Never two: the worst one.
 */
export function BarLine({ ways, onAll, on }: Props) {
  const calls = useCalls()
  const broken = useBroken()
  const fates = useStore(calls.fates, (all) => all)
  const [troubles] = useList("trouble.list", PAGE)
  const names = useNames()
  const [, draw] = useState(0)
  const name = useName()
  const late = useLate(broken !== null)
  /** The factory answers and still refuses to tell what is new, so what stands here can be of before. */
  const deaf = useApp((state) => (state.connection.status === "down" ? state.connection.why : undefined))

  const lines: Line[] = []
  // Everything else is from before the line broke, so nobody knows whether it is still so.
  if (broken) {
    if (late) lines.push({ key: `line/${broken.title}`, title: broken.title, line: broken.line, mark: broken.mark, fix: broken.fix, closes: false })
  } else {
    if (deaf) lines.push({ key: "deaf", title: `${name} does not let this device listen`, line: deaf, mark: "away", fix: { is: "again" }, closes: false })
    for (const fate of fates) {
      if (fate.is === "arrived") continue
      const { what, now } = fateOf(fate)
      lines.push({ key: `fate/${fate.key}/${fate.is}`, title: what.replace(/\.$/, ""), line: now, mark: "away", fix: { is: "again" }, closes: true })
    }
    if (troubles.is === "there" && on !== "trouble")
      for (const trouble of worstFirst(troubles.data.items)) {
        const said = tell(trouble, names)
        if (said.reach === "window" && !(said.fix.is === "page" && said.fix.page === on)) lines.push({ ...said, key: `${trouble.id}/${trouble.since}`, closes: true })
      }
  }
  const open = lines.filter(({ key }) => !closed.has(key))
  const line = open[0]
  if (!line) return null
  const close = (): void => {
    closed.add(line.key)
    draw((n) => n + 1)
  }
  return <Shown key={line.key} line={line} ways={ways} onAll={line.closes && !line.key.startsWith("fate/") ? onAll : undefined} onClose={line.closes ? close : undefined} />
}

function Shown({ line, ways, onAll, onClose }: { line: Line; ways?: Ways; onAll?: () => void; onClose?: () => void }) {
  const { button, went } = useFix(line.fix, ways)
  // The page that puts it right comes first, then the page that tells more about it, and then asking again.
  const there = line.fix.is === "restart" || (line.fix.is === "page" && ways?.[line.fix.page])
  const fix = !there && onAll ? { name: "Look", run: onAll } : { name: button.name, run: () => !button.busy && button.run() }
  return <WindowLine mark={line.mark} title={line.title} says={went || line.line} fix={fix} onClose={onClose} urgent={line.mark === "wrong"} />
}

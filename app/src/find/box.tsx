// The box for finding and doing, for whoever draws it. Its code comes in the first quiet moment after the start: the first
// picture does without it. Somebody can be quicker than that, and then a plain field takes what he types and hands it over.

import { IconSearch } from "@tabler/icons-react"
import { useEffect, useState, type ComponentProps } from "react"
import { soon } from "../soon"
import { Icon } from "../ui/Icon"
import type { Finder as Whole } from "./Finder"

type Props = ComponentProps<typeof Whole>
export const asksIn = (inTab?: boolean): string => (inTab ? "What do you want to see here?" : "Find or do anything")

let typed = ""
function Plain({ first = "", inTab }: Props) {
  const [words, setWords] = useState(first)
  return (
    <div className="finder" data-tab={inTab || undefined}>
      <div className="finder-field">
        <Icon of={IconSearch} />
        <input className="finder-input" type="text" aria-label={asksIn(inTab)} placeholder={asksIn(inTab)} autoFocus autoComplete="off" spellCheck={false} value={words} onChange={(event) => setWords((typed = event.target.value))} />
      </div>
    </div>
  )
}

const load = async () => {
  const { Finder: Box } = await import("./Finder")
  return function WithWords({ first, ...props }: Props) {
    const [begun] = useState(typed || first)
    useEffect(() => void (typed = ""), [])
    return <Box {...props} first={begun} />
  }
}
export const Finder = soon(load, Plain, "early")

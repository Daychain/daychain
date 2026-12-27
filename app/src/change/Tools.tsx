import { IconChevronDown, IconChevronUp, IconDots, IconSearch, IconX } from "@tabler/icons-react"
import { useEffect, useRef, useState } from "react"
import { Button, IconButton } from "../ui/Button"
import { Segments } from "../ui/Choices"
import { Icon } from "../ui/Icon"
import { MenuButton, type MenuItem } from "../ui/Menu"

export type Part = "words" | "lines"

type Props = {
  part: Part
  onPart: (part: Part) => void
  /** "phone": only what fits. "small": one column only. */
  room: "phone" | "small" | "wide"
  beside: boolean
  onBeside: (beside: boolean) => void
  /** Whether notes were sent from here, so that there is something since then. */
  hasSince: boolean
  since: boolean
  onSince: (since: boolean) => void
  /** The words that somebody looks for. Null: the field is closed. */
  find: string | null
  found: { at: number; of: number }
  onFind: (words: string | null) => void
  onFound: (by: 1 | -1) => void
  menu: () => MenuItem[]
}

/** The line that stays above a change: in words or line by line, and how the lines are shown. */
export function Tools({ part, onPart, room, beside, onBeside, hasSince, since, onSince, find, found, onFind, onFound, menu }: Props) {
  const lines = part === "lines"
  const looks = lines && find !== null
  return (
    <div className="review-tools" data-looks={looks || undefined}>
      <Segments
        label="How to read it"
        of={[
          { id: "words", name: "In words" },
          { id: "lines", name: "Line by line" },
        ]}
        value={part}
        onChoose={onPart}
      />
      <span className="review-tools-end">
        {looks ? <FindBar words={find} found={found} onFind={onFind} onFound={onFound} /> : null}
        {lines && !looks ? <IconButton icon={IconSearch} label="Find in the lines" action="review.find" onPress={() => onFind("")} /> : null}
        {lines && hasSince && room !== "phone" ? (
          <Button pressed={since} onPress={() => onSince(!since)} action="review.since" tip="Only what is new since you sent your notes">
            Since my notes
          </Button>
        ) : null}
        {lines && room === "wide" ? (
          <Segments
            label="Old and new lines"
            of={[
              { id: "one", name: "One column" },
              { id: "two", name: "Old and new" },
            ]}
            value={beside ? "two" : "one"}
            onChoose={(way) => onBeside(way === "two")}
          />
        ) : null}
        <MenuButton label="More for this change" items={menu} placement="bottom-end">
          <Icon of={IconDots} />
        </MenuButton>
      </span>
    </div>
  )
}

/** Finds words in all lines, also in those that are far away. Enter goes to the next place. */
function FindBar({ words, found, onFind, onFound }: { words: string; found: Props["found"]; onFind: Props["onFind"]; onFound: Props["onFound"] }) {
  const field = useRef<HTMLInputElement | null>(null)
  // What is typed shows at once. The lines follow a moment later, or thousands of them are looked through with each letter.
  const [typed, setTyped] = useState(words)
  const latest = useRef(onFind)
  latest.current = onFind
  useEffect(() => field.current?.focus(), [])
  useEffect(() => {
    if (typed === words) return
    const timer = setTimeout(() => latest.current(typed), 150)
    return () => clearTimeout(timer)
  }, [typed, words])
  return (
    <span className="review-find" role="search">
      <input
        ref={field}
        className="field"
        type="search"
        aria-label="Find in the lines"
        placeholder="Find in the lines"
        value={typed}
        autoComplete="off"
        spellCheck={false}
        onChange={(event) => setTyped(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.nativeEvent.isComposing) (event.preventDefault(), typed === words ? onFound(event.shiftKey ? -1 : 1) : onFind(typed))
          if (event.key === "Escape") (event.preventDefault(), event.stopPropagation(), onFind(null))
        }}
      />
      <span className="review-find-count" role="status">
        {!words ? "" : found.of ? `${found.at + 1} of ${found.of}` : "Nothing"}
      </span>
      <IconButton icon={IconChevronUp} label="The place before" off={found.of ? undefined : "Nothing was found."} onPress={() => onFound(-1)} />
      <IconButton icon={IconChevronDown} label="The next place" off={found.of ? undefined : "Nothing was found."} onPress={() => onFound(1)} />
      <IconButton icon={IconX} label="Close" onPress={() => onFind(null)} />
    </span>
  )
}

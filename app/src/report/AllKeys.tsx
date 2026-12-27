// Every key on one page: those of the actions, as they are on this keyboard and as you changed them, and those that belong to
// a place and cannot be changed.

import { IconSearch } from "@tabler/icons-react"
import { useMemo, useState } from "react"
import { ACTIONS, type Action, type Group } from "../actions"
import { useFactory } from "../here"
import { keysOf, printed, spoken, useKeys } from "../keys"
import { goPage } from "../rooms"
import { Button } from "../ui/Button"
import { Field } from "../ui/Field"
import { PageHead, Section } from "../ui/Page"

const ORDER: Record<Group, string> = { "Go to": "Go somewhere", Do: "Do something", Talk: "Talk", Work: "Work, and reading a change", Tabs: "Tabs", Panes: "Panes", Layouts: "Arrange", Look: "Look", App: "The app" }

type Line = { id: string; name: string; does: string; keys: readonly string[]; desktop?: boolean }

/** What a key does in one place only. The places read them themselves, so they stand here once more. */
export const FIXED: readonly { title: string; lines: readonly Line[] }[] = [
  {
    title: "Where you write",
    lines: [
      { id: "send", name: "Send", does: "What stands in the field goes out.", keys: ["Enter"] },
      { id: "line", name: "A new line", does: "The text goes on, and nothing is sent.", keys: ["Shift+Enter"] },
      { id: "name", name: "Name somebody", does: "A colleague, a goal or a file, from a list.", keys: ["@"] },
      { id: "slash", name: "Find or do anything", does: "As the first letter of a message.", keys: ["/"] },
    ],
  },
  {
    title: "A question that waits for you",
    lines: [
      { id: "choose", name: "Choose an answer", does: "The first to the fourth.", keys: ["1", "2", "3", "4"] },
      { id: "answer", name: "Send the answer", does: "The one that is chosen.", keys: ["Enter"] },
    ],
  },
  {
    title: "Lists, menus and windows",
    lines: [
      { id: "move", name: "One line up or down", does: "In every list and menu.", keys: ["Up", "Down"] },
      { id: "ends", name: "To the first or the last line", does: "In a list.", keys: ["Home", "End"] },
      { id: "open", name: "Open the line", does: "The one that you are on.", keys: ["Enter"] },
      { id: "close", name: "Close it", does: "A menu, a window, or something that you began to drag.", keys: ["Escape"] },
      { id: "next", name: "To the next button or field", does: "The first press offers the way to the content.", keys: ["Tab"] },
    ],
  },
]

const Kbd = ({ of }: { of: string }) => (
  <kbd className="kbd">
    <span aria-hidden="true">{printed(of)}</span>
    <span className="sr-only">{spoken(of)}</span>
  </kbd>
)

function Lines({ of }: { of: readonly Line[] }) {
  return (
    <ul className="keys-lines">
      {of.map(({ id, name, does, keys, desktop }) => (
        <li key={id}>
          <span>
            <b>{name}</b>
            <span className="report-quiet">
              {does}
              {desktop ? " Only in the desktop app: a browser has this key for itself." : ""}
            </span>
          </span>
          <span className="keys-of">
            {keys.map((key) => (
              <Kbd key={key} of={key} />
            ))}
          </span>
        </li>
      ))}
    </ul>
  )
}

/** Every action with a key, in the groups of the list of actions. None can be left out: the group is asked of each action. */
export function groupsOf(actions: readonly Action[]): { title: string; lines: Line[] }[] {
  const lines = (group: Group): Line[] => actions.filter((action) => action.group === group && keysOf(action).length).map((action) => ({ id: action.id, name: action.name, does: action.does, keys: keysOf(action), ...(action.desktop ? { desktop: true } : {}) }))
  return (Object.keys(ORDER) as Group[]).map((group) => ({ title: ORDER[group], lines: lines(group) }))
}

export function AllKeys() {
  const factory = useFactory()
  const { own, set } = useKeys()
  const [words, setWords] = useState("")
  const groups = useMemo(() => {
    const asked = words.trim().toLowerCase()
    const has = ({ name, does, keys }: Line): boolean => `${name} ${does} ${keys.map((key) => `${printed(key)} ${spoken(key)}`).join(" ")}`.toLowerCase().includes(asked)
    // The keys are read through functions, so the two values that change them are named here.
    return [...groupsOf(ACTIONS), ...FIXED].map(({ title, lines }) => ({ title, lines: lines.filter(has) })).filter(({ lines }) => lines.length)
  }, [words, own, set])
  return (
    <>
      <PageHead
        title="Every key"
        says="As they are on this keyboard. What stands at the end belongs to its place, and stays as it is."
        act={
          <Button onPress={() => goPage(factory, "setting:keyboard")}>Change keys…</Button>
        }
      />
      <Field label="Find a key, or what it does" bare icon={IconSearch} example="Find a key, or what it does" type="search" value={words} onChange={setWords} first />
      <div className="keys-groups">
        {groups.map(({ title, lines }) => (
          <Section key={title} title={title}>
            <Lines of={lines} />
          </Section>
        ))}
      </div>
      {groups.length ? null : <p className="report-quiet">No key and no action is called that.</p>}
    </>
  )
}

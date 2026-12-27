import { IconRotate2, IconX } from "@tabler/icons-react"
import { useEffect, useMemo, useRef, useState } from "react"
import { ACTIONS, type Action, type Group } from "../actions"
import { clashes, firstKeys, isChanged, keyOf, keysOf, onApple, orderly, printed, refused, resetKeys, setKeys, setKeySet, spoken, useKeys, type KeySet } from "../keys"
import { goPage } from "../rooms"
import { current, setKeys as showKeys, useUi } from "../ui"
import { Icon } from "../ui/Icon"
import { Sheet } from "../ui/Sheet"

const GROUPS: Group[] = ["Go to", "Do", "Talk", "Work", "Tabs", "Panes", "Layouts", "Look", "App"]
const SETS: { id: KeySet; label: string }[] = [
  { id: "auto", label: "As this device" },
  { id: "mac", label: "Mac" },
  { id: "other", label: "Windows and Linux" },
]

export const Key = ({ of }: { of: string }) => (
  <kbd className="kbd">
    <span aria-hidden="true">{printed(of)}</span>
    <span className="sr-only">{spoken(of)}</span>
  </kbd>
)

/** Waits for the next key and says what it would do. */
function Taker({ action, onDone }: { action: Action; onDone: () => void }) {
  const [taken, setTaken] = useState<string | null>(null)
  const [no, setNo] = useState<{ key: string; why: string } | null>(null)
  const box = useRef<HTMLDivElement | null>(null)
  const others = taken ? clashes(action.id, taken) : []
  // With a digit in it an action takes all nine: the pressed digit stands for them.
  const digit = firstKeys(action).some((key) => key.endsWith("#"))
  useEffect(() => box.current?.focus(), [])
  const use = (key: string) => {
    for (const other of clashes(action.id, key)) setKeys(other.id, keysOf(other).filter((each) => !clashes(other.id, each).some((one) => one.id === action.id) && orderly(each) !== orderly(key)))
    setKeys(action.id, [key, ...keysOf(action).slice(1).filter((each) => each !== key)])
    onDone()
  }
  return (
    <div
      ref={box}
      className="key-take"
      tabIndex={-1}
      role="group"
      aria-label={`New key for ${action.name}`}
      onKeyDown={(event) => {
        if (taken && (event.key === "Tab" || event.key === "Enter" || event.key === " ")) return
        event.preventDefault()
        event.stopPropagation()
        event.nativeEvent.stopImmediatePropagation()
        if (event.key === "Escape") return onDone()
        const key = keyOf(event.nativeEvent)
        if (!key) return
        const why = refused(key)
        setNo(why ? { key, why } : null)
        if (why) return setTaken(null)
        const next = digit ? key.replace(/[1-9]$/, "#") : key
        if (!digit || next.endsWith("#")) {
          setTaken(next)
          if (!clashes(action.id, next).length) use(next)
        }
      }}
    >
      {taken ? (
        <>
          <p role="alert">
            <Key of={taken} /> is the key of “{others.map((each) => each.name).join("” and “")}” already.
          </p>
          <button type="button" className="button" autoFocus onClick={() => use(taken)}>
            Use it here
          </button>
          <button type="button" className="button button-ghost" onClick={() => setTaken(null)}>
            Another key
          </button>
        </>
      ) : no ? (
        <p role="alert">
          <Key of={no.key} /> stays as it is: it {no.why}. Press other keys, or Escape.
        </p>
      ) : (
        <p>{digit ? "Press the new keys with a digit. Escape leaves it." : "Press the new keys. Escape leaves it."}</p>
      )}
    </div>
  )
}

function KeyRow({ action, edit }: { action: Action; edit: boolean }) {
  const [taking, setTaking] = useState(false)
  const button = useRef<HTMLButtonElement | null>(null)
  const keys = keysOf(action)
  const clash = keys.flatMap((key) => clashes(action.id, key))
  return (
    <li className="key-row">
      <span className="key-main">
        <span className="key-name">{action.name}</span>
        <span className="settings-meta">{action.does}</span>
        {clash.length ? <span className="key-clash">The same key as “{clash[0]!.name}”. Only one of the two works.</span> : null}
        {taking ? (
          <Taker
            action={action}
            onDone={() => {
              setTaking(false)
              requestAnimationFrame(() => button.current?.focus())
            }}
          />
        ) : null}
      </span>
      <span className="key-keys">
        {keys.length ? keys.map((key) => <Key key={key} of={key} />) : <span className="settings-meta">{edit ? "No key" : ""}</span>}
        {action.desktop ? <span className="settings-meta">in the desktop app</span> : null}
      </span>
      {edit ? (
        <span className="key-edit">
          <button ref={button} type="button" className="button button-ghost" aria-label={`Change the key of ${action.name}`} onClick={() => setTaking(!taking)}>
            Change
          </button>
          {keys.length ? (
            <button type="button" className="icon-button" aria-label={`No key for ${action.name}`} title="No key" onClick={() => setKeys(action.id, [])}>
              <Icon of={IconX} size={14} />
            </button>
          ) : null}
          {isChanged(action) ? (
            <button type="button" className="icon-button" aria-label={`Put back the key of ${action.name}`} title="Put back" onClick={() => resetKeys(action.id)}>
              <Icon of={IconRotate2} size={14} />
            </button>
          ) : null}
        </span>
      ) : null}
    </li>
  )
}

/** Every action with its keys, from the one list of actions. */
export function KeyList({ edit = false }: { edit?: boolean }) {
  const { own, set } = useKeys()
  const [query, setQuery] = useState("")
  const shown = useMemo(() => {
    const text = query.trim().toLowerCase()
    const has = (action: Action) => `${action.name} ${action.does} ${keysOf(action).map((key) => `${printed(key)} ${spoken(key)}`).join(" ")}`.toLowerCase().includes(text)
    return ACTIONS.filter((action) => (edit || keysOf(action).length > 0) && has(action))
    // The keys are read through functions, so the two values that change them are named here.
  }, [query, edit, own, set])
  return (
    <>
      <input className="field" type="search" data-first={edit ? undefined : ""} aria-label="Find a key or an action" placeholder="Find a key or an action" value={query} onChange={(event) => setQuery(event.target.value)} />
      {GROUPS.map((group) => {
        const actions = shown.filter((action) => action.group === group)
        if (!actions.length) return null
        return (
          <section key={group} aria-label={group}>
            <h4 className="settings-label key-group">{group}</h4>
            <ul>
              {actions.map((action) => (
                <KeyRow key={action.id} action={action} edit={edit} />
              ))}
            </ul>
          </section>
        )
      })}
      {shown.length ? null : <p className="empty-line">Nothing here is called that.</p>}
    </>
  )
}

/** The settings of the keys: which set, every key, and all of them back. */
export function KeySettings() {
  const { own, set } = useKeys()
  const changed = Object.keys(own).length
  return (
    <>
      <div className="setting">
        <span className="setting-words">
          <span id="keyset">Set of keys</span>
          <span className="settings-meta">On a Mac most keys go with Command, elsewhere with Control.</span>
        </span>
        <div className="segmented" role="radiogroup" aria-labelledby="keyset">
          {SETS.map((each) => (
            <button key={each.id} type="button" role="radio" aria-checked={set === each.id} className="segment" onClick={() => setKeySet(each.id)}>
              {each.label}
            </button>
          ))}
        </div>
      </div>
      {changed ? (
        <div className="setting">
          <span className="settings-meta">{changed === 1 ? "You changed the keys of one action." : `You changed the keys of ${changed} actions.`}</span>
          <button type="button" className="button" onClick={() => resetKeys()}>
            Put all back
          </button>
        </div>
      ) : null}
      <KeyList key={onApple() ? "mac" : "other"} edit />
    </>
  )
}

/** All keys on one page, under the question mark. */
export function KeysSheet() {
  const open = useUi((state) => state.keys)
  return (
    <Sheet open={open} onClose={() => showKeys(false)} side="center" label="All keys" className="keys-sheet">
      <header className="settings-header">
        <h2 className="settings-title">All keys</h2>
        <button type="button" className="button button-ghost" onClick={() => (showKeys(false), goPage(current(), "setting:keyboard"))}>
          Change keys
        </button>
        <button type="button" className="icon-button" aria-label="Close the keys" onClick={() => showKeys(false)}>
          <Icon of={IconX} />
        </button>
      </header>
      <div className="settings-body">
        <KeyList />
      </div>
    </Sheet>
  )
}

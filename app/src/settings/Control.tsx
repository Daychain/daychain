// The value of a setting as the thing that changes it. Which one follows from what the map says that it holds.

import { IconChevronDown, IconMinus, IconPlus } from "@tabler/icons-react"
import { useEffect, useState } from "react"
import { useCan, useRead } from "../calls"
import { Button, IconButton } from "../ui/Button"
import { Segments, Switch } from "../ui/Choices"
import { Icon } from "../ui/Icon"
import { MenuButton } from "../ui/Menu"
import { modelOf, isCounted, isSame, shows, stepped, typedNumber } from "./shows"
import type { Setting } from "./map"

type Props = {
  entry: Setting
  value: unknown
  onTurn: (value: unknown) => void
  /** Why it cannot be changed at this moment. */
  off?: string
  busy: boolean
  /** Opens a place to write below the row, for what does not fit here. */
  onWrite: () => void
  writing: boolean
}

export function Control(props: Props) {
  const { entry, value, onTurn, off, busy, onWrite, writing } = props
  const { holds, title } = entry
  if (holds.is === "switch") return <Switch label={title} on={value === true} off={!!off || busy} onTurn={onTurn} />
  if (holds.is === "choice") {
    const all = Object.entries(holds.options)
    const now = typeof value === "string" ? value : ""
    if (off) return <span className="set-read">{shows(holds, value)}</span>
    if (all.length <= 3 && all.every(([, name]) => name.length < 24)) return <Segments label={title} of={all.map(([id, name]) => ({ id, name }))} value={now} onChoose={(id) => busy || id === now || onTurn(id)} />
    return <Pick label={title} now={shows(holds, value)!} of={all.map(([id, name]) => ({ id, name }))} value={now} onPick={onTurn} />
  }
  if (isCounted(holds) && (typeof value === "number" || value === null)) return <Number_ {...props} />
  if (holds.is === "model") return <Model {...props} />
  return (
    <Button onPress={onWrite} off={off} busy={busy} pressed={writing} tip={`Change ${title}`}>
      <span className="set-short">{shows(holds, value) ?? "Read and change it"}</span>
    </Button>
  )
}

function Pick({ label, now, of, value, onPick, note }: { label: string; now: string; of: readonly { id: string; name: string; off?: string }[]; value: string; onPick: (id: string) => void; note?: string }) {
  return (
    <MenuButton
      label={`${label}: ${now}`}
      title={label}
      className="button set-pick"
      placement="bottom-end"
      note={note}
      items={of.map(({ id, name, off }) => ({ id, label: name, checked: id === value, disabled: !!off, says: off, onSelect: () => id !== value && onPick(id) }))}
    >
      <span className="set-short">{now}</span>
      <Icon of={IconChevronDown} size={12} />
    </MenuButton>
  )
}

/**
 * A number, by steps or typed. It is not sent with every press: three steps up are one change, and with a limit each of them
 * could ask for a yes. So what was chosen stands there with a button of its own until it is saved.
 */
function Number_({ entry, value, onTurn, off, busy }: Props) {
  const holds = entry.holds
  const [text, setText] = useState<string | null>(null)
  // Saved, or somebody else changed it: what stands there now is the value again.
  useEffect(() => setText(null), [value])
  if (!isCounted(holds)) return null
  const now = value as number | null
  if (off) return <span className="set-read">{shows(holds, now)}</span>
  const typed = text === null ? { value: now } : typedNumber(holds, text)
  const good = "value" in typed ? (typed.value as number | null) : null
  const step = (by: 1 | -1): number | null => ("value" in typed ? stepped(holds, good ?? holds.least, by) : null)
  const [less, more] = [step(-1), step(1)]
  const changed = text !== null && !("value" in typed && isSame(typed.value, now))
  const save = (): void => void ("value" in typed && changed && !busy && onTurn(typed.value))
  const unit = { dollars: "Dollars", minutes: "Minutes", days: "Days", megabytes: "MB", percent: "Percent", number: "" }[holds.is]
  return (
    <span className="set-number">
      {changed ? (
        <span className="set-save">
          <Button onPress={save} busy={busy} off={"wrong" in typed ? typed.wrong : undefined}>
            Save
          </Button>
          <Button kind="bare" onPress={() => setText(null)}>
            Never mind
          </Button>
        </span>
      ) : null}
      <span className="set-stepper" role="group" aria-label={entry.title} data-wrong={"wrong" in typed || undefined}>
        <IconButton icon={IconMinus} label="Lower" off={less === null ? "This is the least." : undefined} onPress={() => less !== null && setText(String(less))} />
        <span className="set-typed">
          {holds.is === "dollars" ? <span aria-hidden="true">$</span> : null}
          <input
            aria-label={unit ? `${entry.title}, in ${unit === "MB" ? unit : unit.toLowerCase()}` : entry.title}
            inputMode="decimal"
            value={text ?? (now === null ? "" : String(now))}
            placeholder={holds.none ?? ""}
            size={Math.min(12, Math.max(2, (text ?? String(now ?? holds.none ?? "")).length))}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") save()
              else if (event.key === "Escape" && text !== null) (event.stopPropagation(), setText(null))
              else if (event.key === "ArrowUp" || event.key === "ArrowDown") {
                const next = event.key === "ArrowUp" ? more : less
                event.preventDefault()
                if (next !== null) setText(String(next))
              }
            }}
          />
          {unit && unit !== "Dollars" && (text ?? now) !== null && text !== "" ? <span aria-hidden="true">{unit === "MB" ? unit : unit.toLowerCase()}</span> : null}
        </span>
        <IconButton icon={IconPlus} label="Higher" off={more === null ? "This is the most." : undefined} onPress={() => more !== null && setText(String(more))} />
      </span>
      {"wrong" in typed ? (
        <span className="set-wrong" role="alert">
          {typed.wrong}
        </span>
      ) : null}
    </span>
  )
}

const PART = { limit: 200 } as const
/** One of the models that this factory knows. Which ones can work at all stands on the page about models. */
function Model({ entry, value, onTurn, off }: Props) {
  const may = useCan("models.list")
  const models = useRead("models.list", may === "yes" && !off ? PART : null)
  const now = modelOf(value) ?? shows(entry.holds, value) ?? "Not set"
  if (off || !models.data) return <span className="set-read">{now}</span>
  const list = models.data.items
  const id = (value as { type?: string; program?: string; model?: string } | null) ?? {}
  return (
    <Pick
      label={entry.title}
      now={now}
      value={`${id.type ?? id.program ?? ""}/${id.model ?? ""}`}
      of={list.map((each) => ({ id: each.id, name: each.label, off: each.usable ? undefined : each.why || "It cannot work now." }))}
      onPick={(picked) => {
        const [program = "", ...rest] = picked.split("/")
        onTurn({ type: program, ...(rest.length ? { model: rest.join("/") } : {}) })
      }}
    />
  )
}

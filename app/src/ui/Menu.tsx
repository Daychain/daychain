import { IconCheck } from "@tabler/icons-react"
import { Fragment, useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react"
import { Icon } from "./Icon"
import { Popover, type Placement } from "./Popover"

export type MenuItem = {
  id: string
  label: string
  /** A quiet second line: what it does, when the name alone does not say it. */
  says?: string
  /** Quiet text at the right: a shortcut or a value. */
  hint?: string
  /** Shows a check and reads as a choice. Leave undefined for a plain action. */
  checked?: boolean
  disabled?: boolean
  /** One sentence that says more, when the pointer rests on it. */
  title?: string
  /** A mark before the name. */
  lead?: ReactNode
  /** Starts a new group with a hairline above. */
  divided?: boolean
  /** A small heading above it, for the group that begins here. */
  heading?: string
  onSelect: () => void
}

type Props = {
  label: string
  /** A function when making them costs something: it is asked when the menu opens. */
  items: MenuItem[] | (() => MenuItem[])
  /** A line of quiet text above the items. */
  note?: string
  placement?: Placement
  className?: string
  title?: string
  children: ReactNode
  /** Opens or closes the menu from outside, for example from a shortcut. */
  open?: boolean
  onOpenChange?: (open: boolean) => void
}

/** A button that opens a small menu. Arrow keys move, Enter picks, Escape closes. */
export function MenuButton({ label, items, note, placement, className = "icon-button", title, children, open: controlled, onOpenChange }: Props) {
  const [own, setOwn] = useState(false)
  const open = controlled ?? own
  const setOpen = (next: boolean) => {
    setOwn(next)
    onOpenChange?.(next)
  }
  const button = useRef<HTMLButtonElement | null>(null)
  const id = useId()

  return (
    <>
      <button
        ref={button}
        type="button"
        className={className}
        aria-label={label}
        title={title ?? label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        data-open={open || undefined}
        onClick={() => setOpen(!open)}
      >
        {children}
      </button>
      <Popover anchor={button} open={open} onClose={() => setOpen(false)} placement={placement}>
        <MenuList
          id={id}
          label={label}
          note={note}
          items={typeof items === "function" ? items() : items}
          onClose={() => {
            setOpen(false)
            button.current?.focus()
          }}
          onLeave={() => setOpen(false)}
        />
      </Popover>
    </>
  )
}

type ListProps = {
  id?: string
  label: string
  note?: string
  items: MenuItem[]
  /** Something was picked. The focus goes back first, so what was picked can take it. */
  onClose: () => void
  /** Tab was pressed: the focus goes on by itself. */
  onLeave: () => void
}

/** The menu itself. A letter goes to the next item that begins with it. */
export function MenuList({ id, label, note, items, onClose, onLeave }: ListProps) {
  const list = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    const first = list.current?.querySelector<HTMLElement>('[aria-checked="true"]:not(:disabled)') ?? list.current?.querySelector<HTMLElement>("button:not(:disabled)")
    first?.focus({ preventScroll: true })
  }, [])

  const move = (event: KeyboardEvent<HTMLDivElement>) => {
    const options = [...(list.current?.querySelectorAll<HTMLElement>("button:not(:disabled)") ?? [])]
    const at = options.indexOf(document.activeElement as HTMLElement)
    const go = (index: number) => {
      event.preventDefault()
      options[(index + options.length) % options.length]?.focus()
    }
    if (event.key === "ArrowDown") go(at + 1)
    else if (event.key === "ArrowUp") go(at - 1)
    else if (event.key === "Home") go(0)
    else if (event.key === "End") go(options.length - 1)
    else if (event.key === "Tab") onLeave()
    else if (event.key.length === 1 && event.key !== " " && !event.metaKey && !event.ctrlKey && !event.altKey) {
      const letter = event.key.toLowerCase()
      const next = [...options.slice(at + 1), ...options.slice(0, at + 1)].find((option) => option.textContent?.trim().toLowerCase().startsWith(letter))
      event.preventDefault()
      event.stopPropagation()
      next?.focus()
    }
  }

  return (
    <div ref={list} id={id} className="menu" role="menu" aria-label={label} onKeyDown={move}>
      {note ? <p className="menu-note">{note}</p> : null}
      {items.map((item) => (
        <Fragment key={item.id}>
          {item.heading ? <p className={`menu-heading${item.divided ? " menu-divided" : ""}`}>{item.heading}</p> : null}
          <button
            type="button"
            className={`menu-item${item.divided && !item.heading ? " menu-divided" : ""}`}
            role={item.checked === undefined ? "menuitem" : "menuitemradio"}
            aria-checked={item.checked}
            disabled={item.disabled}
            title={item.title}
            onClick={() => {
              onClose()
              item.onSelect()
            }}
          >
            {item.lead}
            {item.says ? (
              <span className="menu-two">
                <span>{item.label}</span>
                <span className="menu-says">{item.says}</span>
              </span>
            ) : (
              <span className="menu-label">{item.label}</span>
            )}
            {item.hint ? <span className="menu-hint">{item.hint}</span> : null}
            {item.checked ? <Icon of={IconCheck} size={14} /> : null}
          </button>
        </Fragment>
      ))}
    </div>
  )
}

import { IconX } from "@tabler/icons-react"
import type { ReactNode } from "react"
import { SAY } from "../words"
import { IconButton } from "./Button"
import { Sheet } from "./Sheet"
import "../styles/window.css"

type Props = {
  open: boolean
  onClose: () => void
  title: string
  /** Buttons at the bottom, which stay in view. `Buttons` or a single `Button`. */
  foot?: ReactNode
  children: ReactNode
}

function Inside({ onClose, title, foot, children }: Omit<Props, "open">) {
  return (
    <>
      <header className="window-head">
        <h2>{title}</h2>
        <span data-closes="">
          <IconButton icon={IconX} label={SAY.close} onPress={onClose} />
        </span>
      </header>
      <div className="window-inside">{children}</div>
      {foot ? <footer className="window-foot">{foot}</footer> : null}
    </>
  )
}

/** Something that is quickly done and then gone again: a new channel, a report. It lies over the page, in the middle. */
export function Window({ open, ...rest }: Props) {
  return (
    <Sheet open={open} onClose={rest.onClose} side="center" label={rest.title} className="window">
      <Inside {...rest} />
    </Sheet>
  )
}

/** More about one thing of a list, from the right, while the list stays in view. */
export function SideSheet({ open, ...rest }: Props) {
  return (
    <Sheet open={open} onClose={rest.onClose} side="right" label={rest.title} className="window">
      <Inside {...rest} />
    </Sheet>
  )
}

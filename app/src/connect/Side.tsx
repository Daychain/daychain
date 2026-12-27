// The sheet from the right, for something that can open a window of its own: a key, a choice, a question before something is
// taken away. Escape reaches both of them, and only the one on top is meant.

import type { ComponentProps } from "react"
import { SideSheet } from "../ui/Window"

const isOnTop = (title: string): boolean => [...document.querySelectorAll("[aria-modal='true']")].at(-1)?.getAttribute("aria-label") === title

export function Side({ onClose, ...rest }: ComponentProps<typeof SideSheet>) {
  return <SideSheet {...rest} onClose={() => isOnTop(rest.title) && onClose()} />
}

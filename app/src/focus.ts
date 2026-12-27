// Where the keyboard is. A browser puts the focus nowhere when the element that had it goes away: a tab that closes, a
// box that shuts, a phone that is turned. Then the next key does nothing and a screen reader starts at the top again. So
// after every change of the panes the focus is looked after here, and goes on in the pane you are in.

import { panes } from "./bench/tree"
import { current, ui, viewport } from "./ui"

type Was = { element: Element; field: string | null; caret: number }
let was: Was | null = null
let asked = false
let frame = 0
let front: string | undefined

/** On the button of a tab that was in front until now: something else was opened over it. The arrow keys take the focus along themselves. */
const onOldTab = () => {
  const space = current().bench.space()
  const now = panes(space.root).find((pane) => pane.id === space.active)?.active ?? undefined
  const other = front !== now
  front = now
  return other && !!document.activeElement?.matches('[role="tab"][aria-selected="false"]')
}
/** In a pane that is not the one you are in: something was opened beside it. */
const behind = () => {
  const pane = document.activeElement?.closest<HTMLElement>("[data-pane]")
  return !!pane && pane.dataset.pane !== current().bench.space().active
}
const nowhere = () => !document.activeElement || document.activeElement === document.body
const fieldOf = (element: Element | null) => (element && /^(INPUT|TEXTAREA)$/.test(element.tagName) ? `${element.tagName}.${element.className}` : null)
const caretOf = (element: Element) => (element as HTMLTextAreaElement).selectionEnd ?? 0

function look(): void {
  frame = 0
  const old = onOldTab()
  if (old) (document.activeElement as HTMLElement).blur()
  const lost = old || behind() || (nowhere() && (asked || (!!was && !was.element.isConnected)))
  asked = false
  if (!lost) return
  const dialog = [...document.querySelectorAll<HTMLElement>('[aria-modal="true"]')].at(-1)
  if (dialog) return (dialog.querySelector<HTMLElement>("[data-first]") ?? dialog).focus()
  focusPane(current().bench.space().active)
}

const soon = () => void (frame ||= requestAnimationFrame(look))

/** Something was done that can have taken the focus away. Once it is drawn, the focus is somewhere again. */
export function settleFocus(): void {
  asked = true
  soon()
}

/**
 * Puts the focus where a person goes on in a pane: the field they were writing in, the field to write in, the first row,
 * the tab, or the view itself. On a phone a field that nobody was in stays alone: it would bring up the keyboard.
 */
function focusPane(id: string): void {
  const pane = paneOf(id)
  if (!pane || pane.contains(document.activeElement)) return
  const same = was?.field && !was.element.isConnected ? [...pane.querySelectorAll<HTMLTextAreaElement>("input, textarea")].find((each) => !each.disabled && fieldOf(each) === was!.field) : undefined
  if (same) {
    const { caret } = was!
    same.focus({ preventScroll: true })
    same.setSelectionRange?.(caret, caret)
    return
  }
  const places = viewport() === "phone" ? [] : [".composer-text:not(:disabled), .column-body [data-row], .finder-input", '[role="tab"][aria-selected="true"]']
  for (const place of [...places, ".column-body"]) {
    pane.querySelector<HTMLElement>(place)?.focus({ preventScroll: true })
    if (pane.contains(document.activeElement)) return
  }
}

const paneOf = (id: string) => document.querySelector<HTMLElement>(`[data-pane="${CSS.escape(id)}"]`)
const covered = () => !!document.querySelector('[aria-modal="true"]')
/** So many frames at most until a pane is there. Then somebody has gone elsewhere. */
const FRAMES = 60

/**
 * Goes to a pane with the keyboard. Without a name it is the one you are in once it is drawn, because a room gets its panes
 * then. A box that closes gives the focus back to where it was opened, so after one it takes a frame more.
 */
export function enterPane(id?: string): void {
  const next = (left: number, clear: boolean) =>
    requestAnimationFrame(() => {
      const at = id ?? current().bench.space().active
      const now = !!paneOf(at) && !covered()
      if (now && clear) focusPane(at)
      else if (left) next(left - 1, now)
    })
  next(FRAMES, !covered())
}

/** The parts of the window in the order in which they are read: the column, the top bar, each pane. */
const partsOf = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>("[data-part], [data-pane]")].filter((part) => !part.closest("[inert]"))

/** Goes from part to part of the window, round and round. In the column it goes to where you are. */
export function goPart(by: 1 | -1): void {
  const all = partsOf()
  const at = all.findIndex((part) => part.contains(document.activeElement))
  const next = all[at === -1 ? (by === 1 ? 0 : all.length - 1) : (at + by + all.length) % all.length]
  if (!next) return
  const { pane } = next.dataset
  if (pane) {
    current().bench.focus(pane)
    return enterPane(pane)
  }
  const place = next.querySelector<HTMLElement>("[aria-current]") ?? next.querySelector<HTMLElement>("button:not(:disabled), a[href], input")
  place?.focus()
}

/** Looks after the focus for as long as the app runs. Returns the function that ends it. */
export function watchFocus(): () => void {
  const into = (event: FocusEvent) => {
    const element = event.target as Element
    was = { element, field: fieldOf(element), caret: 0 }
  }
  const typed = (event: Event) => {
    if (was && event.target === was.element && was.field) was.caret = caretOf(was.element)
  }
  document.addEventListener("focusin", into)
  document.addEventListener("keyup", typed)
  document.addEventListener("input", typed)
  document.addEventListener("pointerup", typed)
  window.addEventListener("resize", soon)
  const stop = ui.subscribe(soon)
  return () => {
    document.removeEventListener("focusin", into)
    document.removeEventListener("keyup", typed)
    document.removeEventListener("input", typed)
    document.removeEventListener("pointerup", typed)
    window.removeEventListener("resize", soon)
    stop()
  }
}

/** The panes of a factory changed: what had the focus may be gone. */
export const panesChanged = soon

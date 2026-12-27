import { contextOf, perform, type Action } from "../actions"
import { actionFor, onApple } from "../keys"
import { ui } from "../ui"

/** True while typing somewhere, so single-letter shortcuts stay out of the way. */
export function isTyping(target: EventTarget | null): boolean {
  const element = target as HTMLElement | null
  return !!element && (element.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(element.tagName))
}

/** True while a dialog lies over the whole app: the name of an arrangement, the list of keys or the box for everything. Keys meant for what is behind it wait. */
export function dialogOpen(): boolean {
  const { arranging, palette, keys, question } = ui.get()
  return arranging || palette !== null || keys || question !== null
}

/**
 * True when an open dialog lies over this element. A view inside a sheet is not covered by its own sheet,
 * so on a phone the Work sheet's own keys keep working.
 */
export function coveredByDialog(element: Element | null): boolean {
  return [...document.querySelectorAll('[aria-modal="true"]')].some((dialog) => !dialog.contains(element))
}

/** The shortcut modifier alone: Command on an Apple device, Control elsewhere. */
export function hasMod(event: Pick<KeyboardEvent, "metaKey" | "ctrlKey">, apple = onApple()): boolean {
  return apple ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey
}

/** A field needs its own keys: letters, and what Option writes on an Apple keyboard. Command and Control with something are free. */
const fieldNeeds = (event: KeyboardEvent) => isTyping(event.target) && !event.metaKey && !event.ctrlKey && !/^F\d+$/.test(event.key)

/**
 * The app's keys, from the list of actions. Some of them belong to the browser in a browser tab (close tab, new
 * window); there the browser wins, and in the desktop shell they arrive here.
 */
export function onShortcut(event: KeyboardEvent): void {
  if (event.defaultPrevented) return
  // Whatever lies over the app closes itself.
  if (event.key === "Escape") return
  // The right Alt key of many keyboards writes signs and arrives as Control with Alt.
  if ((!onApple() && event.getModifierState?.("AltGraph")) || event.isComposing || fieldNeeds(event)) return
  const found = actionFor(event)
  if (!found || !here(found.action)) return
  // A key that is held goes on moving and sizing. It does not open, split or close again and again.
  if (event.repeat && !found.action.repeats) return event.preventDefault()
  if (perform(found.action, contextOf(undefined, { digit: found.digit }))) event.preventDefault()
}

/** Everything but the box itself acts on what a dialog covers. A key for the desktop app is the browser's elsewhere. */
function here(action: Action): boolean {
  if (action.desktop && !ui.get().shell) return false
  return action.over || !dialogOpen()
}

/** Listens for keys. Asking twice listens once. */
export const listen = () => window.addEventListener("keydown", onShortcut)

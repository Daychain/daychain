import { ACTIONS } from "../actions"
import { keysOf, printed, spoken, useKeys } from "../keys"

/**
 * The key for something, as it stands on this keyboard. `action` names an entry of the list of actions, so a key that a
 * person changed is right everywhere at once. `keys` is for one that cannot be changed, for example Enter in a field.
 */
export function KeyHint({ action, keys }: { action?: string; keys?: string }) {
  useKeys()
  const entry = action ? ACTIONS.find((each) => each.id === action) : undefined
  const key = keys ?? (entry ? keysOf(entry)[0] : undefined)
  if (!key) return null
  return (
    <kbd className="kbd">
      <span aria-hidden="true">{printed(key)}</span>
      <span className="sr-only">{spoken(key)}</span>
    </kbd>
  )
}

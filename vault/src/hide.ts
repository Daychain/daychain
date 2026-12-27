// Takes every value that the vault knows out of a text, on top of what the engine
// already does for the secrets of a sealed computer.

import { hideInText } from "../../engine/src/computer/secrets.ts"

/** Shorter ones would take ordinary words out of a text. */
export const LEAST = 8

/** A key of several lines is often shown one line at a time. */
const pieces = (value: string): string[] => (/[\r\n]/.test(value) ? [value, value.trim(), ...value.split(/\r?\n/).filter(line => line.length >= 16 && !line.startsWith("-----"))] : [value])

export function createHider(): { know(values: Iterable<string>): void; hide(text: string): string; forget(): void } {
  const known = new Set<string>()
  let work: ((text: string) => string) | null = null
  return {
    /** Stays for as long as the program runs: a value that was replaced a minute ago may still be on its way into a log. */
    know(values) {
      for (const value of values) if (value.length >= LEAST && !known.has(value)) { known.add(value); work = null }
    },
    hide(text) {
      if (!known.size) return text
      return (work ??= hideInText([...known].flatMap(pieces).filter(piece => piece.length >= LEAST)))(text)
    },
    forget() { known.clear(); work = null },
  }
}

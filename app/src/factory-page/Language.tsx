// The language that the team works in. It is kept as a short code, and a person chooses it by its name.

import { IconChevronDown } from "@tabler/icons-react"
import { Icon } from "../ui/Icon"
import { MenuButton } from "../ui/Menu"
import { OneSetting } from "./OneSetting"

/** The languages that most people look for. Any other that the factory has already stands with them. */
const COMMON = ["en", "zh", "es", "de", "fr", "nl", "pt", "it", "pl", "sv", "da", "nb", "fi", "tr", "uk", "ru", "ar", "hi", "ja", "ko"]
const NAMES = new Intl.DisplayNames(["en"], { type: "language", fallback: "none" })

/** "de" is German. What somebody wrote by hand and is no code stays as it is. */
export function languageOf(code: string): string {
  try {
    return NAMES.of(code) ?? code
  } catch {
    return code
  }
}
/** As those who speak it write it. */
function itself(code: string): string | undefined {
  const own = new Intl.DisplayNames([code], { type: "language", fallback: "none" }).of(code)
  return own && own.toLowerCase() !== languageOf(code).toLowerCase() ? own : undefined
}
const NOBODY_SAID = "The language of your first wish"

export function Language() {
  return (
    <OneSetting id="language" says="What they write to each other in, and in the project. You are always answered in your own language.">
      {(value, turn, off) => {
        const now = typeof value === "string" && value ? value : null
        const said = now ? languageOf(now) : NOBODY_SAID
        if (off) return <span className="set-read">{said}</span>
        const all = now && !COMMON.includes(now) ? [now, ...COMMON] : COMMON
        return (
          <MenuButton
            label={`Language of the team: ${said}`}
            title="Language of the team"
            className="button set-pick"
            placement="bottom-end"
            items={[
              ...(turn.back ? [{ id: "first", label: NOBODY_SAID, onSelect: turn.back }] : []),
              ...all.map((code) => ({ id: code, label: languageOf(code), says: COMMON.includes(code) ? itself(code) : undefined, checked: code === now, onSelect: () => code !== now && void turn.turn(code) })),
            ]}
          >
            <span className="set-short">{said}</span>
            <Icon of={IconChevronDown} size={12} />
          </MenuButton>
        )
      }}
    </OneSetting>
  )
}

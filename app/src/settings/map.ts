// The map of all settings as the app needs it. Its entries, their words and what they hold come from extend/settings.ts: the
// app has no list of its own.

import { guardsOf, namesIn, settingOf, settings, works, type Setting } from "../../../extend/settings"
import { crewOf } from "../start/crew"
import { pageOfSetting, type PlaceId } from "./places"

export { guardsOf, settingOf, settings, works, type Setting }

/**
 * What a page of its own shows in another form, so that nothing stands there twice: the colours stand with everything else
 * about the look, and what somebody is told about stands with the alerts.
 */
const SHOWN_ELSEWHERE = new Set(["look.theme", "look.levels", "alerts.about"])

export const entriesOf = (page: PlaceId): Setting[] => settings.filter((entry) => pageOfSetting(entry) === page && !SHOWN_ELSEWHERE.has(entry.key))

/** "workers/<worker>/model" stands for as many settings as there are workers. */
export const isMany = (entry: Pick<Setting, "key">): boolean => entry.key.includes("<")

/** Which one of them a key is about, in words: "Coder", "Test". The project is not said, because a page is about one. */
export function whichOf(key: string): string {
  const names = namesIn(key) ?? {}
  const said = Object.entries(names).flatMap(([what, name]) => (what === "project" ? [] : [nameOf(what, name)]))
  return said.join(", ")
}

const plain = (name: string): string => {
  const last = (name.split("/").at(-1) ?? name).replace(/[-_]/g, " ")
  return last.charAt(0).toUpperCase() + last.slice(1)
}
/** A worker is called as everywhere else in the app. */
const nameOf = (what: string, name: string): string => (what === "worker" ? (crewOf([{ name, about: "" }])[0]?.name ?? plain(name)) : plain(name))

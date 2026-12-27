// How colleagues talk and sound. None of it reaches a session that judges, so none of it needs an owner's yes. What would need one is refused here: a
// model from somewhere that nobody works with yet would send the project to a new place.

import { OTHERS, TALK_RULES, type TalkRules, type Voice } from "../../engine/src/talk/types"
import type { Origin, Problem, SourcedPick, Switch, TalkExtras } from "./contract"
import type { Ledger } from "./ledger"
import { pickOf, type Sources } from "./models"
import type { Worker } from "./workers"

/** Of the longer text of a voice. */
const MORE_CHARS = 1_500
const isOn = (value: Switch | undefined, otherwise: boolean): boolean => (value === undefined ? otherwise : value === true || value === "on")

export function talkOf(ledger: Ledger, sources: Sources, inUse: readonly SourcedPick[], say: (level: Problem["level"], origin: Origin, what: string, fix: string) => void): TalkRules {
  const said = Object.fromEntries(ledger.under("talk.").map(key => [key, ledger.value(`talk.${key}`)])) as TalkExtras
  const rules: TalkRules = { between: isOn(said.between, TALK_RULES.between), names: said.names ?? TALK_RULES.names, voices: isOn(said.voices, TALK_RULES.voices), model: null, usdPerDay: said.usdPerDay ?? TALK_RULES.usdPerDay, usdForQuin: said.usdForQuin ?? TALK_RULES.usdForQuin }
  if (!said.model) return rules
  const pick = pickOf({ short: said.model }, sources), at = ledger.last("talk.model")!.origin
  if ("what" in pick) say("refused", at, `talk.model: ${pick.what}`, pick.fix)
  else if (!inUse.some(other => other.harness === pick.harness && other.provider === pick.provider)) say("refused", at, `talk.model: nobody in this factory works with ${pick.provider ?? pick.harness} yet`, "Take a model from where another worker has its own. A new place for models needs your yes first, and it gets one with a worker.")
  else rules.model = pick
  return rules
}

/** Every voice of a worker, a later file over an earlier one, with the longer texts read. `found`: a file of the tree or of a shared source that belongs to a voice. */
export function voicesOf({ key, chain, says }: Worker, found: (path: string, tree: boolean) => void): Record<string, Voice> {
  const all: Record<string, Voice> = {}, names = says.names.at(-1)?.value ?? []
  for (const { value, by: { shelf, file } } of says.voices) for (const [name, { is, sounds, more }] of Object.entries(value)) {
    const line = (...path: string[]): number | null => chain.find(part => part.shelf === shelf && part.doc.file === file)?.doc.line("x-daychain", "voices", name, ...path) ?? null
    // A shared worker keeps its voices when a factory gives it other names. Only what somebody wrote here for nobody is worth a word.
    if (shelf.tree && name !== OTHERS && !names.includes(name)) shelf.problem("warning", file, line(), `the voice of ${JSON.stringify(name)}`, `Nobody in "${key}" has this name. They are: ${names.join(", ") || "without names"}. "${OTHERS}" is for everybody without a voice.`)
    all[name] = { is: is.trim(), sounds: sounds ?? [], more: more === undefined ? null : longer(more, file, line("more")) }
    function longer(path: string, from: string, line: number | null): string | null {
      const at = `${from.slice(0, from.lastIndexOf("/") + 1)}${path.replace(/^(?:\.\/)+/, "")}`, no = (what: string, fix: string): null => { shelf.problem("error", file, line, what, fix); return null }
      if (path.startsWith("/") || path.split("/").includes("..") || !shelf.files.has(at)) return no(`there is no file ${JSON.stringify(path)} for the voice of ${JSON.stringify(name)}`, "Put it in the folder of this worker, and write the way to it from there.")
      found(at, shelf.tree)
      const text = shelf.text(at)?.trim()
      return text === undefined ? null : text.length > MORE_CHARS ? no(`${path} has ${text.length} characters, and ${MORE_CHARS} is the most for a voice`, "Keep what changes how this one speaks. A whole life story did not make answers better.") : text
    }
  }
  return all
}

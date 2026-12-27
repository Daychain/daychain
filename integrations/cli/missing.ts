// What a command needs and did not get, asked for one after the other when somebody sits at the terminal. Whoever types only the name of a command
// is not sent away to read its help. A program hears what is missing, as before.

import type { Client, WayContext } from "../../api/contract"
import { commandName, operation, target, type Json, type JsonSchema, type Name } from "../../api/operations"
import { bold, dim } from "../../cli/src/terminal"
import { Trouble } from "../src/trouble"
import { atTerminal } from "./confirm"
import { kindOf } from "./input"

type Choice = { value: Json; name: string; says?: string }
type Asks = { [field: string]: { title?: string; usual?: Json; /** Takes something that is on no list, or says no to it. */ also?: (text: string, choices: readonly Choice[]) => Json | undefined; choices?: (client: Client, input: Record<string, unknown>) => Promise<{ choices: Choice[]; more?: string[] }> } }

/** The models that are there and signed in, and how to get the others. */
async function models(client: Client, input: Record<string, unknown>): Promise<{ choices: Choice[]; more: string[] }> {
  const { models, missing = [] } = await client.call("projects.found", { project: String(input["project"]) }), more = missing.map(({ says, fix }) => `${says}${fix ? ` To use it: ${fix}` : ""}`)
  if (!models.length) throw new Trouble("No model can work here yet.", more.join(" ") || "Sign in to one with: daychain accounts:sign-in codex", 1)
  return { choices: models.map(({ id, label }) => ({ value: id, name: id, says: label })), more }
}
/** A program has more models than its usual one: codex/gpt-5.5 where the list has codex. The factory looks whether there is such a model. */
const oneOf = (text: string, choices: readonly Choice[]): Json | undefined => (choices.some(({ value }) => typeof value === "string" && text.startsWith(`${value.split("/")[0]}/`) && text.length > value.split("/")[0]!.length + 1) ? text : undefined)
/** Questions that need more than their schema says. */
const ASKS: { [N in Name]?: Asks } = {
  "messages.post": { to: { title: "To whom" }, text: { title: "Your message" } },
  "projects.setup": {
    preset: { title: "How much shall it do without asking you?", usual: "balanced", choices: async () => ({ choices: [
      { value: "careful", name: "careful", says: "You agree to what will be true, and you look at finished work before it goes in." },
      { value: "balanced", name: "balanced", says: "You agree to what will be true. Checked work then goes in by itself." },
      { value: "hands-off", name: "hands-off", says: "It begins without asking, also with reports from strangers." },
    ] }) },
    dayUsd: { usual: 10 },
    maker: { title: "Which model does the work?", also: oneOf, choices: models },
    judge: { title: "Which model judges it? Another one than that finds more.", also: oneOf, choices: async (client, input) => { const { choices, more } = await models(client, input), others = choices.filter(({ value }) => value !== input["maker"]); return { choices: [...others, { value: null, name: "the same", says: "The model that did the work judges it in a fresh start. That is a weaker check." }], more: others.length ? [] : more } } },
  },
}
const wordsOf = (schema: JsonSchema): string => (target(schema).description ?? schema.description ?? "").replace(/\.$/, "")

export async function askMissing(c: WayContext, client: Client, name: Name, input: Record<string, unknown>, filled: readonly string[]): Promise<void> {
  const it = operation(name), fields = it.in.properties ?? {}, own = ASKS[name] ?? {}
  // Something with fields of its own is not typed at a prompt.
  const missing = (it.in.required ?? []).filter(field => input[field] === undefined && !filled.includes(field) && ["text", "whole", "number", "yes"].includes(kindOf(fields[field]!)))
  if (!missing.length || !c.terminal.interactive || c.flags.json || c.options["input"] !== undefined) return
  await atTerminal("This", `daychain help ${commandName(name)} shows what it needs.`, async typed => {
    for (const field of missing) {
      const schema = fields[field]!, { title, usual, also, choices: from } = own[field] ?? {}, given = target(schema).enum?.filter(value => value !== null), kind = kindOf(schema)
      const { choices, more = [] }: { choices: Choice[]; more?: string[] } = from ? await from(client, input) : { choices: given?.map(value => ({ value: value as Json, name: String(value) })) ?? [] }
      const first = usual ?? choices[0]?.value, shown = first === undefined ? "" : ` [${choices.find(({ value }) => value === first)?.name ?? String(first)}]`
      if (choices.length) {
        const wide = Math.min(30, Math.max(...choices.map(choice => choice.name.length)))
        c.terminal.say(bold(title ?? wordsOf(schema)))
        for (const [i, choice] of choices.entries()) c.terminal.say(`${i + 1}  ${choice.name.padEnd(wide)}${choice.says ? `  ${dim(choice.says)}` : ""}`, 4)
        for (const line of more) c.terminal.say(dim(line), 4)
      }
      for (let tries = 0; ; tries++) {
        const said = (await typed.line(choices.length ? `  Its number or its name${shown}: ` : `  ${title ?? wordsOf(schema)}${shown}: `))
        if (said === null) throw new Trouble("Stopped. Nothing was sent.", `daychain help ${commandName(name)} shows what it needs.`, 1)
        const text = said.trim(), chosen = choices.find((choice, i) => choice.name.toLowerCase() === text.toLowerCase() || String(i + 1) === text)
        const value: Json | undefined = !text ? first : choices.length ? (chosen ? chosen.value : also?.(text, choices)) : kind === "text" ? text : kind === "yes" ? /^y(es)?$/i.test(text) : /^-?[\d.]+$/.test(text) && Number.isFinite(Number(text)) ? Number(text) : undefined
        if (value !== undefined) { input[field] = value; break }
        if (tries >= 4) throw new Trouble("That was not one of them. Nothing was sent.", `daychain help ${commandName(name)} shows what it needs.`, 2)
        c.terminal.say(!text ? "This is needed." : choices.length ? "That is none of them." : "That is no number.")
      }
    }
  })
}

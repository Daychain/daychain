// Which models a factory can work with, one line for each maker of models, and who does what among them. One is enough:
// with two, the second one reads what the first one made.

import type { Item } from "../calls"
import type { Begun } from "./begun"

type Provider = Item<"providers.list">
type Account = Item<"accounts.list">
type Model = Item<"models.list">

export type Line = {
  /** The provider, by its name in the factory. */
  id: string
  name: string
  /** `missing`: a program that is not on the computer of the factory. `silent`: it does not answer, or the key was refused. */
  is: "ready" | "signed-out" | "limit" | "missing" | "silent" | "unknown"
  /** The factory's own words about it. */
  says: string
  /** It runs on the computer of the factory, so nothing goes out. */
  local: boolean
  /** Somebody signs in to it with their own account, and no key is needed. */
  program: boolean
  models: Model[]
}

const NAMES: Record<string, string> = { "claude-code": "Claude Code", codex: "Codex", ollama: "Ollama", lmstudio: "LM Studio" }
const nameOf = (id: string): string => (Object.hasOwn(NAMES, id) ? NAMES[id]! : id.charAt(0).toUpperCase() + id.slice(1))

/** The name of a model without its maker, which stands beside it: "opus" of "Claude Code, opus". */
export const shortOf = (model: Pick<Model, "label">, line: Pick<Line, "name">): string => (model.label.startsWith(`${line.name}, `) ? model.label.slice(line.name.length + 2) : model.label)

function howIs(provider: Provider | undefined, account: Account | undefined, models: readonly Model[]): Line["is"] {
  // The program itself knows best whether somebody is signed in.
  if (account && account.state !== "ok") return account.state === "unknown" ? "missing" : account.state
  if (models.some(({ usable }) => usable)) return "ready"
  if (provider?.state === "signed-out") return "signed-out"
  if (provider?.state === "refused" || provider?.state === "silent") return "silent"
  return "unknown"
}

const ORDER: Line["is"][] = ["ready", "limit", "signed-out", "silent", "unknown", "missing"]

export function linesOf(providers: readonly Provider[], accounts: readonly Account[], models: readonly Model[]): Line[] {
  const ids = [...new Set([...accounts.map(({ program }) => program), ...providers.map(({ name }) => name), ...models.map(({ provider }) => provider)])]
  const lines = ids.map((id): Line => {
    const provider = providers.find(({ name }) => name === id)
    const account = accounts.find(({ program }) => program === id)
    const mine = models.filter((model) => model.provider === id)
    return { id, name: nameOf(id), is: howIs(provider, account, mine), says: account?.says ?? provider?.says ?? mine[0]?.why ?? "", local: provider?.local ?? mine.some(({ local }) => local), program: !!account, models: mine.filter(({ usable }) => usable) }
  })
  return lines.sort((a, b) => ORDER.indexOf(a.is) - ORDER.indexOf(b.is))
}

export type Chosen = { maker: Model; judge: Model | null }

/** Who makes and who reads. What somebody chose counts as long as it can work. Null when no model can. */
export function chosenOf(lines: readonly Line[], begun: Pick<Begun, "maker" | "judge">): Chosen | null {
  const all = lines.flatMap(({ is, models }) => (is === "ready" ? models : []))
  const maker = all.find(({ id }) => id === begun.maker) ?? all[0]
  if (!maker) return null
  if (begun.judge === "same") return { maker, judge: null }
  const judge = all.find(({ id }) => id === begun.judge && id !== maker.id) ?? all.find(({ provider }) => provider !== maker.provider)
  return { maker, judge: judge ?? null }
}

/** What somebody can set as the most in a day. */
export const DAYS = [5, 10, 15, 20, 30, 40, 50, 75, 100, 150, 200, 300, 500] as const
/** The next amount up or down. Null at the end. */
export const nextDay = (now: number, by: 1 | -1): number | null => (by > 0 ? DAYS.find((usd) => usd > now) : DAYS.findLast((usd) => usd < now)) ?? null

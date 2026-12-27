// Which harness and model test, for the commands that people type. The options
// say who does it. How a program is reached differs per machine and comes from
// the environment, and a key belongs nowhere else.

import { homedir } from "node:os"
import { join } from "node:path"
import type { HarnessProvider } from "../contract.ts"
import { minimalEnv } from "../harness/child.ts"
import { claudeProvider } from "../harness/claude.ts"
import { codexProvider } from "../harness/codex.ts"
import { piProvider } from "../harness/pi.ts"
import type { Price, ProgramOptions } from "../harness/program.ts"
import { systemClock } from "../tools/clock.ts"
import type { Tester } from "./tester.ts"

export const testerOptions = { harness: { type: "string" }, model: { type: "string" }, effort: { type: "string", default: "" } } as const

export const testerHelp = `  --harness     the program that runs the model: claude, codex or pi
  --model       the model that tries the product, by the name this program knows it by
  --effort      how hard it thinks, when the model has such a setting

Set in the environment when it is needed:
  DAYCHAIN_MODEL_URL    an address that serves models. Without it a program uses its own sign-in. pi has none, so it needs this
  DAYCHAIN_MODEL_KEY    the key for that address
  DAYCHAIN_MODEL_PRICE  dollars per million tokens, as fresh,cached,output. Without it the cost may stay unknown, and then only time and steps are limited
  DAYCHAIN_CODEX_HOME   a Codex folder with a sign-in of its own and no personal instructions
  DAYCHAIN_CLAUDE, DAYCHAIN_CODEX, DAYCHAIN_PI  where the program is, when it is not on the PATH`

type Setting = (name: string) => string | undefined
type Make = (options: Omit<ProgramOptions, "command">, setting: Setting) => HarnessProvider

const harnesses: Record<string, Make> = {
  claude: (options, setting) => claudeProvider({ ...options, command: [setting("CLAUDE") ?? "claude"] }),
  codex(options, setting) {
    const home = setting("CODEX_HOME")
    if (home === undefined) throw new Error("Codex needs DAYCHAIN_CODEX_HOME: a folder of its own that is signed in and holds no personal instructions.")
    return codexProvider({ ...options, command: [setting("CODEX") ?? "codex"], home })
  },
  pi({ gateway, ...options }, setting) {
    if (gateway === undefined) throw new Error("pi needs DAYCHAIN_MODEL_URL: the address that serves the model.")
    return piProvider({ ...options, command: [setting("PI") ?? "pi"], gateway })
  },
}

/** Always the same, so that a later run ends and removes what one that was killed left behind. */
const scratch = join(homedir(), ".local/state/daychain/validate")

export function chooseTester(options: { harness?: string | undefined; model?: string | undefined; effort: string }, env: Record<string, string | undefined>): Tester {
  const { harness, model, effort } = options
  const names = Object.keys(harnesses).join(", ")
  if (!harness || !model) throw new Error(`Say who tries the product: give --harness with one of ${names}, and --model with the name of a model it can use.`)
  const make = Object.hasOwn(harnesses, harness) ? harnesses[harness] : undefined
  if (make === undefined) throw new Error(`There is no harness called ${JSON.stringify(harness)}. There are: ${names}.`)
  const setting: Setting = (name) => env[`DAYCHAIN_${name}`] || undefined
  const url = setting("MODEL_URL")
  const price = priceOf(setting("MODEL_PRICE"))
  const shared = {
    env: minimalEnv(env),
    scratch,
    clock: systemClock(),
    // Pictures are always sent. Whether the model gets anything from them is tried before the first check.
    ...(url === undefined ? {} : { gateway: { url, key: setting("MODEL_KEY") ?? null, facts: { contextTokens: null, outputTokens: null, pictures: true, price } } }),
    ...(price === null ? {} : { price: () => price }),
  }
  return { pick: { harness, model, effort }, provider: make(shared, setting) }
}

function priceOf(text: string | undefined): Price | null {
  if (text === undefined) return null
  const [fresh, cached, output, ...more] = text.split(",").map((part) => (part.trim() === "" ? NaN : Number(part)))
  if (![fresh, cached, output].every((value) => value !== undefined && value >= 0) || more.length > 0) throw new Error("DAYCHAIN_MODEL_PRICE needs three numbers, for example 1,0.1,5.")
  return { fresh: fresh!, cached: cached!, output: output! }
}

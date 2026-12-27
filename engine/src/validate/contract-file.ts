// The agreed behaviours as a file, for running a validation by hand.

import { readFile } from "node:fs/promises"
import type { Assertion } from "../computer/contract.ts"
import { contractFaults } from "../core/rules.ts"
import { fault, s } from "../tools/schema.ts"
import type { Commands } from "./surfaces/cli.ts"

const word = s.text(undefined, 1000)

/** Reads a YAML or JSON file with "assertions" and, for command-line products, "commands". */
export async function loadContractFile(path: string): Promise<{ assertions: Assertion[]; commands: Commands }> {
  let value: { assertions: Assertion[]; commands?: Commands }
  try {
    value = Bun.YAML.parse(await readFile(path, "utf8")) as typeof value
  } catch (error) {
    throw new Error(`The contract ${path} cannot be read. ${(error as Error).message}`)
  }
  const commands = value?.commands ?? {}
  const faults = [
    ...contractFaults(value?.assertions),
    ...Object.entries(commands).flatMap(([name, command]) => {
      if (!/^[a-z][a-z0-9-]{0,31}$/.test(name)) return [`The command name ${JSON.stringify(name)} must be small letters, digits and dashes.`]
      const wrong = fault(s.list(word, 100, undefined, 1), command, `commands.${name}`)
      return wrong === null ? [] : [wrong]
    }),
  ]
  if (faults.length > 0) throw new Error(`The contract ${path} cannot be used:\n${faults.map((line) => `- ${line}`).join("\n")}`)
  return { assertions: value.assertions, commands }
}

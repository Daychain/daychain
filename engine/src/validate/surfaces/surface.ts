// What every way of using a product has in common.

import type { Computer, EvidenceKind, Service } from "../../computer/contract.ts"
import { s } from "../../tools/schema.ts"

/**
 * `image` is a PNG for the model to look at. `stuck` means that the product
 * stopped responding, which nobody can take a picture of. `does` is the same
 * for two calls that did the very same. `refused` means that the product
 * itself said by a code that it did not do it.
 */
export type Answer = { ok: boolean; text: string; image?: Uint8Array; stuck?: true; does?: string; refused?: boolean }

export type Tool = {
  name: string
  description: string
  schema: Record<string, unknown>
  /** True when it may change the product or what is shown, so that earlier pictures no longer count as proof. */
  acts: boolean
  /** True when it only gets the tester's own things ready, which is not using the product. */
  prepares?: true
  /** True when it only opens a page, and does nothing yet with what is on it. */
  opens?: true
  run(args: Record<string, unknown>): Promise<Answer>
}

/** Stores one piece of evidence. `sound` is false when it shows that the product could not be reached. `aside` is for what only goes with the proof and cannot stand in for it. `lacks` holds words that the page has and a picture of it does not show. */
export type Keep = (kind: EvidenceKind, extension: string, note: string, content: Uint8Array | string | { path: string }, sound?: boolean, aside?: boolean, lacks?: string[]) => Promise<void>

/** Marks text from the product as data, with secrets taken out. Everything the product wrote goes through this. */
export type Quote = (name: string, text: string, most: number) => string

export type Surface = {
  tools: Tool[]
  /** Why what was seen cannot support a pass, or null. */
  broken(): string | null
  /** Errors of the product that the tester may have overlooked. */
  troubles(): string[]
  /** The product was started again: nothing from before may be shown any more. */
  restarted(): Promise<void>
  /** Why what was seen does not carry a pass yet and what to do about it, or null. */
  unsettled(): Promise<string | null>
  /** So much time went by for the product: whatever the tester has open lives through it too. Left out: nothing of it has a clock. */
  passed?(ms: number): Promise<void>
  /** Ends it and stores what was recorded along the way. */
  close(): Promise<void>
}

export type OpenService = Service & { port: number }

export const openServices = (computer: Computer): OpenService[] => computer.recipe.services.filter((service): service is OpenService => service.port !== null)

/** An argument to choose a service, only there when there is a choice. */
export function serviceArgument(services: OpenService[]): { schema: Record<string, Record<string, unknown>>; pick(args: Record<string, unknown>): OpenService } {
  const names = services.map((service) => service.name)
  return {
    schema: names.length > 1 ? { service: s.one(names, `Which part of the product. ${names[0]} when left out.`) } : {},
    pick: (args) => services.find((service) => service.name === args["service"]) ?? services[0]!,
  }
}

/** The first line of an error, without the details that follow it. */
export const firstLine = (error: unknown): string => (error instanceof Error ? error.message : String(error)).split("\n")[0]!.slice(0, 500)

export class TooLate extends Error {}

/** Gives up on work that does not end. The work itself may go on, so this is for work whose end no longer matters. */
export async function within<T>(ms: number, work: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout>
  const late = new Promise<never>((_, reject) => (timer = setTimeout(() => reject(new TooLate(`This did not end within ${ms / 1000} seconds.`)), ms)))
  return Promise.race([work, late]).finally(() => clearTimeout(timer))
}

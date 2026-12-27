// A fresh product for every behaviour that is tried. What trying one leaves
// behind, such as things in a list, would otherwise decide about the next, and
// a product that is right would be sent back for repair.

import { alive } from "../computer/alive"
import type { Computer, Millis } from "../contract"
import type { Place } from "./workshop"

/** New ones are made as long as that takes no longer than this in all. After that the rest is tried in the last one. */
export const RENEW_MS: Millis = 10 * 60_000

export type Fresh = {
  /** Always the present one. Between two behaviours it says that it is stopped, and starting it brings the new one. Setting its clock always happens in one where nothing ran before. */
  computer: Computer
  /** One behaviour has been tried. */
  tried(): void
  /** Why no new one could be made. What was tried after that says nothing about the product. */
  fault(): Error | null
  close(): Promise<void>
}

export async function freshComputers(open: () => Promise<Pick<Place, "computer" | "close">>, now: () => Millis, most = RENEW_MS): Promise<Fresh> {
  const began = now()
  let place = await letters(await open()), took = now() - began, spent = 0, used = false, over = false, fault: Error | null = null
  /** Whether something ran in the present one, and whether it lives on another day or holds what was done for one behaviour alone. */
  let touched = false, apart = false

  async function renew(): Promise<void> {
    if (fault) throw fault
    await place.close()
    let next: typeof place
    try { next = await letters(await open()) } catch (error) { throw fault = error as Error }
    // Nobody waits for it any more, so nobody else would remove it.
    if (over) { await next.close(); throw new Error("The trial is over.") }
    place = next
    used = touched = apart = false
  }

  const { clock, configure, mail } = place.computer
  return {
    // One that was made ready for one behaviour is no good for another, however long a new one takes.
    tried() { if (apart || spent + took <= most) used = true },
    fault: () => fault,
    async close() { over = true; await place.close() },
    computer: {
      get id() { return place.computer.id }, get driver() { return place.computer.driver }, get recipe() { return place.computer.recipe },
      state: () => (used ? "stopped" : place.computer.state()),
      async start() {
        // One that is gone is replaced whatever the time, because nothing can be tried in it.
        const from = now(), renewed = used || !(await alive(place.computer))
        if (renewed) await renew()
        touched = true
        if (!renewed || place.computer.state() !== "ready") await place.computer.start()
        if (renewed) spent += took = now() - from
      },
      exec: (command, options) => { touched = true; return place.computer.exec(command, options) },
      open: service => place.computer.open(service),
      logs: (service, maxBytes) => place.computer.logs(service, maxBytes),
      writeFile: (path, content) => { touched = true; return place.computer.writeFile(path, content) },
      readFile: (path, maxBytes) => place.computer.readFile(path, maxBytes),
      destroy: () => place.close(),
      ...(configure && { configure: (name: string, value: string) => { touched = apart = true; place.computer.configure!(name, value) } }),
      ...(mail && { mail: () => place.computer.mail!() }),
      ...(clock && { clock: {
        async set(offset: () => Millis) {
          if (touched || used) await renew()
          apart = true
          await place.computer.clock!.set(offset)
        },
        pass: (ms: Millis) => place.computer.clock!.pass(ms),
        programs: () => place.computer.clock!.programs(),
      } }),
    },
  }
}

/** The letter box is open before the product starts, so that no mail is lost. When it does not open, whoever wants to read mail hears why. */
async function letters<T extends Pick<Place, "computer">>(place: T): Promise<T> {
  await place.computer.mail?.().catch(() => {})
  return place
}

// The service of one factory, as far as an exchange of its program or its data needs it.

import type { Machine } from "../commands/machine"
import { stateOf, unitOf } from "../commands/service"
import type { AdminState, Places } from "../contract"

export type Service = {
  start(): Promise<void>
  stop(): Promise<void>
  /** False when somebody stopped it on purpose. One that failed or waits for its next try should be up. */
  wanted(): Promise<boolean>
  /** How often it was started again by itself. */
  restarts(): Promise<number>
  /** Null when it does not answer. */
  state(): Promise<AdminState | null>
  /** Lets the server itself wait for the end of this command. When it ends too early, what it wrote down is finished or undone at once. */
  guard(): Promise<void>
}

export function serviceOf(server: Machine, where: Places): Service {
  // A terminal that is closed takes a waiting systemctl with it. Asking a second time does no harm.
  const tell = async (word: string) => { const words = ["systemctl", word, where.service]; await server.change(words).catch(() => server.change(words)) }
  return {
    async start() {
      await server.look(["systemctl", "reset-failed", where.service])
      await tell("start")
    },
    stop: () => tell("stop"),
    wanted: async () => (await unitOf(server, where)).is !== "stopped",
    restarts: async () => (await unitOf(server, where)).starts,
    state: () => stateOf(where),
    // Without it the next command does it, or the next start of the machine.
    guard: async () => { await server.look(["systemctl", "start", "--no-block", where.service.replace("daychaind@", "daychain-settle@")]) },
  }
}

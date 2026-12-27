// What every server command does around its own work: it needs a Linux server and the administrator, and it says in one place what went wrong.

import type { ExitCode, ServerContext, ServerEntry, ServerOutcome, ServerPrints, ServerProblem } from "../contract"
import type { Machine } from "./machine"

/** A reason to stop that a person can do something about. Without a code: nothing was changed, or it was stopped halfway. */
export class Stop extends Error { constructor(message: string, readonly code?: ExitCode) { super(message) } }

export type Work<Name extends keyof ServerPrints> = (context: ServerContext, server: Machine) => Promise<{ code?: ExitCode; data: ServerPrints[Name] & Partial<ServerProblem> }>

export function entry<Name extends keyof ServerPrints>(about: Omit<ServerEntry, "run"> & { name: Name }, makeServer: () => Machine, work: Work<Name>): ServerEntry {
  return {
    ...about,
    options: { factory: { takes: "<name>", about: "Which factory on this server, by its short name. Only needed when there are more" }, ...about.options },
    async run(context): Promise<ServerOutcome> {
      const server = makeServer()
      try {
        if (server.root === "/" && process.platform !== "linux") throw new Stop("This command is for a Linux server. On this computer the Daychain app looks after the factory.", 2)
        if (!server.administrator) throw new Stop("This needs the administrator of the server. Type the same with sudo in front of it.", 2)
        const { code, data } = await work(context, server)
        return { ...(code === undefined ? {} : { code }), data: { ...data as object } }
      } catch (error) {
        const { code, said } = explain(error, server)
        if (!context.flags.json) context.terminal.complain(`\n${said}`)
        return { code, data: { error: said } satisfies ServerProblem }
      }
    },
  }
}

export function explain(error: unknown, server: Machine): { code: ExitCode; said: string } {
  const code = (error instanceof Stop ? error.code : undefined) ?? (server.changed ? 7 : 1)
  return { code, said: `${(error as Error).message}${code === 7 ? " It stopped halfway. Put that right, then type the same command again." : ""}` }
}

export const textOf = (context: ServerContext, name: string): string | undefined => {
  const value = context.options[name]
  return typeof value === "string" ? value : undefined
}

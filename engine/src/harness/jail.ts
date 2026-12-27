// The model program itself is not trusted either: an update could bring back a
// tool, or a fault in it could be used. It therefore runs where it can write
// nothing but its own folders, read nothing of the people and the other work on
// this machine, and reach nothing but the factory's tools and the port its
// models are served on. jail-mac.ts and jail-linux.ts say how, and where they differ.

import { existsSync, realpathSync } from "node:fs"
import { dirname } from "node:path"
import { linuxFence } from "./jail-linux.ts"
import { macFence } from "./jail-mac.ts"

export type Jail = {
  /** Private to the session. */
  dir: string
  /**
   * Folders and files the program keeps its sign-in in. It may read and change them. A name also covers names that begin with it.
   * Linux has no rule for names that do not exist yet, so there a program that adds files next to its sign-in needs a folder of its own.
   */
  own: string[]
  /** Where its models are served. Null for the maker's own address. */
  gateway: string | null
  /** Where the factory's tools are served, always on this machine. Null when it gets none. */
  tools: string | null
  path: string
  /** The owner approved that a program also runs on a machine that cannot make the fence. Where it can be made, this changes nothing. */
  unfenced?: boolean
}

/** What the fence lets through, with every path as it really is on the disk. */
export type Fence = {
  dir: string
  own: string[]
  /** The program's own files. */
  program: string[]
  model: { port: number; local: boolean }
  /** The port of the factory's tools on this machine. */
  tools: number | null
}

/** The same command, started inside the jail. Throws, in one sentence, when this machine cannot make one. */
export function jailed(command: string[], { dir, own, gateway, tools, path, unfenced = false }: Jail): string[] {
  const real = (value: string) => (existsSync(value) ? realpathSync(value) : value)
  // Also the files of the runtime that a script names in its first line.
  const program = [...command.slice(0, 1), "node", "bun"].flatMap((name) => Bun.which(name, { PATH: path }) ?? []).map((file) => {
    const found = realpathSync(file), packages = found.indexOf("/node_modules/")
    return packages < 0 ? dirname(found) : found.slice(0, packages + "/node_modules".length)
  })
  const url = gateway === null ? null : new URL(gateway)
  const model = {
    port: url === null || url.port === "" ? (url?.protocol === "http:" ? 80 : 443) : Number(url.port),
    local: url !== null && ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname),
  }
  const make = { darwin: macFence, linux: linuxFence }[process.platform as string]
  try {
    if (make === undefined) throw new Error(`Model programs are not started on ${process.platform}, because nothing there keeps them away from the other files on this machine.`)
    return [...make({ dir: real(dir), own: own.map(real), program, model, tools: tools === null ? null : Number(new URL(tools).port) }), ...command]
  } catch (error) {
    if (unfenced) return command
    throw error
  }
}

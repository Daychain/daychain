// Connects one outside program with the factory: does the steps of targets.ts, remembers what it did, and can take all of it back. Either
// everything is done or nothing: when a step fails, the ones before it are taken back.

import { existsSync, readFileSync, realpathSync, rmSync } from "node:fs"
import { basename, delimiter, dirname, isAbsolute, join } from "node:path"
import type { Json } from "../../../api/operations"
import { clientHome, type Env, homeOf } from "../files"
import { NAME, writeFiles } from "../package"
import { Trouble } from "../trouble"
import { jsonAt, readSettings, removeMade, spliceOf, takeBlock, takeJson, unsplice, writeSettings } from "./files"
import { type Done, type Edit, editOf, handOn, keep, type Link, same, usersOf } from "./links"
import { type Ran, type Step, type Target, targets, type Ways } from "./targets"

export { type Link, linkOf, links } from "./links"

/** The places in which programs of a person are, also when this was started by something with a short search path. */
export const searchPath = (env: Env): string => [...new Set([...(env["PATH"] ?? "").split(delimiter).filter(isAbsolute), join(homeOf(env), ".local/bin"), "/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin"])].join(delimiter)

/** Starts a program without a terminal and without this person's sign-ins at the factory. */
export const waysOf = (env: Env): Ways => ({
  env,
  async run(command, { ms = 60_000, folder = homeOf(env) } = {}): Promise<Ran> {
    const { DAYCHAIN_TOKEN: _token, ...rest } = env
    let child
    try { child = Bun.spawn(command, { cwd: folder, env: { ...rest, PATH: searchPath(env), NO_COLOR: "1" } as Record<string, string>, stdin: "ignore", stdout: "pipe", stderr: "pipe", timeout: ms, killSignal: "SIGKILL" }) } catch (error) { return { code: 127, out: (error as Error).message } }
    let out = "", err = ""
    const hear = async (from: ReadableStream<Uint8Array>, add: (text: string) => void): Promise<void> => { const decoder = new TextDecoder(); for await (const part of from) add(decoder.decode(part, { stream: true })) }
    const heard = Promise.all([hear(child.stdout, text => { out += text }), hear(child.stderr, text => { err += text })]).catch(() => {}), code = await child.exited
    // A program that it started, and that goes on, can hold the pipes open for hours.
    await Promise.race([heard, Bun.sleep(500)])
    return { code, out: out.trim() && code === 0 ? out : `${out}\n${err}`.trim() }
  },
})

export type Found = { found: boolean; path: string | null; version: string | null }
export async function lookFor(target: Target, ways: Ways, o: { version: boolean } = { version: true }): Promise<Found> {
  const path = target.commands.map(name => Bun.which(name, { PATH: searchPath(ways.env) })).find(Boolean) ?? null
  if (!path) return { found: (target.apps?.(ways.env) ?? []).some(existsSync), path: null, version: null }
  const said = o.version ? await ways.run([path, "--version"], { ms: 15_000 }) : null
  return { found: true, path, version: said && said.code === 0 ? /\d+\.\d+[\w.+-]*/.exec(said.out)?.[0] ?? null : null }
}

/** How other programs have to start this one. The name on the search path stays right after an update, a place inside an app or a store does not. */
export function commandPath(env: Env): string {
  const given = env["DAYCHAIN_COMMAND"]?.trim()
  if (given) { if (!isAbsolute(given) || !existsSync(given)) throw new Trouble(`DAYCHAIN_COMMAND is ${JSON.stringify(given)}, and there is no such file.`, "Set it to the full path of daychain, or leave it out.", 2); return given }
  const real = realpathSync(process.execPath)
  if (basename(real).startsWith("bun")) throw new Trouble("This copy of Daychain runs from its source, and other programs cannot start it like that.", "Set DAYCHAIN_COMMAND to the full path of a file that starts it.")
  const named = Bun.which(NAME, { PATH: env["PATH"] ?? "" })
  return named && realpathSync(named) === real ? named : process.execPath
}

/** Whether everything is already as the steps would leave it. */
export function isDone(steps: Step[], link: Link | null): boolean {
  if (!link) return false
  const undos = link.done.flatMap(it => (it.did === "run" ? [JSON.stringify(it.undo)] : []))
  return steps.every(step => {
    switch (step.do) {
      case "edit": return step.before === step.after
      case "run": return undos.includes(JSON.stringify(step.undo))
      case "put": return Object.entries(step.files).every(([path, content]) => { try { return readFileSync(join(step.folder, path)).equals(Buffer.from(content as string)) } catch { return false } })
      case "open": case "person": return true
    }
  })
}

const failed = ({ code, out }: Ran, command: string[]): Trouble => new Trouble(`${basename(command[0]!)} ${command.slice(1).join(" ")} did not work (exit code ${code}).${out ? ` It said: ${out.split("\n").filter(Boolean).slice(-3).join(" ").slice(0, 400)}` : ""}`, "What was changed before was taken back. Put that right, then run the command again.")
const opener = (file: string): string[] => [process.platform === "darwin" ? "/usr/bin/open" : "xdg-open", file]

/** Does it. The person has seen the steps and said yes. */
export async function connect(target: Target, steps: Step[], ways: Ways, what: Pick<Link, "scope" | "folder">, o: { told?: (says: string) => void; now?: number } = {}): Promise<Link> {
  const link: Link = { id: target.id, scope: what.scope, folder: what.folder, at: o.now ?? Date.now(), done: [] }, note = async (done: Done): Promise<void> => { link.done.push(done); await keep(ways.env, link) }
  try {
    for (const step of steps) {
      switch (step.do) {
        case "put":
          // Noted first: a folder that is half written has to be found again as well.
          await note({ did: "put", folder: step.folder })
          rmSync(step.folder, { recursive: true, force: true })
          writeFiles(step.folder, step.files)
          break
        case "run": {
          const ran = await ways.run(step.command)
          if (ran.code !== 0) throw failed(ran, step.command)
          await note({ did: "run", undo: step.undo })
          break
        }
        case "edit": {
          const place = { file: step.file, path: step.path ?? null }, users = usersOf(ways.env, place).filter(it => !same(it, link))
          // It is there already. When another program of ours brought it, both rest on it. When somebody else did, it is theirs.
          if (step.before === step.after) { if (users.length) await note({ did: "uses", ...place }); break }
          const old = editOf(ways.env, place), made = writeSettings(step.file, step.before, step.after, step.root), wrote = { ...(step.entry === undefined ? {} : { entry: step.entry }), ...(step.lines ? { lines: step.lines } : {}), ...(step.root === undefined ? {} : { root: step.root }) }
          await note(old ? { ...old, splice: null, ...wrote } : { did: "edit", ...place, splice: spliceOf(step.before ?? "", step.after), made: step.before === null ? made : null, ...wrote })
          for (const user of users) await handOn(ways.env, user, null, place)
          break
        }
        case "open": {
          const ran = await ways.run(opener(step.url))
          if (ran.code !== 0) throw failed(ran, opener(step.url))
          await note({ did: "person", says: `What was installed in ${target.name} itself has to be removed there, in its settings.` })
          break
        }
        case "person": break
      }
      o.told?.(step.says)
    }
    return link
  } catch (error) {
    await disconnect(link, ways)
    throw error
  }
}

const nameOf = (id: string): string => targets.find(target => target.id === id)?.name ?? id
/** Takes it back, the last thing first. What cannot be taken back is said and does not stop the rest. `told`: what stays with good reason. */
export async function disconnect(link: Link, ways: Ways, told: (says: string) => void = () => {}): Promise<string[]> {
  const left: string[] = []
  for (const done of [...link.done].reverse()) {
    switch (done.did) {
      case "put": if (dirname(done.folder) === join(clientHome(ways.env), "packages")) rmSync(done.folder, { recursive: true, force: true }); break
      case "run": { const ran = await ways.run(done.undo); if (ran.code !== 0) left.push(`${done.undo.join(" ")} did not work: ${ran.out.split("\n").filter(Boolean).at(-1)?.slice(0, 300) ?? `exit code ${ran.code}`}`); break }
      case "uses": case "edit": {
        const others = usersOf(ways.env, done).filter(it => !same(it, link))
        if (others.length) {
          if (done.did === "edit") await handOn(ways.env, others[0]!, done, done)
          told(`The entry in ${done.file} stays, because ${others.map(it => nameOf(it.id)).join(" and ")} ${others.length === 1 ? "uses" : "use"} it too.`)
        } else if (done.did === "edit") try { takeBack(done) } catch (error) { if (!(error instanceof Trouble)) throw error; left.push(`${error.message} ${error.next}`) }
        break
      }
      case "person": left.push(done.says)
    }
  }
  await keep(ways.env, { ...link, done: [] })
  return left
}
/** Takes away what we wrote, and only when it is still that. */
function takeBack({ file, splice, made, path, entry, lines, root }: Edit): void {
  const now = readSettings(file)
  if (now === null) return
  if (path === null) {
    const after = takeBlock(now, lines ?? [], file), before = splice && unsplice(now, splice)
    if (after.trim() === "" && made) return removeMade(file, made)
    // An empty list that stood there comes back, unless somebody put something behind it since.
    return put(file, now, before !== null && (!splice!.took.trim() || !now.slice(splice!.at + splice!.put.length).trim()) ? before : after, root)
  }
  const there = jsonAt(now, path, file)
  if (there === undefined) return
  if (entry === undefined || !Bun.deepEquals(there, entry)) throw new Trouble(`Somebody changed the entry ${path.join(".")} in ${file}, so it stays.`, "Take it out by hand if it should go.")
  const plain = takeJson(now, path, file), left = bare(plain, path, file)
  if (made && Object.keys(left).length === 0 && !/\/[/*]/.test(plain)) return removeMade(file, made)
  // Byte for byte as it was, when that says the same as the file without our entry.
  const before = splice && unsplice(now, splice)
  put(file, now, before !== null && says(before, path, file, left) ? before : plain, root)
}
const put = (file: string, now: string, after: string, root: string | undefined): void => { if (after !== now) writeSettings(file, now, after, root) }
/** What the file says, without the objects around the entry that hold nothing. They may be ours, or they may have been there. */
function bare(text: string, path: string[], file: string): Record<string, Json> {
  const root = { ...((jsonAt(text, [], file) ?? {}) as Record<string, Json>) }, without = (value: Record<string, Json>, [name, ...rest]: string[]): Record<string, Json> => {
    const inner = name === undefined ? undefined : value[name]
    if (name === undefined || typeof inner !== "object" || inner === null || Array.isArray(inner)) return value
    const left = without(inner, rest), { [name]: _, ...others } = value
    return Object.keys(left).length ? { ...value, [name]: left } : others
  }
  return without(root, path.slice(0, -1))
}
const says = (text: string, path: string[], file: string, left: Record<string, Json>): boolean => { try { return Bun.deepEquals(bare(text, path, file), left) } catch { return false } }

/** Starts the command as the program will and asks it for its tools. No model is needed for that. `look`: also how the factory is doing, with the sign-in of that program. */
export async function speaks(command: string, as: string, env: Env, { ms = 15_000, look = false }: { ms?: number; look?: boolean } = {}): Promise<{ ok: boolean; tools: number; says: string }> {
  const { DAYCHAIN_TOKEN: _token, ...rest } = env
  let child
  try { child = Bun.spawn([command, "mcp", "--as", as], { env: rest as Record<string, string>, cwd: homeOf(env), stdin: "pipe", stdout: "pipe", stderr: "ignore", timeout: ms, killSignal: "SIGKILL" }) } catch (error) { return { ok: false, tools: 0, says: `${command} could not be started: ${(error as Error).message}` } }
  const send = (message: object): void => { child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`); child.stdin.flush() }
  send({ id: 1, method: "initialize", params: { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: as, version: "0" } } })
  let held = "", tools = 0
  const decoder = new TextDecoder()
  try {
    for await (const part of child.stdout) {
      held += decoder.decode(part, { stream: true })
      for (let at; (at = held.indexOf("\n")) >= 0; ) {
        const line = held.slice(0, at)
        held = held.slice(at + 1)
        let message: { id?: number; result?: { tools?: unknown[]; isError?: boolean; content?: { text?: string }[] }; error?: { message: string } }
        try { message = JSON.parse(line) as typeof message } catch { return { ok: false, tools: 0, says: `${command} answered with something else than the protocol.` } }
        if (message.error) return { ok: false, tools: 0, says: message.error.message }
        if (message.id === 1) { send({ method: "notifications/initialized" }); send({ id: 2, method: "tools/list" }) }
        if (message.id === 2) { tools = message.result?.tools?.length ?? 0; if (!tools || !look) return { ok: tools > 0, tools, says: `${tools} tools` }; send({ id: 3, method: "tools/call", params: { name: "status", arguments: {} } }) }
        if (message.id === 3) return message.result?.isError ? { ok: false, tools, says: (message.result.content?.[0]?.text ?? "The factory gave no answer.").slice(0, 600) } : { ok: true, tools, says: `${tools} tools, and the factory answers it` }
      }
    }
    return { ok: false, tools: 0, says: `${command} ended without an answer.` }
  } finally { child.kill() }
}

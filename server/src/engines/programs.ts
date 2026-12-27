// The programs that run models: where they are, whether somebody is signed in to them, and how a person signs in. No sign-in is ever read here.
// Each program keeps its own, and says itself whether it has one.

import { chmodSync, mkdirSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"
import { findModels, findProgram, type Offer, programAt, programs, reach, searchPath } from "../../../cli/src/models"
import type { Millis } from "../protocol"

type Env = Record<string, string | undefined>
export type Account = { program: string; state: "ok" | "signed-out" | "limit" | "unknown"; says: string; until: Millis | null }
/** A model program that nobody can choose now, and what it lacks. */
export type Missing = { program: string; state: "not-there" | "signed-out"; says: string }
export type SignInShown = { url: string | null; code: string | null; ends: Millis }
export type Programs = ReturnType<typeof modelPrograms>

/** What an engine and a model program get of the service's environment. Everything else, and with it every key, stays here. */
const PASSED = ["HOME", "USER", "LOGNAME", "LANG", "LC_ALL", "TMPDIR", "SHELL", "XDG_RUNTIME_DIR", "SSH_AUTH_SOCK", "DOCKER_HOST", "DOCKER_CONTEXT", "DOCKER_CONFIG", "DOCKER_CERT_PATH", "DOCKER_TLS_VERIFY",
  "HTTPS_PROXY", "HTTP_PROXY", "NO_PROXY", "https_proxy", "http_proxy", "no_proxy", "NODE_EXTRA_CA_CERTS", "SSL_CERT_FILE", "OLLAMA_MODELS", "DAYCHAIN_CLAUDE", "DAYCHAIN_CODEX", "DAYCHAIN_PI", "DAYCHAIN_CODEX_HOME", "DAYCHAIN_CLAUDE_HOME"]
/** A sign-in by hand takes a person at most this long. */
const SIGN_IN_MS = 15 * 60_000
/** Looking whether somebody is signed in starts a program, so the answer counts for a moment. */
const KNOWN_MS = 60_000

export function modelPrograms({ home, env = process.env, now = Date.now, platform = process.platform }: { home: string; env?: Env; now?: () => Millis; platform?: NodeJS.Platform }) {
  const user = env["HOME"] || homedir(), around = { env, home: user, platform, project: null }
  /** The app is not started from a terminal, so the PATH of the service often lacks the folders that a person's shell knows. */
  const path = searchPath(around)
  const childEnv = (): Record<string, string> => ({ ...Object.fromEntries(PASSED.flatMap(name => (env[name] === undefined ? [] : [[name, env[name]!]]))), PATH: path, HOME: user })

  /** The same folders that engine/src/host.ts takes, so that what is said here is about the sign-in that the work uses. */
  const codexHome = env["DAYCHAIN_CODEX_HOME"] || (platform === "linux" ? join(user, ".codex") : join(home, "codex"))
  const claudeHome = env["DAYCHAIN_CLAUDE_HOME"] || (platform === "linux" ? join(user, ".claude") : null)
  const own = (program: string): Record<string, string> => (program === "codex" ? { CODEX_HOME: codexHome } : program === "claude-code" && claudeHome ? { CLAUDE_CONFIG_DIR: claudeHome } : {})
  const file = (program: (typeof programs)[number]): string | null => programAt(program, around)

  const known = new Map<string, { at: Millis; account: Account }>(), signing = new Map<string, { shown: SignInShown; stop(): void }>()

  async function ask(program: (typeof programs)[number]): Promise<Account> {
    const at = file(program), says = (state: Account["state"], text: string): Account => ({ program: program.id, state, says: text, until: null })
    if (!at) return says("unknown", `${program.name} is not installed on the factory's computer.`)
    if (program.id === "codex") mkdirSync(codexHome, { recursive: true, mode: 0o700 })
    const child = Bun.spawn([at, ...program.signIn], { cwd: home, env: { ...childEnv(), ...own(program.id), NO_COLOR: "1" }, stdin: "ignore", stdout: "pipe", stderr: "pipe", timeout: 20_000, killSignal: "SIGKILL" })
    const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]), text = `${out}\n${err}`
    if (/not (logged|signed) in|"loggedIn":\s*false/i.test(text)) return says("signed-out", `Nobody is signed in to ${program.name}.`)
    return code === 0 ? says("ok", `${program.name} is signed in.`) : says("unknown", `${program.name} did not say whether somebody is signed in.`)
  }

  async function account(id: string, fresh = false): Promise<Account | null> {
    const program = programs.find(item => item.id === id)
    if (!program) return null
    const old = known.get(id)
    if (!fresh && old && now() - old.at < KNOWN_MS) return old.account
    const found = await ask(program)
    known.set(id, { at: now(), account: found })
    return found
  }

  return {
    path, childEnv, account,
    /** Makes the folder in which Codex keeps the sign-in of the factory. Without it an engine says that Codex is not safe, and not that nobody is signed in. */
    ready: (): void => void mkdirSync(codexHome, { recursive: true, mode: 0o700 }),
    find: (command: string): string | null => findProgram(command, around),
    /** What a person can choose from on this computer. */
    offers: () => findModels(around),
    /**
     * What can work now, for a list that somebody chooses from: a model whose program nobody is signed in to is not in it. `missing` says of
     * every program that is left out what it lacks. One that does not say whether somebody is signed in stays: the choice could be a good one.
     * Whoever signs in at a terminal of this computer does not tell us, so "nobody is" is asked anew each time.
     */
    async usable(): Promise<{ offers: Offer[]; missing: Missing[] }> {
      const accounts = await Promise.all(programs.map(async program => ({ program, there: file(program) !== null, account: (await account(program.id, known.get(program.id)?.account.state !== "ok"))! })))
      const missing = accounts.flatMap(({ program: { id }, there, account: { state, says } }): Missing[] => (!there ? [{ program: id, state: "not-there", says }] : state === "signed-out" ? [{ program: id, state, says }] : []))
      const found = findModels(around), local = found.some(({ harness }) => harness === reach.id)
      // A model on this computer runs in Pi, which is a program of its own.
      if (local && !findProgram(env["DAYCHAIN_PI"] || reach.command, around)) missing.push({ program: reach.id, state: "not-there", says: `${reach.name} is not installed on the factory's computer. The models of this computer run in it.` })
      return { offers: found.filter(({ harness }) => !missing.some(({ program }) => program === harness)), missing }
    },
    ids: programs.map(program => program.id as string),
    /**
     * Starts the program's own sign-in and gives the address, and the code when it has one. It goes on until the person is done or the time is over.
     * What the program prints is looked through for these two and kept nowhere, because it can hold more than that.
     */
    async signIn(id: string, done: (account: Account) => void): Promise<SignInShown> {
      const program = programs.find(item => item.id === id), at = program && file(program)
      if (!program) throw new Error(`There is no model program called ${JSON.stringify(id)}. There are: ${programs.map(item => item.id).join(", ")}.`)
      if (!at) throw new Error(`${program.name} is not installed on the factory's computer. Install it there first.`)
      const running = signing.get(id)
      if (running) return running.shown
      if (id === "codex") { mkdirSync(codexHome, { recursive: true, mode: 0o700 }); chmodSync(codexHome, 0o700) }
      // It prints its address in the hope of a browser here. Whoever signs in may sit somewhere else, so no browser is opened.
      const child = Bun.spawn([at, ...(id === "codex" ? ["login", "--device-auth"] : ["auth", "login"])], { cwd: home, env: { ...childEnv(), ...own(id), NO_COLOR: "1", BROWSER: "/usr/bin/true" }, stdin: "ignore", stdout: "pipe", stderr: "pipe", timeout: SIGN_IN_MS, killSignal: "SIGKILL" })
      const ends = now() + SIGN_IN_MS, found = Promise.withResolvers<SignInShown>()
      let text = ""
      const read = async (stream: ReadableStream<Uint8Array>): Promise<void> => {
        const decoder = new TextDecoder()
        for await (const part of stream) {
          text = (text + decoder.decode(part, { stream: true })).slice(-20_000)
          const plain = text.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, ""), url = /https:\/\/[^\s"'<>]+/.exec(plain)?.[0] ?? null, code = id === "codex" ? /^\s*([A-Z0-9]{4,5}-[A-Z0-9]{4,6})\s*$/m.exec(plain)?.[1] ?? null : null
          if (url && (code || id !== "codex")) found.resolve({ url, code, ends })
        }
      }
      void Promise.all([read(child.stdout), read(child.stderr)]).catch(() => {})
      void child.exited.then(async () => {
        signing.delete(id)
        text = ""
        found.reject(new Error(`${program.name} ended its sign-in without an address. Sign in on the factory's computer itself: start ${program.command} there.`))
        const account = await ask(program)
        known.set(id, { at: now(), account })
        done(account)
      })
      const late = setTimeout(() => found.reject(new Error(`${program.name} gave no address for signing in.`)), 30_000)
      try {
        const shown = await found.promise
        signing.set(id, { shown, stop: () => child.kill() })
        return shown
      } catch (error) {
        child.kill()
        throw error
      } finally { clearTimeout(late) }
    },
    close() { for (const { stop } of signing.values()) stop() },
  }
}

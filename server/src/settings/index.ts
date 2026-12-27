// The settings of the service itself, read and changed while it runs. They stand in config.json, which a person and the setup of a server write as
// well. So the file is read again before each change, only what is changed is written, and a file with a mistake in it is never written.

import { randomUUID } from "node:crypto"
import { closeSync, fsyncSync, openSync, renameSync, rmSync, writeSync } from "node:fs"
import { type Config, ConfigError, configFile, parseConfig, readRaw, settingsOf } from "../config"
import type { SettingName, Settings, SettingsNow } from "../parts"

export type Changed = { now: SettingName[]; afterRestart: SettingName[] }
export type ServiceSettings = SettingsNow & {
  /** Writes them to config.json and tells everybody. Throws a ConfigError in plain words, and then nothing is changed. */
  change(to: Partial<Settings>): Changed
  /** What a value is when nobody said it, once something knows better than a guess: the memory that Docker has, for example. */
  usually(values: Partial<Settings>): void
  /** Whether the file says it itself. */
  said(name: SettingName): boolean
}

/** What only counts after a restart, because it is given to the service at its start. */
const AT_START: readonly SettingName[] = ["port", "bind"]
const NAMES = Object.keys({ name: 0, zone: 0, port: 0, bind: 0, hosts: 0, address: 0, door: 0, admin: 0, localSignIn: 0, computersMb: 0, demo: 0, updatesFrom: 0, copiesIn: 0, copiesKept: 0 } satisfies Record<SettingName, 0>) as SettingName[]

/** `given`: what the command line said. It counts for as long as the service runs, whatever the file says. */
export function openSettings(config: Config, given: Partial<Settings> = {}): ServiceSettings {
  const hearers = new Set<Parameters<SettingsNow["follow"]>[0]>(), better: Partial<Settings> = {}
  let own: Partial<Config> = config, now = fill(config)

  function fill(from: Partial<Config>): Readonly<Settings> {
    const said = Object.fromEntries(NAMES.flatMap(name => (from[name as keyof Config] === undefined ? [] : [[name, from[name as keyof Config]]])))
    return Object.freeze(settingsOf({ home: config.home, port: config.port, bind: config.bind, hosts: config.hosts, ...better, ...said, ...given }))
  }
  function become(next: Readonly<Settings>): Changed {
    const changed = NAMES.filter(name => JSON.stringify(now[name]) !== JSON.stringify(next[name])), later = new Set<SettingName>(changed.filter(name => AT_START.includes(name)))
    now = next
    if (changed.length) for (const hear of [...hearers]) for (const name of hear(changed, now) ?? []) later.add(name)
    return { now: changed.filter(name => !later.has(name)), afterRestart: changed.filter(name => later.has(name)) }
  }

  return {
    now: () => now,
    said: name => own[name as keyof Config] !== undefined,
    usually(values) {
      Object.assign(better, values)
      become(fill(own))
    },
    change(to) {
      const file = configFile(config.home), raw = readRaw(config.home), wanted = Object.fromEntries(Object.entries(to).filter(([, value]) => value !== undefined))
      if (typeof raw !== "object" || raw === null || Array.isArray(raw)) throw new ConfigError(`${file} must hold an object.`)
      const next = { ...raw, ...wanted }, read = parseConfig(next, file)
      const written = Object.entries(wanted).filter(([name, value]) => JSON.stringify((raw as Record<string, unknown>)[name]) !== JSON.stringify(value)).map(([name]) => name as SettingName)
      if (written.length) writeWhole(file, `${JSON.stringify(next, null, 2)}\n`)
      own = read
      const { now, afterRestart } = become(fill(read))
      // The command line says something else for as long as this service runs. The file has it for the next one.
      return { now, afterRestart: [...afterRestart, ...written.filter(name => given[name] !== undefined)] }
    },
    follow(hear) {
      hearers.add(hear)
      return () => void hearers.delete(hear)
    },
  }
}

/** The whole file or the one from before, also when the power goes. */
function writeWhole(file: string, text: string): void {
  const fresh = `${file}.${randomUUID()}`
  try {
    const at = openSync(fresh, "wx", 0o600)
    try { writeSync(at, text); fsyncSync(at) } finally { closeSync(at) }
    renameSync(fresh, file)
  } finally {
    rmSync(fresh, { force: true })
  }
}

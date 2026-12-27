// The vault: a value goes in and never comes out. This file holds the parts
// together: the encrypted file, the record, the rules, the door and the sign-ins.
// docs/extend.md, section 1, says what is settled and why.

import { randomBytes } from "node:crypto"
import { chmodSync, mkdirSync, renameSync, rmSync, statSync } from "node:fs"
import { join } from "node:path"
import type { Network } from "../../engine/src/computer/egress.ts"
import type { Asking, ChangeLine, Id, NewSecret, OpenVault, Owner, Place, Principal, Seen, Secret, SecretState, Use, UseLine, Vault, VaultOptions, Viewer } from "../contract"
import { createDoor, putInto } from "./door"
import { NoAnswer, RefusedError, VaultFault } from "./fault"
import { createHider, LEAST } from "./hide"
import { type Items, protection } from "./keyplace"
import { createWays, internet, type Outside } from "./outside"
import { createPlaces, givenSecrets, PlaceClosed } from "./places"
import { openRecord } from "./record"
import { checkPut, checkUses, type Entry, fitsHeader, isHost, isName, may, nearest, plainHost, sameUser, servesFactory, userSays } from "./rules"
import { bytesOf, EMPTY, newKeyBytes, open, seal, writeWhole } from "./sealed"
import { clientOf, createSignIns } from "./signin/index"

export { NoAnswer, RefusedError, VaultFault } from "./fault"
export { forBackup, keychain, keyPlaceHere, privateFile, systemd } from "./keyplace"
export { COME_BACK, comeBackTo } from "./signin/index"
export { strangeHost } from "./signin/service"

/** What tests put in the place of the network and of other programs. */
export type Around = { outside: Outside; items: Items | null; tunnel?: Network; op?: string; waitMs?: number }

const MOST = 64 * 1024
const GIVEN = "given:", MISSING = "missing:"
/** So many names can wait for a value in one factory. */
const MOST_PREPARED = 100
const PLACES: Record<Place["in"], string> = { file: "in the vault", given: "given by whoever runs this server", keychain: "in the Keychain", "1password": "in 1Password", hashicorp: "in your own vault server", command: "behind a command" }

export const openVault: OpenVault = (options: VaultOptions, around: Partial<Around> = {}) => build(options, { outside: internet, items: process.platform === "darwin" ? Bun.secrets : null, ...around })

async function build(options: VaultOptions, around: Around): Promise<Vault> {
  const { folder, key: keyPlace } = options, now = options.now ?? Date.now
  mkdirSync(folder, { recursive: true, mode: 0o700 })
  chmodSync(folder, 0o700)
  const file = join(folder, "vault.sealed"), next = join(folder, "vault.sealed.next")
  const ways = createWays({ inside: options.inside, outside: around.outside }), hider = createHider()
  const record = openRecord(join(folder, "vault-record.db"), now), given = givenSecrets(options.given)
  hider.know([...given.values()].map(item => item.value))

  // ── The file ───────────────────────────────────────────────────────────────

  let key: Uint8Array | null = null, secrets: Entry[] = [], state: "open" | "new" | "wrong_key" = "new", seen = "", closed = false
  const mark = (): string => { try { const { ino, size, mtimeNs } = statSync(file, { bigint: true }); return `${ino}:${size}:${mtimeNs}` } catch { return "" } }

  /** Reads the file again when it is another one than before. False when the key that is known does not open it. */
  function look(): boolean {
    if (closed) throw new VaultFault("The vault is closed.")
    const is = mark()
    if (is === seen) return state !== "wrong_key"
    const bytes = bytesOf(file), content = bytes === null ? EMPTY : key && open(bytes, key)
    if (!content) return false
    secrets = content.secrets
    seen = is
    state = bytes === null && key === null ? "new" : "open"
    hider.know(secrets.flatMap(valuesOf))
    return true
  }
  /** The same, and asks for the key again, because another program may have changed it. */
  async function ready(): Promise<void> {
    if (look() || state === "wrong_key" && mark() === seen) return
    key = await keyPlace.read()
    if (look()) return
    const bytes = bytesOf(file)!, old = await keyPlace.old?.()
    const begun = key && bytesOf(next), content = old && open(bytes, old)
    // A change of the key was interrupted after the new one was stored: the file for it is there already.
    if (begun && open(begun, key!)) renameSync(next, file)
    else if (content) { key ??= await makeKey(); writeWhole(file, seal(content, key)); await keyPlace.dropOld?.() }
    if (look()) return
    state = "wrong_key"
    secrets = []
    seen = mark()
  }
  async function makeKey(): Promise<Uint8Array> {
    const made = newKeyBytes()
    try { await keyPlace.write(made) } catch (error) {
      const other = await keyPlace.read()
      if (other) return other
      throw error
    }
    const kept = await keyPlace.read()
    if (!kept) throw new VaultFault("The key of the vault could not be stored, so nothing was put in.")
    return kept
  }

  let line: Promise<unknown> = Promise.resolve()
  const inTurn = <T>(work: () => Promise<T>): Promise<T> => { const mine = line.then(work); line = mine.catch(() => {}); return mine }

  /** Every change: one at a time, also between programs. The file and the line in the record are written together, or neither. */
  const edit = <T>(work: (list: Entry[]) => { list: Entry[]; line: Omit<ChangeLine, "id" | "at">; result: T }): Promise<T> => inTurn(async () => {
    await ready()
    const mine = (key ??= (await keyPlace.read()) ?? (await makeKey()))
    try {
      return record.changing(() => {
        const before = bytesOf(file), content = before === null ? EMPTY : open(before, mine)
        // It cannot be opened here, and perhaps it can be elsewhere. So it is kept beside the new one.
        if (!content && state !== "wrong_key") fail("Another program changed the vault at the same moment. Try it again.")
        const aside = content ? null : join(folder, `vault.unreadable-${new Date(now()).toISOString().replace(/\D/g, "").slice(0, 14)}.sealed`)
        const { list, line, result } = work(structuredClone(content?.secrets ?? []))
        if (aside) renameSync(file, aside)
        const undo = (): void => { if (aside) renameSync(aside, file); else if (before) writeWhole(file, before); else rmSync(file, { force: true }) }
        try { writeWhole(file, seal({ version: 1, secrets: list }, mine)) } catch (error) { if (aside) undo(); throw error }
        return { line, undo, result }
      })
    } catch (error) {
      if (error instanceof VaultFault) throw error
      throw new VaultFault(`Nothing was changed: ${(error as NodeJS.ErrnoException).code === "ENOSPC" || /full/.test((error as Error).message) ? "the disk is full" : "the vault could not be written"}.`)
    } finally { look() }
  })

  // ── What is in it ──────────────────────────────────────────────────────────

  /** With what systemd gave. A line in the file about one of those only adds a purpose, an end, and hosts when none were given with it. */
  const entries = (): Entry[] => [
    ...secrets.filter(entry => !isPrepared(entry)).map(entry => { const hosts = entry.place.in === "given" ? given.get(entry.name)?.hosts : null; return hosts ? { ...entry, hosts } : entry }),
    ...[...given].filter(([name]) => !secrets.some(entry => entry.name === name && entry.place.in === "given")).map(([name, { at, hosts }]): Entry => ({
      id: GIVEN + name, name, kind: "key", owner: { kind: "machine" }, purpose: "Given to this service by whoever runs the server.", place: { in: "given" }, hosts: hosts ?? [], factories: null, madeAt: at, valueAt: at, endsAt: null, value: null, signIn: null,
    })),
  ]
  /** Names that wait for a value. They are nobody's key, so one of the machine goes on being used until the value is there. */
  const prepared = (): Entry[] => secrets.filter(isPrepared)
  const entryOf = (id: Id): Entry => [...entries(), ...prepared()].find(entry => entry.id === id) ?? fail("There is no such secret in the vault.")
  const uses = new Map<Id, Use[]>()

  const places = createPlaces({
    now, items: around.items, ...(around.op === undefined ? {} : { op: around.op }), ...(around.waitMs === undefined ? {} : { waitMs: around.waitMs }),
    async hashicorp(place, asking) {
      const no = (_why: string, says: string): never => { throw new VaultFault(says) }
      const target = ways.targetOf(`${place.url.replace(/\/+$/, "")}/v1/${place.path.replace(/^\/+/, "")}`, no), token = secrets.find(entry => entry.name === place.token && entry.owner.kind === "machine")
      if (!token) throw new VaultFault(`The key ${place.token} for your vault server is not here.`)
      if (!token.hosts.includes(target.host)) throw new VaultFault(`${place.token} may not be sent to ${target.host}.`)
      const connection = await ways.find(target, no), value = await valueOf(token, asking)
      if (!value || !fitsHeader(value)) throw new VaultFault(`The key ${place.token} for your vault server cannot be used.`)
      const line = record.begin({ secret: token.name, owner: token.owner, factory: asking.factory, by: asking.by, role: asking.role, task: asking.task, attempt: asking.attempt, person: asking.person, host: target.host, how: "door" })
      const answer = await ways.send(connection, { method: "GET", headers: new Headers({ "x-vault-token": value, accept: "application/json" }), waitMs: around.waitMs ?? 10_000 }).catch(error => { record.end(line, "no_answer"); throw error })
      record.end(line, answer.status)
      if (answer.status !== 200) { await answer.body?.cancel(); throw new VaultFault(`Your vault server gave no value (${answer.status}).`) }
      const { data } = (await answer.json()) as { data?: Record<string, unknown> & { data?: Record<string, unknown>; metadata?: unknown } }
      // The second version of its store wraps the fields once more.
      return data?.metadata && data.data ? data.data[place.field] : data?.[place.field]
    },
  })

  /** The value to use now. */
  async function valueOf(entry: Entry, asking: Asking, refused?: string): Promise<string | null> {
    if (entry.kind === "sign_in") return signIn.token(entry.id, refused)
    if (entry.place.in === "file") {
      if (refused !== undefined) await ready()
      return secrets.find(item => item.id === entry.id)?.value ?? null
    }
    if (entry.place.in === "given") return given.get(entry.name)?.value ?? null
    try {
      const value = await places.read(entry.id, entry.place, asking, refused !== undefined)
      hider.know([value])
      return value
    } catch (error) { throw new RefusedError("closed", entry.name, `${entry.name} is ${PLACES[entry.place.in]}, and that cannot be read now. ${error instanceof PlaceClosed ? error.message : ""}`.trim()) }
  }

  const signIn = createSignIns({
    ways, now, entries,
    async keep({ name, owner, purpose, factories, hosts, endsAt }, kept, by, what) {
      await edit(list => {
        const at = now(), there = list.find(entry => entry.name === name && sameOwner(entry.owner, owner))
        if (there && there.kind !== "sign_in") fail(`There is a ${there.kind} called ${name} already. Choose another name, or remove it first.`)
        if (!there && what === "renewed") fail(`${name} is not there any more.`)
        const entry: Entry = there ? { ...there, valueAt: what === "signed_in" ? at : there.valueAt, ...(what === "signed_in" ? { purpose, factories, hosts } : {}) } : { id: newId(), name, kind: "sign_in", owner, purpose, place: { in: "file" }, hosts, factories, madeAt: at, valueAt: at, endsAt, value: null, signIn: null }
        return { list: [...list.filter(item => item !== there), { ...entry, signIn: kept }], line: { by, secret: name, owner, what, note: hosts.join(", ") }, result: undefined }
      })
    },
    async empty(id, by) {
      await edit(list => {
        const entry = list.find(item => item.id === id)
        if (!entry?.signIn) return fail("This is not a sign-in.")
        entry.signIn = { ...entry.signIn, access: "", refresh: null, endsAt: null }
        return { list, line: { by, secret: entry.name, owner: entry.owner, what: "signed_out", note: by === "service:vault" ? "The service no longer takes it." : "" }, result: undefined }
      })
    },
  })

  // ── The door ───────────────────────────────────────────────────────────────

  const door = createDoor({
    record, ways, ready, value: valueOf, ...(around.tunnel ? { tunnel: around.tunnel } : {}),
    allowed: (asking, host, how) => may(asking, host, uses.get(asking.factory) ?? [], as => nearest(entries(), asking.secret, asking, as), how, now()),
    hostsFor: asking => (uses.get(asking.factory) ?? []).filter(use => use.how === "door" && use.secret === asking.secret && sameUser(use.by, asking.by) && (use.roles === null || (asking.role !== null && use.roles.includes(asking.role)))).flatMap(use => use.hosts),
  })

  // ── What people see ────────────────────────────────────────────────────────

  function stateOf(entry: Entry): SecretState {
    if (entry.place.in === "given" && !given.has(entry.name)) return "missing"
    if (entry.kind === "sign_in") return !entry.signIn?.access || (!entry.signIn.refresh && (entry.signIn.endsAt ?? Infinity) <= now()) ? "sign_in_again" : refusedNow(entry) ? "refused" : "ready"
    if (entry.endsAt !== null && entry.endsAt <= now()) return "ended"
    if (places.closed(entry.id)) return "closed"
    return refusedNow(entry) ? "refused" : "ready"
  }
  const refusedNow = (entry: Entry): boolean => { const { said } = record.last(entry.name, entry.owner); return said?.result === 401 && said.at >= entry.valueAt }

  /** The rules that mean this secret, with the factory of each. One that is nearer for the same factory takes them over. */
  const usesOf = (entry: Entry, list: readonly Entry[]): { factory: Id; use: Use }[] => [...uses].flatMap(([factory, all]) => all.filter(use => {
    if (use.secret !== entry.name) return false
    // A part that belongs to no project works for all of them, so each project may have its own.
    const project = "project" in use.by ? use.by.project : entry.owner.kind === "project" ? entry.owner.project : null
    return nearest(list, entry.name, { factory, project, person: entry.owner.kind === "person" ? entry.owner.person : null }, use.as)?.id === entry.id
  }).map(use => ({ factory, use })))

  function whole(entry: Entry, list: readonly Entry[], factory: Id | null): Secret {
    const { value: _value, signIn: kept, ...rest } = entry, { used, refused } = record.last(entry.name, entry.owner)
    return {
      ...rest, state: stateOf(entry), uses: usesOf(entry, list).filter(item => factory === null || item.factory === factory).map(item => item.use), endsAt: kept ? (kept.refresh ? null : kept.endsAt) : entry.endsAt,
      lastUsed: used && { at: used.at, host: used.host ?? "", by: used.by }, lastRefused: refused && { at: refused.at, why: whyOf(refused) },
    }
  }
  function forViewer(secret: Secret, viewer: Viewer): Seen {
    const { id, name, owner, purpose, state, kind, uses: used, madeAt, valueAt, endsAt, lastUsed } = secret, least: Seen = { id, name, owner, purpose, state }
    if (owner.kind === "person") return owner.person === viewer.person ? secret : least
    if (viewer.role === "owner") return secret
    return viewer.role === "member" ? { ...least, kind, uses: used, madeAt, valueAt, endsAt, lastUsed } : least
  }

  function person(by: Principal): void {
    if (!by.startsWith("person:")) fail("Only a person can put a secret into the vault, change it or take it out.")
  }
  function machineOwner(by: Principal, what: string): void {
    if (options.machineOwner?.(by) !== true) fail(`Only the owner of this computer can ${what}.`)
  }
  /** What belongs to a person is touched by them alone. Taking it away is the one thing that others may do, for somebody who has left. */
  function theirs(owner: Owner, by: Principal): void {
    person(by)
    if (owner.kind === "person" && by !== owner.person) fail(`This belongs to ${owner.person.slice("person:".length)}. Only they can put it in, change it or try it.`)
  }

  const vault: Vault = {
    door,
    signIn: {
      begin: async start => { theirs(start.secret.owner, start.by); await ready(); if (!URL.canParse(start.server)) fail("That is not the address of a service."); checkNew({ ...start.secret, kind: "sign_in", place: { in: "file" }, hosts: [plainHost(new URL(start.server).hostname)], endsAt: null }); return signIn.begin(start) },
      finish: signIn.finish, look: signIn.look, cancel: signIn.cancel,
      signOut: async (id, by) => { person(by); await ready(); return signIn.signOut(id, by) },
    },

    see(viewer, factory) {
      look()
      const list = entries(), here = list.filter(entry => factory === null || servesFactory(entry, factory)).map(entry => forViewer(whole(entry, list, factory), viewer))
      const wanted = new Map<string, { factory: Id; name: string; uses: Use[] }>()
      for (const [of, all] of uses) if (factory === null || of === factory) for (const use of all) {
        const found = use.as === "person" ? list.some(entry => entry.name === use.secret && entry.owner.kind === "person" && servesFactory(entry, of)) : nearest(list, use.secret, { factory: of, project: "project" in use.by ? use.by.project : null, person: null }, "factory")
        if (found) continue
        const at = `${of}\n${use.secret}`, one = wanted.get(at) ?? { factory: of, name: use.secret, uses: [] }
        one.uses.push(use)
        wanted.set(at, one)
      }
      const waits = prepared().filter(entry => factory === null || servesFactory(entry, factory)).map(entry => {
        const at = "factory" in entry.owner ? `${entry.owner.factory}\n${entry.name}` : "", uses = wanted.get(at)?.uses ?? []
        wanted.delete(at)
        return forViewer({ ...whole(entry, list, factory), state: "missing", uses }, viewer)
      })
      return [...here, ...waits, ...[...wanted.values()].map(({ factory: of, name, uses: all }) => forViewer({
        id: MISSING + name, name, kind: "key", owner: { kind: "factory", factory: of }, purpose: `Asked for by ${joined(all.map(use => userSays(use.by)))}.`, place: { in: "file" }, hosts: [...new Set(all.flatMap(use => use.hosts))], factories: null, state: "missing", uses: all, madeAt: 0, valueAt: 0, endsAt: null, lastUsed: null, lastRefused: null,
      }, viewer))]
    },

    async add(secret, value, by) {
      theirs(secret.owner, by)
      const { place } = secret, clean = checkNew(secret)
      if (place.in === "given") fail("What systemd gives is there by itself.")
      if (place.in !== "file") machineOwner(by, `keep a value ${PLACES[place.in]}. Everybody else types the value in`)
      const kept = place.in === "file" ? checkValue(clean, value) : null
      if (place.in !== "file" && value !== null) fail("Give either the value or the place where it is, and not both.")
      if (kept !== null) hider.know(valuesOf({ kind: clean.kind, value: kept, signIn: null }))
      if (hider.hide(clean.purpose) !== clean.purpose) fail("The purpose has the value in it. Write only what it is for.")
      const entry: Entry = { ...clean, id: newId(), madeAt: now(), valueAt: now(), value: kept, signIn: null }
      await edit(list => {
        const there = list.find(item => item.name === entry.name && sameOwner(item.owner, entry.owner)), wide = there && isPrepared(there) ? entry.hosts.filter(host => !there.hosts.includes(host)) : []
        if (there && !isPrepared(there)) fail(`There is a secret called ${entry.name} already. Put a new value in with: daychain key:add ${entry.name}`)
        if (wide.length) fail(`${entry.name} was prepared to go only to ${joined(there!.hosts)}, and not to ${joined(wide)}. Change that first with: daychain secrets:change ${entry.name}`)
        return { list: [...list.filter(item => item !== there), entry], line: { by, secret: entry.name, owner: entry.owner, what: "added", note: [PLACES[place.in], ...entry.hosts].join(", ") }, result: undefined }
      })
      return whole(entry, entries(), null)
    },

    async prepare(secret, by) {
      if (!/^(person|program):./.test(by)) fail("Only a person, or a program that works for one, can prepare a secret.")
      if (!("factory" in secret.owner)) fail("Say for which factory it is.")
      await ready()
      const clean = checkNew({ ...secret, place: { in: "file" }, factories: null, endsAt: null })
      if (clean.kind === "sign_in") fail("A sign-in needs no preparing. Connect the service, and sign in there.")
      if (hider.hide(clean.purpose) !== clean.purpose) fail("The purpose has the value in it. Write only what it is for.")
      return edit(list => {
        const there = list.find(item => item.name === clean.name && sameOwner(item.owner, clean.owner)), waiting = list.filter(item => isPrepared(item) && item !== there && "factory" in item.owner && "factory" in clean.owner && item.owner.factory === clean.owner.factory)
        if (there && !isPrepared(there)) fail(`There is a secret called ${clean.name} already. What it is for and where it may go is changed with: daychain secrets:change ${clean.name}`)
        if (waiting.length >= MOST_PREPARED) fail(`${MOST_PREPARED} names wait for a value already. Put values in, or remove some.`)
        const entry: Entry = { ...clean, id: there?.id ?? newId(), madeAt: there?.madeAt ?? now(), valueAt: now(), value: null, signIn: null }
        return { list: [...list.filter(item => item !== there), entry], line: { by, secret: entry.name, owner: entry.owner, what: "prepared", note: entry.hosts.join(", ") }, result: entry }
      }).then(entry => ({ ...whole(entry, entries(), null), state: "missing" as const }))
    },

    async replace(id, value, by) {
      person(by)
      await ready()
      const entry = entryOf(id)
      theirs(entry.owner, by)
      if (isPrepared(entry)) fail(`${entry.name} has no value yet. Put one in with: daychain key:add ${entry.name}`)
      if (entry.place.in !== "file" || entry.kind === "sign_in") fail(entry.kind === "sign_in" ? `${entry.name} is a sign-in. Sign in again instead.` : `${entry.name} is ${PLACES[entry.place.in]}. Replace it there.`)
      const kept = checkValue(entry, value)
      hider.know(valuesOf({ ...entry, value: kept }))
      return edit(list => {
        const there = list.find(item => item.id === id) ?? fail("There is no such secret in the vault.")
        // The end belonged to the old value.
        Object.assign(there, { value: kept, valueAt: now(), endsAt: there.endsAt !== null && there.endsAt > now() ? there.endsAt : null })
        return { list, line: { by, secret: there.name, owner: there.owner, what: "replaced", note: "" }, result: there }
      }).then(there => whole(there, entries(), null))
    },

    async change(id, to, by) {
      person(by)
      await ready()
      theirs(entryOf(id).owner, by)
      if (to.hosts && entryOf(id).place.in === "given") {
        const { name } = entryOf(id)
        if (given.get(name)?.hosts) fail(`Where ${name} may go was said by whoever runs this server, in the file ${name}.hosts next to it. It is changed there.`)
        machineOwner(by, `say where ${name} may go, because it was given to this service by whoever runs the server`)
      }
      const entry = entryOf(id), wanted = Object.fromEntries((["purpose", "hosts", "factories", "endsAt"] as const).filter(field => to[field] !== undefined).map(field => [field, to[field]])), clean = checkNew({ ...entry, ...wanted })
      if (hider.hide(clean.purpose) !== clean.purpose) fail("The purpose has the value in it. Write only what it is for.")
      return edit(list => {
        const old = list.find(item => item.id === id), changed: Entry = { ...entry, ...old, id: old ? id : newId(), purpose: clean.purpose, hosts: clean.hosts, factories: clean.factories, endsAt: clean.endsAt }
        return { list: [...list.filter(item => item !== old), changed], line: { by, secret: changed.name, owner: changed.owner, what: "changed", note: Object.entries(wanted).map(([field, to]) => `${field}: ${Array.isArray(to) ? to.join(", ") : to}`).join("; ").slice(0, 500) }, result: changed }
      }).then(changed => ({ ...whole(changed, entries(), null), ...(isPrepared(changed) ? { state: "missing" as const } : {}) }))
    },

    stops(id) {
      look()
      const list = entries(), entry = entryOf(id), left = list.filter(item => item.id !== id)
      return usesOf(entry, list).map(({ factory, use }) => {
        const who = userSays(use.by), other = nearest(left, entry.name, { factory, project: "project" in use.by ? use.by.project : null, person: entry.owner.kind === "person" ? entry.owner.person : null }, use.as)
        const says = other ? `${who} uses the ${entry.name} of the ${other.owner.kind} from then on` : `${who} stops${use.hosts.length ? ` and no longer reaches ${joined(use.hosts)}` : ""}`
        return `${says[0]!.toUpperCase()}${says.slice(1)}.`
      })
    },

    async remove(id, by) {
      person(by)
      await ready()
      const entry = entryOf(id), kept = entry.signIn
      if (entry.place.in === "given" && given.has(entry.name)) fail(`${entry.name} was given to this service by whoever runs the server. It can only be taken away there.`)
      if (kept?.access) await signIn.signOut(id, by)
      await edit(list => ({ list: list.filter(item => item.id !== id), line: { by, secret: entry.name, owner: entry.owner, what: "removed", note: "" }, result: undefined }))
      places.drop(id)
      if (isPrepared(entry)) return { says: [`${entry.name} is not waited for any more. It had no value.`] }
      const at = entry.hosts.length ? ` at ${joined(entry.hosts)}` : ""
      if (entry.place.in !== "file") return { says: [`${entry.name} is not used here any more.`, `The value is still ${PLACES[entry.place.in]}. Daychain changed nothing there.`] }
      return { says: [`${entry.name} is gone from this machine.`, entry.kind === "sign_in" ? `Daychain also told the service. To be sure, look at the list of connected apps${at}.` : `It still works${at} until you end it there. Open the page where you made it and delete it.`] }
    },

    allow(factory, list) {
      // First nothing is allowed. A list with a mistake in it leaves it at that.
      uses.delete(factory)
      const checked = checkUses(list)
      if (checked.length) uses.set(factory, checked)
    },

    async check(id, by, small) {
      person(by)
      await ready()
      theirs(entryOf(id).owner, by)
      const entry = entryOf(id)
      if (isPrepared(entry)) return { state: "missing", says: `${entry.name} has no value yet.` }
      const who = by as `person:${string}`, asking: Asking = { factory: "factory" in entry.owner ? entry.owner.factory : entry.factories?.[0] ?? "", project: null, secret: entry.name, by: { kind: "person", person: who }, role: null, task: null, attempt: null, person: who }
      const tell = (says: string): { state: SecretState; says: string } => ({ state: stateOf(entryOf(id)), says })
      if (stateOf(entry) === "missing" || stateOf(entry) === "ended") return tell(stateOf(entry) === "ended" ? `${entry.name} has ended. Put a new value in.` : `${entry.name} has no value.`)
      places.drop(id)
      let value: string | null
      try { value = await valueOf(entry, asking) } catch (error) {
        if (error instanceof RefusedError || error instanceof NoAnswer || error instanceof VaultFault) return tell(error.message)
        throw error
      }
      if (!value) return tell(`${entry.name} has no value.`)
      if (!small) return tell("The value is there and can be read. It was not tried at the service.")
      const no = (_why: string, says: string): never => fail(says), target = ways.targetOf(small.url, no)
      if (!entry.hosts.includes(target.host)) fail(`${entry.name} may not be sent to ${target.host}.`)
      const connection = await ways.find(target, no), headers = new Headers({ accept: "application/json", ...(small.body === undefined ? {} : { "content-type": "application/json" }) })
      if (!fitsHeader(value)) return tell(`${entry.name} has a line break or another unusual character in it, so it cannot stand in a request.`)
      putInto(headers, checkPut(small.put), value)
      const line = record.begin({ secret: entry.name, owner: entry.owner, factory: asking.factory, by: asking.by, role: null, task: null, attempt: null, person: who, host: target.host, how: "door" })
      try {
        const { status, body } = await ways.send(connection, { method: small.method, headers, body: small.body ?? null, waitMs: 20_000 })
        await body?.cancel()
        record.end(line, status)
        return tell(status < 300 ? `${target.host} takes it.` : status === 401 ? `${target.host} does not know this key. Put a new one in.` : status === 403 ? `${target.host} knows the key and does not allow this with it. Look at what the key may do.` : status === 429 ? `${target.host} is asked too often now. Try again later.` : `${target.host} answered ${status}, which says nothing about the key.`)
      } catch (error) {
        record.end(line, "no_answer")
        if (error instanceof NoAnswer) return tell(error.message)
        throw error
      }
    },

    hide(text) { if (!closed) look(); return hider.hide(text) },
    record: ask => record.lines(ask),
    status() {
      look()
      const says = state === "wrong_key" ? "The key of this vault does not open it. That happens when the file comes from another machine or from a backup. Put the values in again; the old file is kept." : protection[keyPlace.kind]
      return { key: keyPlace.kind, state, secrets: entries().length, says }
    },

    newKey: () => inTurn(async () => {
      await ready()
      if (state === "wrong_key") fail("The key of this vault does not open it, so it cannot be changed.")
      if (!key) { key = await makeKey(); return }
      const old = key, made = newKeyBytes(), was = mark(), again = (): Buffer => seal(open(bytesOf(file) ?? seal(EMPTY, old), old) ?? fail("Another program changed the vault at the same moment. Try it again."), made)
      // First the file for the new key beside the old one, then the key, then the file in its place. Wherever this stops, one of the two files opens.
      writeWhole(next, again())
      try {
        await keyPlace.write(made, old)
        record.changing(() => {
          if (mark() !== was) writeWhole(next, again())
          renameSync(next, file)
          return { line: null, undo() {}, result: undefined }
        })
      } catch (error) {
        const there = bytesOf(file)
        if (!there || !open(there, made)) {
          const stored = await keyPlace.read().catch(() => null)
          if (stored && Buffer.compare(stored, made) === 0) await keyPlace.write(old, made)
          rmSync(next, { force: true })
          throw error
        }
      }
      key = made
      look()
    }),

    close() {
      if (closed) return
      signIn.close()
      places.drop()
      record.close()
      hider.forget()
      closed = true
      secrets = []
      key = null
      given.clear()
      uses.clear()
    },
  }

  try {
    await ready()
    if (vault.status().state === "open") rmSync(next, { force: true })
  } catch (error) { record.close(); throw error }
  // Values from other places are let go of after five minutes, also when nobody asks for them any more.
  const tidy = setInterval(() => (closed ? clearInterval(tidy) : places.tidy()), 60_000)
  tidy.unref()
  return vault
}

// ── Small things ─────────────────────────────────────────────────────────────

const fail: (says: string) => never = says => { throw new VaultFault(says) }
/** A name with its hosts and without a value. A sign-in and a value elsewhere have none in this field either, and are something else. */
const isPrepared = (entry: Pick<Entry, "kind" | "place" | "value">): boolean => entry.place.in === "file" && entry.kind !== "sign_in" && entry.value === null
const newId = (): Id => `sec_${randomBytes(6).toString("hex")}`
const sameOwner = (a: Owner, b: Owner): boolean => Bun.deepEquals(a, b)
const joined = (items: string[]): string => { const all = [...new Set(items)]; return all.length < 2 ? all[0] ?? "" : `${all.slice(0, -1).join(", ")} and ${all.at(-1)}` }
const whyOf = ({ result }: UseLine): string => (typeof result === "number" ? `The service said no (${result}).` : ({ no_rule: "Nobody has agreed to this use.", wrong_role: "It was not for this agent.", wrong_host: "It may not go to that host.", not_encrypted: "The address was not encrypted.", not_public: "The address was not a public one.", missing: "There was no value.", sign_in_again: "The sign-in has ended.", ended: "It has ended.", closed: "Its place could not be read.", no_person: "Nobody had asked for it." } as Record<string, string>)[result] ?? "It was not sent.")

/** Every value that must not be seen, of one secret. */
function valuesOf({ kind, value, signIn }: Pick<Entry, "kind" | "value" | "signIn">): string[] {
  const kept: (string | null | undefined)[] = [kind === "client" && value ? clientOf(value).secret : value, signIn?.access, signIn?.refresh, signIn?.client.secret]
  return kept.filter((item): item is string => Boolean(item))
}

function checkNew<T extends NewSecret>(secret: T): T {
  const { name, kind, owner, purpose, place, factories, endsAt } = secret, hosts = [...new Set(secret.hosts.map(plainHost))]
  if (!isName(name)) fail("The name of a secret has only letters, digits and underscores, for example LINEAR. Never put the secret itself there.")
  if (!purpose.trim() || purpose.length > 300 || /\p{Cc}/u.test(purpose)) fail("Say in one line what it is for, in at most 300 characters.")
  for (const host of hosts) if (!isHost(host)) fail(`"${host}" is not the exact name of a host, such as api.linear.app.`)
  if (!hosts.length && kind !== "password" && place.in !== "given") fail("Say to which hosts it may go, for example api.linear.app. It is never sent anywhere else.")
  if ("factory" in owner) { if (factories !== null) fail("A secret of one factory is only for that factory.") }
  else if (factories === null && place.in !== "given") fail("Say which factories may use it.")
  if (owner.kind === "person" && !/^person:.+/.test(owner.person)) fail("Say whose it is.")
  if (endsAt !== null && !(Number.isSafeInteger(endsAt) && endsAt > 0)) fail("That is not a date.")
  if (place.in === "given" && owner.kind !== "machine") fail("What systemd gives belongs to the machine.")
  if (place.in === "1password" && !/^op:\/\/[^\p{Cc}]+\/[^\p{Cc}]+\/[^\p{Cc}]+$/u.test(place.ref)) fail("An address in 1Password looks like op://vault/item/field.")
  if (place.in === "keychain" && (!place.service || !place.account)) fail("Name the service and the account of the item in the Keychain.")
  if (place.in === "hashicorp" && (!URL.canParse(place.url) || !place.path || !place.field || !isName(place.token) || new URL(place.url).username)) fail("Name the address, the path, the field and the name of the key for your vault server.")
  if (place.in === "command" && (!Array.isArray(place.command) || !place.command.length || !place.command.every(word => typeof word === "string" && !word.includes("\0")) || !place.command[0])) fail("Give the command as a list of words.")
  if ((kind === "sign_in" || kind === "client") && place.in !== "file") fail("This kind is always kept in the vault itself.")
  return { ...secret, hosts, purpose: purpose.trim() }
}

function checkValue({ kind }: Pick<NewSecret, "kind">, given: string | null): string {
  if (given === null) return fail("There is no value.")
  // A key is often copied together with a space or a line break.
  const value = kind === "password" ? given : given.trim()
  if (kind === "client") { const { id, secret } = clientOf(value); if (!id || secret.length < LEAST) fail(`Give the name of the app on the first line and its secret on the second. The secret needs at least ${LEAST} characters.`) }
  if (value.length < LEAST) fail(`This is shorter than ${LEAST} characters, so it could not be hidden when it shows up in a text. Nothing was stored.`)
  if (Buffer.byteLength(value) > MOST || value.includes("\0")) fail("This cannot be stored: it is longer than 64 KB, or it is not text.")
  if (kind === "key" && !fitsHeader(value)) fail("A key is one line of ordinary characters. For anything else, such as a private key, choose the kind password.")
  return value
}

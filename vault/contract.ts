// The vault's shared definitions: what a secret is, who may use it, and how a
// value is used without anybody seeing it. The vault is part of the service on
// this machine. The engine, the connectors, the command and the app build against
// this file. Types only. docs/extend.md says why.
//
// The rule that shapes the rest: a value goes in and never comes out. There is no
// call that returns one, with one exception that names itself: hand(). Everything
// else gives a request to the door, and the door writes the value into it.

import type { Duplex } from "node:stream"
import type { Id, Millis, Principal, Role } from "../engine/src/contract"

export type { Id, Millis, Principal, Role }

// ── A secret ─────────────────────────────────────────────────────────────────

/** ^[A-Za-z_][A-Za-z0-9_]{0,127}$, the same as in the files of a factory. Files hold this name and never a value. */
export type SecretName = string

/**
 * Whose it is. The same name may exist for several owners. A factory gets the nearest one: that of the project, then
 * of the factory, then of the machine. That of a person is never taken by itself: a connector has to say `as: "person"`.
 */
export type Owner =
  | { kind: "machine" }
  | { kind: "factory"; factory: Id }
  | { kind: "project"; factory: Id; /** As in ResolvedProject.id. */ project: string }
  | { kind: "person"; person: `person:${string}` }

/**
 * - key: one text that goes along with a request.
 * - password: one text for something that is not reached over HTTPS, such as a database. The door cannot add it, so it is always handed over.
 * - sign_in: what a service gave after somebody signed in. The vault renews it by itself.
 * - client: name and secret of an app of your own that a service asks for before anybody can sign in. The value is two lines:
 *   the name, then the secret.
 */
export type SecretKind = "key" | "password" | "sign_in" | "client"

/** Where the value is. Only `file` is written by Daychain. The others are read when they are needed and never copied into the file. */
export type Place =
  | { in: "file" }
  /**
   * Given to the service by systemd as secrets_<NAME>. Set by whoever runs the server, so it wins over the file. A second file
   * secrets_<NAME>.hosts says to which hosts it may go: names, with spaces, commas or lines between them.
   */
  | { in: "given" }
  /** An item that is in the Keychain of this Mac already. macOS asks the person once. */
  | { in: "keychain"; service: string; account: string }
  /** Read with the `op` command of 1Password. */
  | { in: "1password"; ref: `op://${string}` }
  /** HashiCorp Vault or OpenBao, by address. `token` is a secret of its own, on this machine. */
  | { in: "hashicorp"; url: string; path: string; field: string; token: SecretName }
  /** The first line that a program prints. A list of words, never through a shell. */
  | { in: "command"; command: string[] }

/**
 * - ready
 * - missing: the name is asked for and nobody has given a value.
 * - sign_in_again: the service no longer takes the sign-in. Normal, some end after 14 days.
 * - ended: its own date has passed.
 * - refused: the service said no the last time it was used.
 * - closed: its place cannot be read now, for example because 1Password is locked.
 */
export type SecretState = "ready" | "missing" | "sign_in_again" | "ended" | "refused" | "closed"

/** All that anybody ever sees of a secret. */
export type Secret = {
  id: Id
  name: SecretName
  kind: SecretKind
  owner: Owner
  /** One sentence for people: what it is for. */
  purpose: string
  place: Place
  /**
   * The outer limit, set by whoever gave the value: it never goes to another host, whatever a factory approves later.
   * Empty only for a password, and for what systemd gave without a list. Such a value goes to no host through the door or a
   * connector. Only a model program that needs the key of its provider and the computer in which the product is tried still get
   * it, because an owner approved its name and the address there.
   */
  hosts: string[]
  /** For one of the machine or of a person: the factories that may use it at all. Null for one of a factory or project. */
  factories: Id[] | null
  state: SecretState
  /** The current rules that name it, so that a person sees what stops when it goes. */
  uses: Use[]
  madeAt: Millis
  /** When this value was put in. The age that is shown counts from here. */
  valueAt: Millis
  /** When the service says it ends, or the date a person wrote. Null when nobody knows. */
  endsAt: Millis | null
  lastUsed: { at: Millis; host: string; by: User } | null
  lastRefused: { at: Millis; why: string } | null
}

/** What `see()` gives: what a member or viewer does not see is not in it. */
export type Seen = Pick<Secret, "id" | "name" | "owner" | "purpose" | "state"> & Partial<Secret>

export type NewSecret = Pick<Secret, "name" | "kind" | "owner" | "purpose" | "place" | "hosts" | "factories" | "endsAt">

/**
 * What a second person sees. The service knows the role; the vault does the leaving out, so that it is done in one place.
 * - viewer: name, purpose, owner and state.
 * - member: also uses, dates and the last use.
 * - owner: also place, hosts and the record.
 * The secret of another person is one line for everybody else: whose it is, for what, and its state. Nobody sees a value.
 */
export type Viewer = { person: `person:${string}`; role: "owner" | "member" | "viewer" }

// ── Who may use it ───────────────────────────────────────────────────────────

/** What uses a secret. */
export type User =
  | { kind: "connector"; name: string }
  | { kind: "provider"; name: string }
  /** The sealed computer in which the product of a project is tried. */
  | { kind: "computer"; project: string }
  /** The git host of a project, for reading, pushing and publishing. */
  | { kind: "forge"; project: string }
  /** The owner, who tries whether a key works. Only in the record, never in a rule. */
  | { kind: "person"; person: `person:${string}` }

/**
 * One rule: this secret, by this user, for these hosts. The service makes them from the approved copy of a factory that
 * is in force, and hands them over as a whole with allow(). The vault reads no files of a factory. So what the owner
 * approved is the only source, and no second list of rules can say something else.
 */
export type Use = {
  secret: SecretName
  by: User
  /**
   * - door: the value is written into the request on its way out. The program and the model never have it.
   * - handed: the program gets the value itself. Weaker, and shown to the owner in these words.
   */
  how: "door" | "handed"
  /** Exact names, no wildcards. Empty only for `handed` without an address. */
  hosts: string[]
  /** Where in the request it goes. Null for `handed`. */
  put: Put | null
  /** Agents for whom it may be used. Null when no agent is involved, as for a provider. */
  roles: Role[] | null
  /** Use the secret of the person who gave the goal or said yes to the call, and not that of the factory. */
  as: "factory" | "person"
}

/** Never in the address of a request: addresses end up in the logs of others. */
export type Put =
  /** For example { header: "authorization", before: "Bearer " }. */
  | { header: string; before: string }
  /** Name and value as HTTP Basic sign-in. */
  | { basic: string }

/** For what a secret is asked, now. The caller is Daychain's own code. Nothing in it comes from the text of a model. */
export type Asking = {
  factory: Id
  project: string | null
  secret: SecretName
  by: User
  role: Role | null
  task: Id | null
  attempt: number | null
  /** The person who gave the goal or confirmed this call. */
  person: `person:${string}` | null
}

// ── The door ─────────────────────────────────────────────────────────────────

/**
 * Before the value is added, in this order: a rule exists for exactly this user, role and host; the host is inside
 * Secret.hosts; the address is https and leads to a public address, or stands in `inside` of the options; the use is
 * written in the record. If any of these fails, nothing is sent. A redirect is given back and never followed.
 */
export interface Door {
  /** For a request that Daychain's own process makes, for example the MCP client. The header named in `put` is always overwritten. */
  send(asking: Asking, request: Request): Promise<Response>
  /**
   * For a connector that runs in a sealed container. It has the shape of serveOutgoing() in engine/src/computer/egress.ts.
   * The program inside speaks plain HTTP to the door, which checks the host, adds the value and speaks HTTPS to the outside.
   * `hosts` may be reached without a secret too, as today.
   */
  serve(client: Duplex, asking: Asking, hosts: ReadonlySet<string>): Promise<void>
  /**
   * The value itself, for a use that says `handed`. Three callers, and no more without a change of docs/extend.md:
   * a model program that needs the key of its provider, the computer in which the product is tried, and a connector whose
   * program cannot work through the door. The caller must not write it down.
   */
  hand(asking: Asking): Promise<string>
}

/** Thrown by the door. `says` is for people, and goes to the model as the answer of the tool. It holds no value. */
export type Refused = {
  why: "no_rule" | "wrong_role" | "wrong_host" | "not_encrypted" | "not_public" | "missing" | "sign_in_again" | "ended" | "closed" | "no_person" | "not_recorded"
  secret: SecretName
  says: string
}

// ── The record of use ────────────────────────────────────────────────────────

/** One line for every use, refused ones included. Only added to, never changed. No value, no address after the host, no body. */
export type UseLine = {
  id: number
  at: Millis
  secret: SecretName
  owner: Owner
  factory: Id
  by: User
  role: Role | null
  task: Id | null
  attempt: number | null
  person: `person:${string}` | null
  host: string | null
  how: "door" | "handed"
  /** The status the other side gave, or why nothing was sent. */
  result: number | Refused["why"] | "handed" | "no_answer"
}

/** One line for everything that is done to a secret by a person. */
export type ChangeLine = { id: number; at: Millis; by: Principal; secret: SecretName; owner: Owner; what: "prepared" | "added" | "replaced" | "changed" | "removed" | "signed_in" | "signed_out" | "renewed"; note: string }

// ── Signing in to a service ──────────────────────────────────────────────────
// The whole of it is in the vault, so a token is never anywhere else. OAuth 2.1
// with PKCE, `resource` in both requests, `iss` checked, and the data of our
// client kept per issuer.

/**
 * - browser: a browser on this machine comes back to a port of 127.0.0.1 that is open until then.
 * - code: a short code that is typed in on another device. Only where the service offers it.
 * - paste: the browser is elsewhere. It ends at an address that does not open, and the person pastes that address back.
 *   This works with every service, and a server needs no open port for it.
 */
export type SignInWay = "browser" | "code" | "paste"

/** How the service knows who asks. Tried in this order, unless the catalogue says otherwise. */
export type Client =
  /** An app that the owner made at the service. */
  | { kind: "own"; secret: SecretName }
  /** A public address that describes Daychain. Needs that address to exist: open question 1 in docs/extend.md. */
  | { kind: "described"; url: string }
  /** The service hands out a name when it is asked. */
  | { kind: "registered" }

export type SignInStart = {
  secret: Pick<NewSecret, "name" | "owner" | "purpose" | "factories">
  /** The address of the connector. It says itself where to sign in. */
  server: string
  way: SignInWay
  client: Client | null
  /** What may be done with it, in the words of the service. The least that the catalogue names. Null: what the service proposes, which is shown. */
  scopes: string[] | null
  by: `person:${string}`
}

export type SignIn = {
  id: Id
  secret: SecretName
  state: "waiting" | "done" | "failed" | "cancelled"
  /** Opened by the person. The host in it is shown first, so that nobody signs in at the wrong place. */
  open: string
  host: string
  /** For the way "code". */
  code: string | null
  scopes: string[]
  until: Millis
  /** What went wrong and what to do, in one sentence each. */
  says: string
}

export interface SignIns {
  begin(start: SignInStart): Promise<SignIn>
  /** For the way "paste": the address the browser ended at. */
  finish(id: Id, address: string): Promise<SignIn>
  look(id: Id): SignIn | null
  cancel(id: Id): void
  /** Also takes it back at the service, where the service offers that. */
  signOut(secret: Id, by: Principal): Promise<void>
}

// ── The vault ────────────────────────────────────────────────────────────────

/** Where the one key of the file is. The only place that has to know the machine it runs on. */
export interface KeyPlace {
  /**
   * - keychain: one item that only the signed program of Daychain may read.
   * - systemd: a credential that systemd hands to this one service.
   * - private_file: a file that only this user may read, next to the vault. For a program that is not signed. Whoever can read the
   *   files of this user can read the secrets then, and the settings page says so.
   */
  readonly kind: "keychain" | "systemd" | "private_file"
  /** 32 bytes. Null when there is none yet. */
  read(): Promise<Uint8Array | null>
  /**
   * Refuses where the key is given from outside, as with systemd, and when another key is there than `instead`, so that two
   * programs that start at the same moment do not take each other's key away.
   */
  write(key: Uint8Array, instead?: Uint8Array): Promise<void>
  /** The key from before, while it is being changed from outside or moves to a better place. The file is then written again with the present one. */
  old?(): Promise<Uint8Array | null>
  /** Called once the file no longer needs the old key. */
  dropOld?(): Promise<void>
}

export type VaultOptions = {
  /** Holds vault.sealed and vault-record.db. Mode 0700. */
  folder: string
  key: KeyPlace
  /** Holds secrets_<NAME> files. $CREDENTIALS_DIRECTORY on Linux, null elsewhere. */
  given: string | null
  /**
   * Whether this person owns the computer that the service runs on. Only they may name a place outside the vault, because reading
   * one starts a program there or uses their own Keychain or vault, and only they may say where a key goes that systemd gave
   * without a list of hosts. Left out: nobody may.
   */
  machineOwner?: ((by: Principal) => boolean) | undefined
  /**
   * Hosts in a private network that the owner of the machine has opened, for example for an own Grafana. Never set from a factory's files.
   * "grafana.house.example", with a port "grafana.house.example:3000", and for a service on this very machine "http://127.0.0.1:3000".
   * Without encryption only there, because nothing goes over a wire.
   */
  inside: string[]
  now?: () => Millis
}

export interface Vault {
  readonly door: Door
  readonly signIn: SignIns

  /** Names that a rule asks for and that have no value are in the list too, as "missing". */
  see(viewer: Viewer, factory: Id | null): Seen[]
  /**
   * `value` is null when the place is not the file. Refuses a value of fewer than 8 characters, because it could not be hidden in output.
   * Only a person may add, replace, change, check or remove, and what belongs to a person is touched by them alone; others may only
   * remove it. Which role may do it at all is known to the service, which asks first. A place outside the vault is taken only from the
   * owner of the machine (`machineOwner` of the options). The service must not ask that for a web page or an outside agent.
   */
  add(secret: NewSecret, value: string | null, by: Principal): Promise<Secret>
  /**
   * Writes down that a secret is needed, before any file names it: what for, and the only hosts it may ever go to. It stands in see() as "missing"
   * and is used by nothing. add() then takes a value for these hosts and no others. A program may do this for a person, because it gives nothing.
   */
  prepare(secret: Pick<NewSecret, "name" | "kind" | "owner" | "purpose" | "hosts">, by: Principal): Promise<Secret>
  /** Name, rules and hosts stay. The next request uses the new value. The old one is written over in the file. */
  replace(id: Id, value: string, by: Principal): Promise<Secret>
  /** The hosts of a key that systemd gave are changed where it was given, or by the owner of the machine when nothing is said there. */
  change(id: Id, to: Partial<Pick<Secret, "purpose" | "hosts" | "factories" | "endsAt">>, by: Principal): Promise<Secret>
  /** What would stop, in plain words, one line each. Shown before remove(). */
  stops(id: Id): string[]
  /** Takes the value away here. For a key it also says where to end it at the service, because only that makes it worthless. */
  remove(id: Id, by: Principal): Promise<{ says: string[] }>

  /** Replaces every rule of this factory. An empty list when it is stopped or removed: then none of its secrets can be used. */
  allow(factory: Id, uses: Use[]): void
  /** Tries it once with the smallest request the catalogue names (EntrySignIn.check in extend/contract.ts), and says what came back. Without one it only looks whether the value can be read. */
  check(id: Id, by: Principal, small?: SmallRequest): Promise<{ state: SecretState; says: string }>

  /** Replaces every value that the vault knows in a text, in all the ways it is commonly written. For answers, logs and errors. */
  hide(text: string): string
  record(ask: { secret?: SecretName; factory?: Id; task?: Id; before?: number; limit: number }): { uses: UseLine[]; changes: ChangeLine[] }
  status(): VaultStatus
  /** Writes the file again with a new key. After somebody had the old one. */
  newKey(): Promise<void>
  close(): void
}

export type SmallRequest = { method: "GET" | "POST"; url: string; body?: string; put: Put }

export type VaultStatus = {
  key: KeyPlace["kind"]
  /** "new" when there was neither a file nor a key. "wrong_key" after a restore on another machine: names are readable from the factory, values have to be typed again. */
  state: "open" | "new" | "wrong_key"
  secrets: number
  /** One sentence on how well it is protected here. */
  says: string
}

/** vault/src/index.ts exports this as openVault. */
export type OpenVault = (options: VaultOptions) => Promise<Vault>

// ── The file ─────────────────────────────────────────────────────────────────

/**
 * vault.sealed, mode 0600: 8 bytes "DCVAULT1", 12 random bytes, the content encrypted as a whole with AES-256-GCM, and
 * 16 bytes that show it was not changed. Written new each time and moved into place. Names are inside as well, so a
 * copy of the file tells nothing. A backup takes the file and never its key.
 */
export type SealedContent = {
  version: 1
  secrets: (Omit<Secret, "state" | "uses" | "lastUsed" | "lastRefused"> & {
    /** Null when the place is not the file. */
    value: string | null
    signIn: Kept | null
  })[]
}

/** What is kept of a sign-in. Never leaves the file. */
export type Kept = {
  issuer: string
  /** The address the token is for. It is sent nowhere else. */
  resource: string
  client: { id: string; secret: string | null; kind: Client["kind"] }
  access: string
  refresh: string | null
  scopes: string[]
  endsAt: Millis | null
}

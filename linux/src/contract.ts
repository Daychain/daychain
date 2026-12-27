// The server: where things are, how the app starts the bridge over ssh, what goes through that pipe, and what the server commands print.
// This is the only definition. shell/connect/contract/client-contract.ts passes it on to the app, and its check writes
// examples of it into vectors.json, against which the bridge here and the app's native layer are both tested.

import type { Millis } from "../../server/src/protocol"
import type { FactoryKey, HoldReason, Invite, Trouble } from "../../shell/connect/contract/client-contract"

// ── Places on the server ─────────────────────────────────────────────────────

/** Fixed, so nothing on the server's search path can take its place. */
export const SERVER_COMMAND = "/opt/daychain/bin/daychain"
/** The short name of a factory on a server: also part of its user, folders and service. The app takes no other name from a server's list. */
export const FACTORY_NAME = /^[a-z][a-z0-9-]{0,20}$/
/** The door on a server: 0660, in a folder with 0750 that belongs to the factory's user and to the group its logins are in. */
export const serverDoor = (short: string): string => `/run/daychain/${short}/door.sock`
/**
 * What any login on the server may know, so that the bridge can answer --list without reaching a door: root's file with mode 0644, in a
 * folder that every login may enter. The name is that of the settings. A name that was changed in the app comes here with the next setup, update or restore.
 */
export const serverCard = (short: string): string => `/etc/daychain/${short}/card.json`
export type ServerCard = { v: 1; short: string; name: string; updating: boolean }

/** Where everything of one factory lies. `root` is "/" on a server; only tests give another. `server:install` makes all of it. */
export const places = (short: string, root = "/") => {
  const at = (path: string) => (root === "/" ? path : root + path)
  return {
    /** The one program, for the bridge and the administrator: a file of its own, root's, 0755. An older version never takes the place of a newer one. */
    command: at(SERVER_COMMAND),
    /** A link to it, where a shell and sudo look for commands. Nothing of ours relies on it. */
    onPath: at("/usr/local/bin/daychain"),
    /** versions/<version>/daychain, and `current`, a link to "versions/<version>". Root's, 0755. The service runs `current/daychain serve`. */
    program: at(`/opt/daychain/${short}`),
    /** card.json, and secrets/ (0700), which systemd hands to this service only. The folder is root's, with the group of the factory: whoever is in that group may reach the door. */
    settings: at(`/etc/daychain/${short}`),
    card: at(serverCard(short)),
    /** The key of its vault, which only systemd can open, and the file that hands it to this one service. Neither is in a backup. A factory from before has neither. */
    vaultKey: at(`/etc/daychain/${short}/vault.key.cred`),
    keyDropIn: at(`/etc/systemd/system/daychaind@${short}.service.d/vault-key.conf`),
    /** `live`, a link to the present data ("data-1"), which is DAYCHAIN_HOME, and home/, which is HOME. The factory's user's, 0700. */
    data: at(`/var/lib/daychain/${short}`),
    /** Root's, 0700: what was chosen at setup (install.json), what a command keeps while it is not finished (update.json), the way back from the last update (way-back.json) and command.lock. */
    admin: at(`/var/lib/daychain-admin/${short}`),
    /** Root's, 0700: one folder for each backup. */
    backups: at(`/var/backups/daychain/${short}`),
    /** Made by systemd at each start of the service, gone when it is stopped: door.sock and admin.sock. */
    run: at(`/run/daychain/${short}`),
    /** The factory's user, and a group of the same name in which its logins are. */
    user: `daychain-${short}`,
    service: `daychaind@${short}.service`,
  }
}
export type Places = ReturnType<typeof places>

// ── What the server commands ask the running service ─────────────────────────

/**
 * The administrator's socket: 0600 beside the door, so that only root and the factory's own user get in. HTTP with `Host: localhost`, JSON both ways,
 * errors as ErrorBody, no sign-in. These calls exist nowhere else, not on the door and not on a port. linux/README.md says what each has to do.
 */
export const adminSocket = (short: string): string => `/run/daychain/${short}/admin.sock`
export type AdminCalls = {
  /** Answers as soon as the service can read its record. */
  "GET /admin/state": { asks: null; gives: AdminState }
  /**
   * Starts nothing new, waits until no step runs, and ends with 0, after which systemd starts the service again: with its settings and secrets read anew.
   * Not a hold and not on record: whoever asked may go away. Answers at once. A new `run` in the state tells that it has happened.
   */
  "POST /admin/restart": { asks: null; gives: AdminState }
  /** Makes the first owner. When there is an owner already, it makes nobody and gives the one who came first. */
  "POST /admin/first-owner": { asks: { name: string }; gives: AdminPerson }
  /** A code that works once, for 15 minutes. Written to the audit log as made on the server. */
  "POST /admin/invites": { asks: { for: Invite["for"] }; gives: { code: string; ends: Millis; person: string } }
}
/**
 * Holds that a server command puts on: an empty file of this name in `holds/` in the data folder, so that it also works while the service is down.
 * "update" is set and released by server:update alone. "restored" is set when older data came back, by server:restore or server:update --back, and lifted by an owner in the app.
 */
export type HoldForWork = Extract<HoldReason, "update" | "restored">
export type AdminPerson = { id: string; name: string }
export type AdminState = {
  key: FactoryKey
  name: string
  version: string
  /** Changes at every start of the service, as in the live stream's hello. */
  run: string
  /** The engine answers too. */
  ready: boolean
  /** Steps that run at this moment. With a hold and 0 here, stopping the service loses no work. */
  working: number
  /** Open decisions, for whomever. */
  waiting: number
  holds: HoldReason[]
  trouble: Trouble | null
  /** Those who are still here, the first one first. */
  owners: AdminPerson[]
}

// ── Starting the bridge ──────────────────────────────────────────────────────

/**
 * The options the app gives to /usr/bin/ssh. Never through a shell on this computer, and with only HOME, USER, LOGNAME, PATH,
 * SSH_AUTH_SOCK and TMPDIR in its environment. `known` is the app's own file of server keys.
 *
 * What these words do not reach, tried with ssh 10.6:
 * - A jump host. ssh starts a second ssh for it with the person's settings and none of ours, so that server's key is checked the way they
 *   set it. It can only cut the line: the key of the factory's server is still checked end to end. When it fails, ours says
 *   "Connection closed by UNKNOWN port 65535": that is "between-refused".
 * - A ProxyCommand of the person's own. It runs. It is the road they chose, and step "target" shows that there is one.
 */
export const sshWords = (known: string): string[] => [
  "-T",
  ...[
    // First: an ssh that does not know one of the words after it would end there.
    "IgnoreUnknown=*",
    "BatchMode=yes",
    "StrictHostKeyChecking=yes",
    // ssh splits this one at spaces and fills in "%" words. The app's folder is in "Application Support".
    `UserKnownHostsFile="${known.replaceAll("%", "%%")}"`,
    // Without these two, a key from the person's or the machine's own settings passes without being compared here.
    "GlobalKnownHostsFile=/dev/null",
    "KnownHostsCommand=none",
    // "yes" lets every key pass on 127.0.0.1, which is where a tunnel to a server ends.
    "NoHostAuthenticationForLocalhost=no",
    // The same, when a command of the person's own makes the connection.
    "NoHostAuthenticationForProxyCommand=no",
    // With "yes" ssh writes addresses in the app's list of keys by itself, and nothing here takes them out again.
    "CheckHostIP=no",
    "UpdateHostKeys=no",
    "VerifyHostKeyDNS=no",
    "ClearAllForwardings=yes",
    "ForwardAgent=no",
    "GSSAPIDelegateCredentials=no",
    "AddKeysToAgent=no",
    "ForwardX11=no",
    "Tunnel=no",
    "PermitLocalCommand=no",
    "RemoteCommand=none",
    // "none" in someone's settings would start nothing on the server.
    "SessionType=default",
    "ControlMaster=no",
    "ControlPath=none",
    "ForkAfterAuthentication=no",
    "StdinNull=no",
    "ConnectTimeout=10",
    "ServerAliveInterval=15",
    "ServerAliveCountMax=3",
    // The reason of a failure is only in what ssh prints. "QUIET" in someone's settings would hide it.
    "LogLevel=ERROR",
  ].flatMap((o) => ["-o", o]),
]

/** Everything after /usr/bin/ssh. `short` is the factory to reach; null asks which factories there are. */
export const sshCall = (known: string, to: { user: string | null; host: string; port: number | null }, short: string | null): string[] => [
  ...sshWords(known),
  ...(to.user === null ? [] : ["-l", to.user]),
  ...(to.port === null ? [] : ["-p", String(to.port)]),
  "--",
  to.host,
  `${SERVER_COMMAND} bridge ${short === null ? "--list" : `--factory ${short}`}`,
]

// ── The bridge ───────────────────────────────────────────────────────────────

/**
 * How the bridge works it out, in this order. No card: not in the list, and "not-running" for --factory. `updating` in the card: "updating". That is
 * from the moment an update or a restore stops the service until it runs again. While running steps finish before that, the door is open as always,
 * and the state has the hold "update".
 * The list leaves out every factory whose group this login is not in. When that would leave nothing although there is a factory, the list holds one line,
 * "not-allowed", with the short name in the place of the name: whose factories are there is not said, and the person still learns what is wrong.
 * No permission for the door, or a door in a folder that others can write in: "not-allowed". No door, or nobody listens: "not-running". Otherwise "open".
 * What the app makes of it: "not-running" is "factory-down", "updating" is "factory-updating", "not-allowed" is "login-not-allowed".
 */
export type BridgeDoor = "open" | "not-running" | "updating" | "not-allowed"
/**
 * The bridge's first line: MARK, this as JSON, and a line end. The list answers --list, the other --factory. Anything a login prints before
 * it is thrown away and never shown. At most 64 KB is read up to the end of this line. Another `v` is "app-too-old", an empty list "no-daychain".
 * When the command ends before this line, 255 is a failure of ssh itself; with any other number there is "no-daychain".
 */
export type BridgeHello = { v: 1; factories: { short: string; name: string; can: BridgeDoor }[] } | { v: 1; short: string; can: BridgeDoor }
export const BRIDGE_MARK = "\nDAYCHAIN-BRIDGE "
/**
 * Only after `can: "open"` do both sides send frames; otherwise the bridge ends by itself after its line, with 0.
 * A frame: kind (1 byte), channel (4 bytes), length (4 bytes), then that many bytes. Both numbers have the high byte first. Only `data` has bytes.
 * The app opens channels, counts them from 1 and uses no number twice; 0 is no channel. One channel is one connection to the door and carries one HTTP request.
 *
 * `end`: no more bytes from this side. The app sends it only after the whole answer has come, because the service drops the connection of
 *   someone who has ended, without answering (tried with Bun 1.4.5).
 * `gone`: broken off. The bridge also sends it when the door does not open.
 * A channel is over after `gone` from one side or `end` from both. What still comes for it was on its way, and is thrown away.
 * Bytes that are no frame end the bridge, and in the app this connection.
 *
 * The bridge knows no sign-in and keeps nothing. It ends with 0 when the app closes the pipe, 1 after bytes that are no frame, 2 when called wrongly.
 * The app cannot ask the bridge to wait with one channel, so one that is not read would hold up all others: the app always keeps reading and breaks off a
 * channel that passes LIMITS. The other way, the bridge keeps at most about 1 MB for a door that takes the bytes of a channel slowly. Past that it stops
 * reading the pipe when this is its only channel, and otherwise breaks this channel off, so that the others go on. Sending a project or getting a result gets a bridge of its own (a second ssh), where either side may wait.
 */
export const BRIDGE_FRAME = { open: 1, data: 2, end: 3, gone: 4, mostBytes: 64 * 1024 } as const

// ── The server commands ──────────────────────────────────────────────────────

export const SERVER_COMMANDS = ["server:install", "server:status", "server:logs", "server:invite", "server:secret", "server:backup", "server:restore", "server:update", "server:uninstall"] as const
export type ServerCommand = (typeof SERVER_COMMANDS)[number]

/**
 * 0 done. 1 not done, nothing was changed. 2 called wrongly. 3 it waits for a yes, and nothing was changed. 6 undone: it was started and is back as it
 * was. 7 stopped halfway: run it again. These are the numbers of every command, in cli/src/trouble.ts.
 */
export type ExitCode = 0 | 1 | 2 | 3 | 6 | 7
/** The service's own exit code for a mistake in its settings. systemd then does not keep starting it. */
export const EXIT_SETTINGS = 78

/**
 * How a command is offered: commands.ts exports the list of all nine, and program.ts gives it to cli/. The shape is that of Command and Called in
 * cli/src, cut down to what is needed here. A command says what goes wrong itself and never throws for it: { code, data: { error } satisfies ServerProblem }.
 * With `flags.json` nothing is said, and cli/ prints `data` and `error` in the form of all commands (cli/src/answer.ts).
 * An update or a restore that was interrupted is finished or undone by the hidden command `server:settle --factory <short>`. systemd starts it
 * (linux/unit/daychain-settle@.service) when such a command begins, to wait for its end, and when the machine starts. Every command that changes something does it first, too.
 * The hidden `bridge` and `server:settle` are not in this list: program.ts looks for them before it looks for a command. `daychain --version --json`
 * prints an object with `data.version`: that is how one program finds out the version of another.
 */
export type ServerOption = { takes?: string; many?: true; about: string }
export type ServerEntry = {
  name: ServerCommand
  takes: string
  about: string
  more?: string
  options?: Record<string, ServerOption>
  examples?: string[]
  run(context: ServerContext): Promise<ServerOutcome>
}
export type ServerContext = {
  terminal: {
    /** Somebody is there to answer. */
    interactive: boolean
    stdin: import("node:tty").ReadStream
    stdout: import("node:tty").WriteStream
    say(text?: string, indent?: number): void
    complain(text: string): void
  }
  env: Record<string, string | undefined>
  args: string[]
  /** Here --factory is the short name of a factory on this server. */
  flags: { yes: boolean; json: boolean; factory: string | undefined }
  options: Record<string, string | boolean | string[] | undefined>
}
export type ServerOutcome = { code?: ExitCode; data: Record<string, unknown> }

/** What each command gives as `data` with --json. When it has no such answer to give: ServerProblem, which becomes `error`. */
export type ServerPrints = {
  "server:install": InstallPlan
  "server:status": ServerStatus
  "server:logs": { lines: string[] }
  "server:invite": CodeShown
  "server:secret": { stored: string }
  "server:backup": BackupMade
  "server:restore": RestoreOutcome
  "server:update": UpdateOutcome
  "server:uninstall": Removal
}
/** What server:uninstall takes away and what it leaves. `factory` is null when nothing of one was found. `done`: nothing of the list is left to do. */
export type Removal = { factory: string | null; will: string[]; keeps: string[]; done: boolean }
/** What went wrong and what to do about it, for a person. */
export type ServerProblem = { error: string }

export type ServerStatus = {
  factories: {
    short: string
    name: string
    version: string
    service: "running" | "starting" | "stopped" | "failed"
    holds: HoldReason[]
    working: number
    waiting: number
    trouble: Trouble | null
    unfinishedUpdate: boolean
    /** The version that `server:update --back` brings back, and the moment its data is from. */
    wayBack: { version: string; at: Millis } | null
    lastBackup: Millis | null
    freeDiskMb: number
    computersMb: number
  }[]
  /** Short names of factories of which the setup is not finished, or the card is damaged. */
  unfinished: string[]
}

/** `must: false`: Daychain runs without it, and `needs` says what does not. */
export type CheckLine = { what: string; ok: boolean; must: boolean; found: string; needs: string; fix: string | null }
/**
 * A key of an SSH server, written the same way by the server commands and by the app, because a person compares the two.
 * `type` as in the server's key file: "ssh-ed25519". `fingerprint` as `ssh-keygen -l` prints it: "SHA256:" and 43 characters.
 */
export type ServerKey = { type: string; fingerprint: string }
/** What `server:install` ends with and `server:invite` prints. `serverKeys`: all keys of this server's SSH. */
export type CodeShown = { code: string; ends: Millis; /** Whose sign-in it gives. */ person: string; newOwner: boolean; serverKeys: ServerKey[] }
/** `shown` is null when it did not get as far as a code: something is missing, only the plan was asked for, or the service does not answer. */
export type InstallPlan = { checks: CheckLine[]; will: string[]; login: string; shown: CodeShown | null }
/** "went-back": `to` did not come up, and `from` runs again. "back": --back was asked for, and `to` is the older one. `shown` is a code for the owner, when every device had to be signed out. */
export type UpdateOutcome = { result: "updated" | "went-back" | "not-started" | "nothing-to-do" | "back"; from: string; to: string; why: string; shown: CodeShown | null }
/** A project that is not whole in it. away: its folder was not there. unreadable: git could not read it. tidied: finished work is on no branch of it any more. */
export type LeftOut = { id: string; name: string; why: "away" | "unreadable" | "tidied" }
export type BackupMade = { folder: string; bytes: number; made: Millis; version: string; /** Projects that are not whole in it. */ left: LeftOut[] }
export type RestoreOutcome = { data: string; keptBefore: string | null; madeAt: Millis; signedOut: "those-known-here" | "everyone"; /** Names of secrets that the factory had and this server does not. */ missing: string[]; /** The keys that were stored in the app cannot be opened on this server. */ keysLost: boolean; shown: CodeShown | null }

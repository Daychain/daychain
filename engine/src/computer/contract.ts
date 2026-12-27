// A Computer is a disposable place where an agent builds, runs and uses the
// product it is working on. Everything that touches product code runs inside one.
// Validators drive the running product from outside and return Evidence.
//
// Types only. Drivers, validators and the engine all build against this file.

export type Millis = number

/** How to build, run and test one product. From the runner of the approved factory. */
export type Recipe = {
  /** Container image, by name or digest. Must already be present unless pulling is allowed. */
  image: string
  /** Working directory inside the computer. */
  workdir: string
  /** Run once, in order, before the app starts. Each must exit 0. */
  setup: string[][]
  /** Long-running processes that make up the product. */
  services: Service[]
  /** Named checks an agent may run, for example { test: ["npm", "test"] }. */
  checks: Record<string, string[]>
  /** Plain settings. Secret values are refused here; name them in `secrets`. */
  env: Record<string, string>
  /**
   * Names only. Values are resolved by the host at start. They are taken out of
   * all text that is logged or stored, but not out of pictures, video and
   * traces, so a validation run may only be given throwaway test values.
   */
  secrets: string[]
  /** Hosts reachable from inside, exact names only. Empty means fully sealed. Only a request: see `approvedHosts`. */
  allowHosts: string[]
  /** `diskMb` covers everything the computer writes. Going over it ends the computer. A default applies when it is left out. */
  limits: { memoryMb: number; cpus: number; pids: number; minutes: number; diskMb?: number }
}

export type Service = {
  name: string
  command: string[]
  /** Port the service listens on inside the computer, or null for a worker. */
  port: number | null
  /** HTTP path that answers below 500 when ready. Null means the port accepting is enough. */
  ready: string | null
  readySeconds: number
}

export type ComputerState = "creating" | "ready" | "stopped" | "failed" | "destroyed"

export type ExecResult = {
  command: string[]
  exitCode: number | null
  stdout: string
  stderr: string
  /** Output beyond the cap is dropped from the middle, and this is set. */
  truncated: boolean
  timedOut: boolean
  ms: number
}

/** What a driver can do beyond the core. Callers check before relying on it. */
export type Capability = "snapshot" | "allow-hosts" | "desktop"

export interface Clock {
  /** Before anything of the product runs: how far its date is from the true one. Asked when the computer is there, because a new one can take minutes. */
  set(offset: () => Millis): Promise<void>
  /** Time goes by for everything in the computer, also for what waits for a moment, in a few seconds of ours. Gives how far the date is from the true one now. */
  pass(ms: Millis): Promise<Millis>
  /** Every program that runs now, and why the date does not reach it, or null when it does. */
  programs(): Promise<{ name: string; why: string | null }[]>
}

export interface Computer {
  readonly id: string
  readonly driver: string
  readonly recipe: Recipe
  state(): ComputerState
  /** Runs a command as an argument array. Never through a shell. */
  exec(command: string[], options?: { timeoutMs?: number; cwd?: string; stdin?: string }): Promise<ExecResult>
  /** Starts every service and waits until each is ready. Rejects with the service's last output. */
  start(): Promise<void>
  /** A loopback address on this machine that reaches the service. Closed by destroy(). */
  open(service: string): Promise<{ url: string; host: string; port: number }>
  logs(service: string, maxBytes?: number): Promise<string>
  writeFile(path: string, content: Uint8Array | string): Promise<void>
  /** The computer's secrets are taken out of what is read, as they are from all other output. */
  readFile(path: string, maxBytes?: number): Promise<Uint8Array>
  snapshot?(): Promise<string>
  /** Gives the product a setting, as its owner would where it runs. It counts from the next start(). */
  configure?(name: string, value: string): void
  /** Another day for everything in the computer. Left out: this driver has no such thing. */
  clock?: Clock
  /** Every mail the product sent to SMTP_URL so far, whoever it was for. */
  mail?(): Promise<string[]>
  /** Always safe to call twice. Removes everything this computer created and nothing else. */
  destroy(): Promise<void>
}

export type CreateOptions = {
  recipe: Recipe
  /** Directory copied in. The original is never mounted, so nothing inside can change it. */
  source: string
  /** Owner of the lease, for example an attempt id. Used to find and clean up leftovers. */
  lease: string
  secrets?: Record<string, string>
  /** Hosts a person has approved on this machine. A recipe that asks for any other is refused, because the project under test writes the recipe. */
  approvedHosts?: readonly string[]
  /**
   * The source is what the project itself holds, with nothing in it that a task made. What the set-up makes from it may then serve
   * other computers, and does so as long as the files behind it are the same. Leave it out for anything else.
   */
  clean?: boolean
  /** Ends the wait for free memory. A computer that is there is ended by destroy(). */
  signal?: AbortSignal
}

export interface ComputerDriver {
  readonly name: string
  readonly capabilities: ReadonlySet<Capability>
  /** Says whether this driver can run here, and if not, why in one plain sentence. */
  probe(): Promise<{ ok: boolean; reason: string }>
  create(options: CreateOptions): Promise<Computer>
  /** Destroys computers whose lease is not in `live`. Returns the ids removed. */
  sweep(live: ReadonlySet<string>): Promise<string[]>
  /** Removes what it keeps to make the next computers sooner. Computers that are there stay. */
  close?(): Promise<void>
}

// ── Validation contract and evidence ─────────────────────────────────────────

/** One observable behaviour, agreed before any code is written. */
export type Assertion = {
  /** For example "VAL-LIST-001". */
  id: string
  title: string
  /** What a person using the product would see. No file names, no internals. */
  behaviour: string
  /** Where it is seen. "check" is for what nobody can try by using the product: the project's own tests show it. */
  surface: "web" | "http" | "cli" | "desktop" | "check"
  /** Kinds of evidence that must exist before this can pass. */
  requires: EvidenceKind[]
  /** Who does it, in the words of the goal: "you" for whoever wrote it, otherwise for example "your customers". */
  who?: string
  /** How the world is when the trial begins. The machine makes it so. Left out: a fresh product, today, one visitor at a computer. */
  given?: Given
}

export type Given = {
  /** The day and time that the product and its visitors believe in: "Tuesday 08:30", or "12-25 10:00" for one day of the year. The next such moment from now. */
  now?: string
  /** What was done earlier on the server or by another program, one sentence each, oldest first. Never what is seen because of it. */
  before?: string[]
  /** Who uses the product, each with a browser of their own. */
  visitors?: { name: string; on: "phone" | "computer" }[]
}

export type EvidenceKind = "screenshot" | "video" | "trace" | "network" | "command" | "http" | "log" | "mail"

export type Evidence = {
  id: string
  kind: EvidenceKind
  assertion: string | null
  /** Path relative to the run's evidence directory. */
  file: string
  sha256: string
  bytes: number
  at: Millis
  /** One line saying what it shows. */
  note: string
}

export type Verdict = {
  assertion: string
  /** "unproven" when the evidence is missing or the validator could not reach the behaviour. */
  result: "pass" | "fail" | "unproven"
  /** What the validator did and saw, in plain words. */
  observed: string
  evidence: string[]
  /** Why nobody can try it here. Trying again with the same means would come to the same. Left out of a verdict that is only not seen yet. */
  cannot?: string
  /** Its name in the list of validate/means.ts, for whoever has to decide by it, also when tests have shown it since. Left out when it follows from the agreement or the recipe alone. */
  lack?: string
  /** "tests": the project's own tests show it, because nobody can try it here. */
  by?: "tests"
}

export type ValidationRun = {
  id: string
  /** Digest of the exact source that was tested. */
  revision: string
  startedAt: Millis
  endedAt: Millis
  model: string
  cost: number
  verdicts: Verdict[]
  evidence: Evidence[]
  /** Problems the validator met that no assertion covers. */
  discovered: string[]
}

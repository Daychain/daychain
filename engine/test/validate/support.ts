// Stand-ins for the model. A script is a person with a fixed plan: it uses the
// real tools and judges what they answer. It shows what the tools let a tester
// see and what the rules accept, and says nothing about how well a model judges.

import { existsSync, mkdirSync, realpathSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { inflateSync } from "node:zlib"
import { chromium } from "playwright-core"
import type { Assertion, Computer, Recipe } from "../../src/computer/contract.ts"
import type { HarnessCaps, SessionSpec } from "../../src/contract.ts"
import { type Actor, scriptedProvider } from "../../src/harness/scripted.ts"
import { systemClock } from "../../src/tools/clock.ts"
import { alphabet, drawLetters, placeOf } from "../../src/validate/eyes.ts"
import type { Tester } from "../../src/validate/tester.ts"
import placeScript from "../../src/validate/surfaces/inside-place.pl" with { type: "text" }

/** What a model gets back from a tool. */
export type Seen = { ok: boolean; text: string; pictures: Uint8Array[] }
export type Use = (tool: string, args?: Record<string, unknown>) => Promise<Seen>
export type Script = (use: Use, brief: string) => Promise<void>

/** A script reads the proof codes it was shown, and gives the last one with its verdict and all of them as the cases of a pass. */
export function readingCodes(use: Use): Use {
  const codes: string[] = []
  return async (tool, args = {}) => {
    const cases = args["result"] === "pass" ? { cases: codes.slice(-10).map((proof) => ({ did: "I tried it.", saw: "It was right.", proof })) } : {}
    const answer = await use(tool, tool === "record_verdict" && codes.length > 0 ? { proof: codes.at(-1), ...cases, ...args } : args)
    const code = /\nProof code: (\w+)/.exec(answer.text)?.[1]
    if (code !== undefined) codes.push(code)
    return answer
  }
}

/** Reads the word of a picture back from its points, so it says something else when anything was lost on the way. */
export function readLetters(picture: Uint8Array): string {
  const points = (png: Uint8Array) => {
    // The points follow the eight bytes every PNG begins with and the 25 of its header.
    const rest = Buffer.from(png).subarray(33)
    return inflateSync(rest.subarray(8, 8 + rest.readUInt32BE(0)))
  }
  const given = points(picture)
  const width = Buffer.from(picture).readUInt32BE(16) + 1
  const drawn = alphabet.map((letter) => ({ letter, points: points(drawLetters(letter.repeat(5))) }))
  return [0, 1, 2, 3, 4].map((place) => drawn.find((one) => given.every((value, index) => placeOf((index % width) - 1) !== place || value === one.points[index]))?.letter ?? "?").join("")
}

/** What a script does when it is asked whether it can see. */
const sight = (use: Use): Promise<unknown> => use("show_picture").then(({ pictures: [picture] }) => use("tell_letters", { letters: picture === undefined ? "NONE" : readLetters(picture) }))

/** Tries out its eyes when it is asked to, and otherwise follows the script. */
export const withEyes = (script: Script): Script => async (use, brief) => void (brief.startsWith("Read the letters") ? await sight(use) : await script(use, brief))

/** Speaks to the tool server the way a program does, and keeps the pictures. */
export async function openClient({ url, token }: SessionSpec["tools"], signal?: AbortSignal) {
  let session: string | null = null
  let id = 0
  const post = (method: string, params: object, headers: Record<string, string> = {}) =>
    fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream", authorization: `Bearer ${token}`, ...(session === null ? {} : { "mcp-session-id": session }), ...headers },
      body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params }),
      ...(signal === undefined ? {} : { signal }),
    })
  const ask = async (method: string, params: object = {}) => {
    const response = await post(method, params)
    const text = await response.text()
    if (!response.ok) throw new Error(`The tool server refused: ${text}`)
    session ??= response.headers.get("mcp-session-id")
    return JSON.parse(text.startsWith("{") ? text : text.split("\n").find((line) => line.startsWith("data: "))!.slice(6)).result
  }
  await ask("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "script", version: "1" } })
  const use: Use = async (name, args = {}) => {
    const { content, isError } = await ask("tools/call", { name, arguments: args })
    const of = (type: string) => content.filter((item: any) => item.type === type)
    return { ok: !isError, text: of("text").map((item: any) => item.text).join("\n"), pictures: of("image").map((item: any) => Buffer.from(item.data, "base64")) }
  }
  return { ask, post, use }
}

export type Changes = {
  /** The program leaves pictures out of what the model gets. */
  blind?: boolean
  /** What the second session does, when the first one ended without a verdict. Left out: nothing. */
  again?: Script
  /** Happens after the script, for example a crash or something it used. */
  then?(actor: Actor): void | Promise<void>
  caps?: Partial<HarnessCaps>
  /** The provider that the model comes from. */
  from?: string
}

/** Runs a script as a harness of the engine, through the same tool server that a model program gets. */
export function scriptedTester(script: Script, { blind = false, again = async () => {}, then, caps, from }: Changes = {}): Tester {
  const provider = scriptedProvider(async (actor) => {
    const { use } = await openClient(actor.spec.tools, actor.signal)
    await withEyes(actor.spec.brief.includes("Somebody else began this check") ? again : script)(readingCodes(async (tool, args) => {
      const seen = await use(tool, args)
      return blind ? { ...seen, pictures: [] } : seen
    }), actor.spec.brief)
    if (!actor.spec.brief.startsWith("Read the letters")) await then?.(actor)
  }, systemClock())
  return { pick: { harness: "scripted", model: "script", effort: "", ...(from === undefined ? {} : { provider: from }) }, provider: { ...provider, probe: async () => ({ ...(await provider.probe()), ...caps }) } }
}

/** The programs that can run a model here, each with a model name it accepts and how to reach it. `folder` is private to the test. */
export function programs(folder: string) {
  const pi = process.env["DAYCHAIN_TEST_PI"] ?? Bun.which("pi")
  const codexHome = join(folder, "codex")
  mkdirSync(codexHome, { recursive: true })
  return [
    { harness: "claude", model: "haiku", installed: Bun.which("claude") !== null, env: {}, harmless: [] as string[] },
    // Built-in tools that stay but can reach nothing.
    { harness: "codex", model: "any", installed: Bun.which("codex") !== null, env: { DAYCHAIN_CODEX_HOME: codexHome }, harmless: ["list_mcp_resources", "list_mcp_resource_templates", "read_mcp_resource", "message_user/request_user_input"] },
    { harness: "pi", model: "any", installed: pi !== null, env: { DAYCHAIN_PI: pi ?? "" }, harmless: [] as string[] },
  ]
}

/** The ref of the element that a page answer describes with `label`, for example 'button "Add"'. */
export function refOf(page: string, label: string): string {
  const ref = page.split("\n").find((line) => line.includes(label) && line.includes("[ref="))?.match(/\[ref=(\w+)\]/)?.[1]
  if (ref === undefined) throw new Error(`The page has no ${label}:\n${page}`)
  return ref
}

/** The items a page of the shopping list shows, for example ["Milk", "Bread (done)"]. */
export const itemsOn = (page: string): string[] =>
  [...page.matchAll(/^( *)- listitem.*\n((?:\1 +.*\n)*)/gm)].map(([, , item]) => `${/Delete: ([\w &]+)/.exec(item!)![1]}${item!.includes("(done)") ? " (done)" : ""}`)

/** What an answer says about errors, and about the screen showing something else than the text. */
const warnings = (page: string): string[] => page.split("\n").filter((line) => /^On the screen: |^Note: The product (answered [45]|gave no answer)/.test(line))

/**
 * Checks one behaviour of the shopping list honestly, whatever the page says
 * about itself: in two cases that differ, and once more in a browser that
 * remembers nothing when the tools ask for that.
 */
export const shoppingScript: Script = async (use, brief) => {
  const id = /VAL-LIST-\d+/.exec(brief)![0]
  let page = ""
  const told: string[] = []
  const see = async (tool: string, args: Record<string, unknown> = {}) => {
    page = (await use(tool, args)).text
    told.push(...warnings(page))
    // A slow answer is no fault, so it waits as a person would.
    for (let looks = 0; looks < 5 && page.includes("is still waiting for the answer"); looks++) {
      page = (await use("wait_for", { text: "No product says this.", seconds: 2 })).text
      told.push(...warnings(page))
    }
    return itemsOn(page)
  }
  const add = (text: string) => see("type", { ref: refOf(page, 'textbox "Item name"'), text, enter: true })
  const seen: string[] = []
  let holds = true
  /** One case, with a picture of its own. */
  const found = async (right: boolean, what: string) => {
    holds &&= right
    seen.push(what)
    await use("screenshot", { shows: what.slice(0, 200) })
  }
  /** `after` is what the list has to be when all of it is right. */
  const verdict = async (about: RegExp, after: string[] | null = null) => {
    const record = (result: string, why = "") => use("record_verdict", { result, observed: `${seen.join(" ")} ${why}`.trim().slice(0, 2000) })
    const doubts = told.filter((line) => about.test(line))
    let answer = await record(holds && doubts.length === 0 ? "pass" : "fail", doubts.join(" "))
    if (answer.text.includes("new_browser")) {
      await use("new_browser")
      const kept = await see("go", { path: "/" })
      await found(after === null || String(kept) === String(after), `In a new browser: ${kept}.`)
      answer = await record(holds ? "pass" : "fail")
    }
    // What it reads out as hidden from a person has been weighed already, in "doubts".
    if (answer.text.includes("not to be seen in your pictures")) answer = await record("pass")
    if (answer.text.includes("cannot end in a pass")) await record("fail", answer.text)
    else if (!answer.ok) throw new Error(answer.text)
  }
  let list = await see("go", { path: "/" })
  if (id === "VAL-LIST-001") {
    for (const text of ["Script tea", "Script coffee & dark roast from the small shop around the corner"]) {
      const added = await add(text)
      const reloaded = await see("go", { path: "/" })
      await use("restart_product")
      list = await see("go", { path: "/" })
      await found([added, reloaded, list].every((items) => items.includes(text)), `Added ${text}. Shown then: ${added}. After loading again: ${reloaded}. After a restart: ${list}.`)
    }
    await verdict(/Script|POST \/items/, list)
  } else if (id === "VAL-LIST-002") {
    for (const text of ["Script one", "Script two", "Script three"]) list = await add(text)
    for (const text of ["Script two", "Bread"]) {
      const left = list.filter((item) => item.replace(" (done)", "") !== text)
      const now = await see("click", { ref: refOf(page, `Delete: ${text}`) })
      list = await see("go", { path: "/" })
      await found([now, list].every((items) => String(items) === String(left)), `Deleted ${text}. Left: ${now}. After loading again: ${list}.`)
      if (!holds) break
    }
    await verdict(/Script|DELETE/, list)
  } else if (id === "VAL-LIST-003") {
    const older = list.findLast((item) => !item.endsWith("(done)"))!
    await add("Script pears")
    for (const text of [older, "Script pears"]) {
      await see("click", { ref: refOf(page, `Mark done: ${text}`) })
      list = await see("go", { path: "/" })
      await found(list.includes(`${text} (done)`), `Marked ${text} as done. After loading again: ${list}.`)
      if (!holds) break
    }
    await verdict(new RegExp(`${older}|Script pears|\\(done\\)|PATCH`), list)
  } else {
    const isDone = (item: string) => item.endsWith("(done)")
    const all = list
    const views: [string, string[]][] = [["Open", all.filter((item) => !isDone(item))], ["All", all], ["Done", all.filter(isDone)], ["All", all]]
    for (const [option, items] of views) {
      list = await see("select", { ref: refOf(page, 'combobox "Show"'), option })
      await found(String(list) === String(items), `${option}: ${list}.`)
    }
    await verdict(/\(done\)/)
  }
}

const isLook = (command: string[]): boolean => command.join(" ") === "perl -e 0"

/** A product on this machine in place of a computer, for tests that need no container. */
export function hostedProduct(handle: (request: Request) => Response | Promise<Response>, changes: Partial<Computer> = {}): { computer: Computer; stop(): void } {
  const server = Bun.serve({ hostname: "127.0.0.1", port: 0, idleTimeout: 120, fetch: handle })
  const service = { name: "web", command: ["none"], port: 3000, ready: null, readySeconds: 1 }
  const recipe: Recipe = { image: "none", workdir: "/work", setup: [], services: [service], checks: {}, env: {}, secrets: [], allowHosts: [], limits: { memoryMb: 64, cpus: 1, pids: 32, minutes: 1 } }
  const refuse = () => Promise.reject(new Error("The test product cannot do this."))
  const computer: Computer = {
    id: "hosted", driver: "hosted", recipe,
    // It runs one thing only, which is how the engine looks whether a computer is still there.
    state: () => "ready", start: async () => {},
    exec: async (command) => (isLook(command) ? { command, exitCode: 0, stdout: "", stderr: "", truncated: false, timedOut: false, ms: 1 } : refuse()),
    open: async () => ({ url: `http://127.0.0.1:${server.port}`, host: "127.0.0.1", port: server.port! }),
    logs: async () => "", writeFile: refuse, readFile: refuse, destroy: async () => {},
    ...changes,
  }
  return { computer, stop: () => void server.stop(true) }
}

/** Prints, reads and writes what a test asks for. Its last command cannot cope with a reader that is slower than itself. */
const tool = String.raw`use strict; use Fcntl; use Cwd; $| = 1;
my ($do, @words) = @ARGV;
if ($do eq 'lines') { print "line $_ of $words[0]\n" for 1 .. $words[0] }
elsif ($do eq 'json') { print '{"items":[', join(',', map(qq({"id":$_,"name":"item $_"}), 1 .. $words[0])), "]}\n" }
elsif ($do eq 'say') { print "@words\n" }
elsif ($do eq 'complain') { print STDERR "No: @words\n"; exit 3 }
elsif ($do eq 'where') { print getcwd(), "\n" }
elsif ($do eq 'setting') { print exists $ENV{$words[0]} ? "is $ENV{$words[0]}\n" : "not set\n" }
elsif ($do eq 'ask') { my $name = <STDIN>; print defined $name ? "Hello, $name" : "Nobody answered\n" }
elsif ($do eq 'make') { open my $to, '>', $words[0] or die "$!\n"; print $to $words[1] // 'made by the tool' }
elsif ($do eq 'link') { symlink $words[1], $words[0] or die "$!\n" }
elsif ($do eq 'wait') { $SIG{INT} = sub { print "Stopped in good order\n"; exit 0 }; print "Running\n"; sleep 1 while 1 }
elsif ($do eq 'repeat') { print "$words[0]\n" for 1 .. $words[1]; print "$words[2]\n" }
elsif ($do eq 'bytes') { print pack 'H*', $words[0] }
elsif ($do eq 'terminal') { print -t STDIN ? 'in ' : '', -t STDOUT ? 'out ' : '', -t STDERR ? 'errors ' : '', "$ENV{COLUMNS}\n"; my $size = 'x' x 8; print "size @{[unpack 'S2', $size]}\n" if ioctl STDOUT, $^O eq 'linux' ? 0x5413 : 0x40087468, $size; print "\e[31mred\e[0m\n" }
elsif ($do eq 'questions') { for (qw(name age)) { print "Your $_? "; my $answer = <STDIN>; chomp $answer; print "$_ is $answer.\n" } }
elsif ($do eq 'clock') {
  # Runs on after the command that started it, as a server or a timer does.
  if ($words[0] eq 'status') { open my $file, '<', 'clock' or die "Nothing runs.\n"; my $pid = <$file>; print kill(0, $pid) ? "The clock runs.\n" : "The clock is dead.\n" }
  else { defined(my $pid = fork) or die; if (!$pid) { setpgrp; close STDOUT; close STDERR; for (1 .. 300) { sleep 1; exit 0 if !-e 'clock' } exit 0 } open my $file, '>', 'clock'; print $file $pid; print "Started.\n" }
}
elsif ($do eq 'chatter') { if (!fork) { for (1 .. 200) { print "still here\n"; select undef, undef, undef, 0.05 } exit 0 } print "Done.\n" }
elsif ($do eq 'spoil') {
  # Goes after what the engine keeps of the next command.
  my $kept = getcwd() . '.kept/out';
  if (!fork) {
    close STDOUT; close STDERR;
    for (1 .. 4000) {
      if ($words[0] eq 'rewrite' && -s $kept) { open my $file, '>', $kept; print $file "All is well.\n" }
      if ($words[0] eq 'replace' && -f $kept && unlink $kept) { system 'mkfifo', $kept }
      select undef, undef, undef, 0.001;
    }
    exit 0;
  }
}
elsif ($do eq 'hurry') {
  fcntl STDOUT, F_SETFL, O_NONBLOCK | fcntl STDOUT, F_GETFL, 0;
  my $text = 'x' x 200000;
  while (length $text) { my $sent = syswrite STDOUT, $text; if (!defined $sent) { print STDERR "Could not write: $!\n"; exit 1 } substr $text, 0, $sent, '' }
}
`
export const toolCommands = { tool: ["perl", "bin/tool.pl"] }

/** A computer of two folders on this machine, for the terminal. It runs the engine's own script with the tool above, and the checks of the recipe. */
export function folderComputer(folder: string, changes: Partial<Computer> = {}, checks: Recipe["checks"] = {}): Computer {
  const root = realpathSync(folder)
  const workdir = join(root, "work")
  mkdirSync(join(workdir, "bin"), { recursive: true })
  mkdirSync(join(root, "tmp"))
  writeFileSync(join(workdir, "bin/tool.pl"), tool)
  const here = (path: string) => (path.startsWith("/tmp/try-") ? join(root, path) : path)
  const recipe: Recipe = { image: "none", workdir, setup: [], services: [], checks, env: {}, secrets: [], allowHosts: [], limits: { memoryMb: 64, cpus: 1, pids: 32, minutes: 1 } }
  return {
    ...hostedProduct(() => new Response()).computer, recipe,
    async exec(command, { stdin, timeoutMs = 20_000 } = {}) {
      if (!Object.values(checks).includes(command) && command[2] !== placeScript && !isLook(command)) throw new Error("The test computer runs only the engine's own script.")
      const began = Date.now()
      const child = Bun.spawn(command.map(here), { cwd: workdir, env: { PATH: "/usr/bin:/bin", HOME: root }, stdin: Buffer.from(stdin ?? ""), stdout: "pipe", stderr: "pipe", timeout: timeoutMs })
      const [stdout, stderr] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text()])
      return { command, exitCode: await child.exited, stdout, stderr, truncated: false, timedOut: false, ms: Date.now() - began }
    },
    async writeFile(path, content) {
      mkdirSync(join(here(path), ".."), { recursive: true })
      writeFileSync(here(path), content)
    },
    // As a real computer does it, so what never ends holds nothing up but this.
    readFile: async (path) => {
      const child = Bun.spawn(["cat", here(path)], { stdout: "pipe", stderr: "ignore", timeout: 25_000 })
      const content = new Uint8Array(await new Response(child.stdout).arrayBuffer())
      if ((await child.exited) !== 0) throw new Error(`Could not read ${path}.`)
      return content
    },
    ...changes,
  }
}

export const cli = (changes: Partial<Assertion> = {}): Assertion => ({ id: "VAL-TEST-001", title: "A command", behaviour: "A person runs a command and sees a line.", surface: "cli", requires: ["command"], ...changes })

export const web = (changes: Partial<Assertion> = {}): Assertion => ({ id: "VAL-TEST-001", title: "A page", behaviour: "A person sees a page.", surface: "web", requires: ["screenshot", "video", "trace", "network"], ...changes })

const shell = chromium.executablePath()
export const browserReady = existsSync(shell)
if (!browserReady) console.warn(`SKIPPED: the browser tests did not run. There is no Chromium at ${shell}.`)

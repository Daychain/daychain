// The tools of one check. This is everything the tester can do: use the product
// on one surface, start it again, and say what it saw. The rules about proof
// are applied here, on every call, and not in the prompt.

import { randomBytes } from "node:crypto"
import { alive } from "../computer/alive.ts"
import type { Assertion, Computer } from "../computer/contract.ts"
import { fenced } from "../plan/text.ts"
import { fault, s } from "../tools/schema.ts"
import type { EvidenceStore, Step } from "./evidence.ts"
import { mailsAsText, readMail } from "./mail.ts"
import { type Lack, lackLines, lacksOn } from "./means.ts"
import { noteOf, seenDuring, stoppedDuring } from "./met.ts"
import { type Case, casesFault, type Claim, currentCodes, type History, missingCaptures, needsEyes, refusalFault } from "./rules.ts"
import { type Commands, openCli } from "./surfaces/cli.ts"
import { openHttp } from "./surfaces/http.ts"
import { ownHosts } from "./surfaces/gate.ts"
import { type Answer, firstLine, type Keep, openServices, type Quote, type Surface, TooLate, type Tool, within } from "./surfaces/surface.ts"
import { openWeb } from "./surfaces/web.ts"
import type { ToolList } from "./tool-server.ts"
import { dayIn, type OpenWorld } from "./world.ts"

const mostProblems = 10
/** With fewer steps left than this, there is no use in asking for another case. */
const fewSteps = 10
const logBytes = 256 * 1024
const shownAnswer = 4000
/** Every tool has shorter limits of its own. This is for whatever they do not cover. */
const mostCallMs = 90_000
/** Eight days: long enough for "a week later". */
const mostMinutes = 8 * 24 * 60
/** A mail that is on its way arrives in this time. */
const mailMs = 3_000
const mostMails = 10

export type Check = ToolList & {
  readonly history: History
  readonly steps: Step[]
  readonly problems: string[]
  claim(): Claim | null
  /** Whether the computer itself was gone. Then nothing that was seen or not seen says anything about the product. */
  lost(): boolean
  /** Resolves when a verdict is recorded, or the computer is gone. */
  readonly over: Promise<void>
  /** Ends the check and stores the recordings. Returns why what was seen cannot support a pass, or null. */
  close(): Promise<string | null>
}

/** `hide` takes the computer's secrets out of a text. `sees` says whether pictures reach the tester. `made` is what the machine prepared, and `zone` where the people of the product live. */
export type CheckOptions = { assertion: Assertion; computer: Computer; store: EvidenceStore; commands: Commands; steps: number; sees: boolean; hide(text: string): string; made?: OpenWorld | null; zone?: string }

export async function openCheck({ assertion, computer, store, commands, steps: mostSteps, sees, hide, made = null, zone = "UTC" }: CheckOptions): Promise<Check> {
  const history: History = { kept: [], lastAction: 0, tried: false, acted: false, uses: [], refusals: [], stuck: null }
  const steps: Step[] = []
  const problems: string[] = []
  const { promise: over, resolve: finish } = Promise.withResolvers<void>()
  let claim: Claim | null = null
  let jammed = false
  let closed = false
  let turn = 0
  /** Why this check can no longer end in a pass, whatever is seen later. */
  let failed: string | null = null
  let lost = false
  /** What the last action did, to tell whether the next one does the very same. */
  let done: string | undefined
  /** Whether a tester that wanted to stop early was asked to go on. */
  let urged = false

  /** Looks whether the computer is gone, which ends the check. */
  const isLost = async (): Promise<boolean> => {
    if (lost || (await alive(computer))) return lost
    lost = true
    finish()
    return true
  }
  /** A product that ends by itself is a finding, also when starting it again hides it. Its computer may have taken it along. */
  const watchProduct = async (): Promise<boolean> => {
    if (failed !== null || computer.state() === "ready" || (await isLost())) return false
    failed = "The product was no longer running, because it stopped by itself."
    problems.push(stoppedDuring(assertion.id))
    return true
  }

  const keep: Keep = async (kind, extension, note, content, sound = true, aside = false, lacks = []) => {
    const evidence = await store.add({ kind, assertion: assertion.id, extension, note }, typeof content === "string" ? hide(content) : content)
    history.kept.push({ evidence, turn, sound, aside, lacks, code: newCode() })
  }
  const quote: Quote = (name, text, most) => fenced(name, hide(text), most)
  const surface = await openSurface(assertion, computer, keep, quote, commands, sees, made, zone)
  const broken = () => failed ?? surface.broken()

  const restart: Tool = {
    name: "restart_product",
    description: "Stops the product and starts it again, as when the machine it runs on is restarted. Whatever was open has to be opened again.",
    acts: true,
    schema: s.object({}),
    async run() {
      await surface.restarted()
      await computer.start()
      return { ok: true, text: "The product was stopped and is running again. Open it again to see how it is now." }
    },
  }
  const letTimePass = (pass: NonNullable<OpenWorld["pass"]>): Tool => ({
    name: "let_time_pass",
    description: "Lets so many minutes go by for the product and everybody who uses it, in a few seconds of yours. What the product does by itself at some moment happens then.",
    acts: true,
    schema: s.object({ minutes: s.whole(1, mostMinutes, "An hour is 60, a day 1440.") }),
    async run(args) {
      const minutes = args["minutes"] as number
      await pass(minutes * 60_000)
      await surface.passed?.(minutes * 60_000)
      return { ok: true, text: `${minutes} minute${minutes === 1 ? "" : "s"} went by. Now it is ${dayIn(made!.now(), zone)}. Look at the product again to see what became of it.` }
    },
  })
  let read = 0
  const readMails: Tool = {
    name: "read_mail",
    description: "Shows the mails that the product has sent, whoever they were for, the newest first, with the path to open for each link. What it shows is kept as proof, also when there is none.",
    acts: false,
    schema: s.object({ to: s.text("Only those to this address.", 200) }, []),
    async run(args) {
      const to = args["to"] as string | undefined
      let all = await computer.mail!()
      for (const until = Date.now() + mailMs; all.length === read && Date.now() < until; all = await computer.mail!()) await Bun.sleep(300)
      read = all.length
      const mine = all.map(readMail).filter((mail) => to === undefined || mail.to.toLowerCase().includes(to.toLowerCase())).reverse()
      const origins = openServices(computer).flatMap(({ port }) => ownHosts.map((host) => `http://${host}:${port}`)), whose = to === undefined ? "" : ` to ${to}`
      const text = mine.length ? mailsAsText(mine.slice(0, mostMails), origins) : `The product has sent no mail${whose}.`
      await keep("mail", "txt", mine.length ? `${mine.length} mail${mine.length === 1 ? "" : "s"}${whose}, the newest first.` : `No mail${whose}.`, text)
      return { ok: true, text: mine.length ? `${mine.length} mail${mine.length === 1 ? "" : "s"}${whose}${mine.length > mostMails ? `. These are the newest ${mostMails}` : ""}.\n${quote("mail", text, 3 * shownAnswer)}` : text }
    },
  }
  const reportProblem: Tool = {
    name: "report_problem",
    description: "Notes a problem of the product that you came across and that is not part of the behaviour you are checking. It does not end the check. Not for what the product refuses because it should, and not for how you work.",
    acts: false,
    schema: s.object({
      problem: s.text("What somebody who uses the product would notice, in one everyday sentence without addresses, codes or names from the code: \"Whoever reloads the page after booking sees an error.\"", 500),
      details: s.text("For whoever repairs it: what you did, step by step, and what came back.", 1000),
    }, ["problem"]),
    async run(args) {
      if (problems.length >= mostProblems) return { ok: false, text: "That is enough problems for one check. Go on with the behaviour." }
      problems.push(noteOf(args["problem"] as string, args["details"] as string | undefined))
      return { ok: true, text: "Noted. Go on with the behaviour." }
    },
  }
  const recordVerdict: Tool = {
    name: "record_verdict",
    description:
      'Records what you found and ends the check. "pass": you did what the behaviour describes in at least two cases that differ, and saw all of it hold each time. "fail": you did it and saw something else. "unproven": you did not get to see the result, and another try might. "cannot_try": no try can show it, because it needs something from the list under "lack", which nobody has here.',
    acts: false,
    schema: s.object(
      {
        result: s.one(["pass", "fail", "unproven", "cannot_try"]),
        observed: s.text("What you did and what you then saw, in the words a customer would use, because the owner of the product reads it. No proof codes and no ids, and a status code only when the behaviour is about one.", 2000),
        proof: s.text("The proof code that came with the last proof. Needed for fail, and for a pass when no case has it. For the lack \"start\" it is the code of the answer in which the product refused.", 40),
        cases: s.list(
          s.object({ did: s.text("What you did, and how this was unlike the other cases.", 500), saw: s.text("What came of it.", 500), proof: s.text("The code of the proof that shows this.", 40) }),
          10,
          "Only with pass, and then two or more: another value, thing, place, state, step or view of the behaviour. Looking at the same thing again is no new case. Each needs proof of its own, captured after you did it.",
        ),
        lack: s.one(lacksOn(assertion.surface), `Only with cannot_try. What it needs and nobody has here:\n${lackLines(lacksOn(assertion.surface))}`),
      },
      ["result", "observed"],
    ),
    async run(args) {
      const { observed, lack, cases = [] } = args as { observed: string; lack?: Lack; cases?: Case[] }
      const said = args["result"] as Claim["result"] | "cannot_try"
      if ((said === "cannot_try") !== (lack !== undefined)) return { ok: false, text: 'Not recorded. "cannot_try" and "lack" go together. When nothing on that list is what stopped you, it is unproven.' }
      const result = said === "cannot_try" ? "unproven" : said
      const proof = args["proof"] as string | undefined
      // That the product refuses something has been seen, so there is proof of it. A page gives no code, only what it shows.
      const refusal = lack === "start" ? (assertion.surface === "web" ? await whyNot("fail", proof ?? "", [], "This lack") : refusalFault(proof, history)) : result === "unproven" ? null : await whyNot(result, JSON.stringify(args), cases)
      if (result === "fail" && (await isLost())) return gone()
      if (refusal !== null) return { ok: false, text: `Not recorded. ${refusal}` }
      // Some models stop while they know what they have not tried, though they have steps enough left for it.
      const left = mostSteps - turn
      if (said === "unproven" && !urged && left >= fewSteps && whyNever() === null) {
        urged = true
        return { ok: false, text: `Not recorded yet. You still have ${left} steps, and unproven is only for what you cannot get to see. When something is left to try, such as another case, do it now and capture it. When nothing is, record unproven again.` }
      }
      claim = { result, observed, ...(lack === undefined ? {} : { lack }) }
      finish()
      // What went wrong during a pass is easily overlooked, and is worth knowing.
      if (result === "pass") problems.push(...surface.troubles().map((trouble) => seenDuring(assertion.id, hide(trouble))))
      return { ok: true, text: "The verdict is recorded and the check is over. Reply with one word: done." }
    },
  }

  /** Why nothing the tester still does can lead to a pass, or null. */
  function whyNever(): string | null {
    if (!sees && needsEyes(assertion)) return "This behaviour was agreed to be proven with a picture, and you cannot see pictures, so this check cannot end in a pass. Record a fail when what you read goes against the behaviour, otherwise unproven with what you read."
    return broken() === null ? null : `${broken()} So this check cannot end in a pass. Record a fail when that goes against the behaviour, otherwise unproven.`
  }

  async function whyNot(result: "pass" | "fail", said: string, cases: Case[], what = `A ${result}`): Promise<string | null> {
    const never = result === "pass" ? whyNever() : null
    if (never !== null) return never
    if (!history.tried) return "You have not used the product yet."
    if (result === "pass" && !history.acted) return "You have not used the product yet: nothing you tried worked, or it answered only with error pages."
    const missing = missingCaptures(assertion, result, history)
    if (missing.length > 0) return `${what} needs this from after your last action: ${missing.join(", ")}. Capture it and look at it, then record the verdict.`
    // Wherever it stands, whoever knows the code has seen the proof.
    if (!currentCodes(result, history).some((one) => said.includes(one))) return "It needs the proof code that came with your last proof, and what you gave is older or wrong. Look at that proof first, then give its code."
    const thin = result === "pass" ? casesFault(assertion.surface, cases, history) : null
    if (thin !== null) return thin
    return result === "pass" ? await surface.unsettled() : null
  }

  // Whoever sits at a terminal reads files and output. The letter box belongs to a product that serves people.
  const mail = computer.mail !== undefined && (assertion.surface === "web" || assertion.surface === "http")
  const tools = [...surface.tools, ...(mail ? [readMails] : []), ...(made?.pass ? [letTimePass(made.pass)] : []), ...(computer.recipe.services.length > 0 ? [restart] : []), reportProblem, recordVerdict]

  const gone = (): Answer => ({ ok: false, text: "The computer that the product ran in is gone. That is no fault of the product, and the check is over. Reply with one word: done." })

  async function run(tool: Tool | undefined, args: unknown): Promise<Answer> {
    if (lost) return gone()
    if (closed || claim !== null) return { ok: false, text: "The check is over. Nothing more can be done." }
    if (tool === undefined) return { ok: false, text: `There is no such tool. There are: ${tools.map((item) => item.name).join(", ")}.` }
    const wrong = fault(tool.schema, args)
    if (wrong !== null) return { ok: false, text: wrong }
    if (tool.acts && turn > mostSteps) return { ok: false, text: `All ${mostSteps} steps are used. Record your verdict from what you have seen.` }
    if (jammed && tool !== recordVerdict) return { ok: false, text: "The last call never ended, so the product cannot be used any more. Record your verdict." }
    await watchProduct()
    // Starting it again could bring another computer, in which nothing is as it was.
    if (lost || (tool === restart && (await isLost()))) return gone()
    if (tool.acts) history.lastAction = turn
    const used = tool.acts && tool !== restart && tool.prepares !== true
    if (used) history.tried = true
    // Starting again takes as long as the project says its services need.
    const work = tool === restart ? tool.run({}) : within(mostCallMs, tool.run(args as Record<string, unknown>))
    const answer = await work.catch(async (error: unknown): Promise<Answer> => {
      if (await isLost()) return gone()
      if (!(error instanceof TooLate)) return { ok: false, text: `This did not work. ${firstLine(error)}` }
      jammed = true
      failed ??= "The product stopped responding."
      return { ok: false, stuck: true, text: `The product did not respond within ${mostCallMs / 1000} seconds. This check can no longer end in a pass.` }
    })
    if (used && answer.ok) {
      history.acted = true
      if (answer.does === undefined || answer.does !== done) history.uses.push({ turn, opens: tool.opens === true })
      if (answer.refused) history.refusals.push(turn)
    }
    if (tool.acts && (answer.ok || answer.does !== undefined)) done = answer.does
    if (answer.stuck) history.stuck = { turn, code: newCode() }
    const stopped = (await watchProduct()) ? `\nThe product stopped by itself, which it should never do. ${tools.includes(restart) ? "restart_product starts it again, but this" : "This"} check can no longer end in a pass.` : ""
    if (lost) return gone()
    return { ...answer, text: `${answer.text}${stopped}` }
  }

  return {
    tools,
    history,
    steps,
    problems,
    claim: () => claim,
    lost: () => lost,
    over,
    async call(name, args) {
      turn++
      const at = Date.now()
      const before = history.kept.length
      const answer = await run(tools.find((tool) => tool.name === name), args)
      const code = history.stuck?.turn === turn ? history.stuck.code : history.kept[before]?.code
      const text = code === undefined ? answer.text : `${answer.text}\nProof code: ${code}`
      const input = typeof args === "object" && args !== null ? (args as Record<string, unknown>) : {}
      steps.push({ at, tool: name.slice(0, 100), input, ok: answer.ok, answer: text.slice(0, shownAnswer), evidence: history.kept[before]?.evidence.id ?? null })
      return { ...answer, text }
    },
    async close() {
      closed = true
      await watchProduct()
      const why = broken()
      const faults: string[] = []
      const attempt = (does: () => Promise<unknown>) => does().catch((error: unknown) => faults.push(firstLine(error)))
      await attempt(() => surface.close())
      if (computer.recipe.services.length > 0) await attempt(async () => keep("log", "txt", "What the product's services printed.", await serviceLogs(computer)))
      // A missing recording only matters when it was agreed as proof, which the rules check. It is no problem of the product.
      if (faults.length > 0) steps.push({ at: Date.now(), tool: "(the engine clears up)", input: {}, ok: false, answer: faults.join("\n").slice(0, shownAnswer), evidence: null })
      return why
    },
  }
}

/** Shown with the answer that a proof belongs to, so a verdict that was written before that answer cannot hold it. */
const newCode = (): string => randomBytes(4).toString("hex")

async function openSurface({ surface, title, behaviour, given }: Assertion, computer: Computer, keep: Keep, quote: Quote, commands: Commands, sees: boolean, made: OpenWorld | null, zone: string): Promise<Surface> {
  switch (surface) {
    case "web":
      return openWeb(computer, keep, quote, sees, { visitors: given?.visitors ?? [], zone, now: made?.world.now ? made.now : null })
    case "http":
      return openHttp(computer, keep, quote)
    case "cli":
      return openCli(computer, keep, quote, commands, `${title}\n${behaviour}`)
    case "check":
      throw new Error("Nobody uses the product for this. Its own tests show it.")
    case "desktop":
      throw new Error("There is no way to use a desktop product here yet.")
  }
}

async function serviceLogs(computer: Computer): Promise<string> {
  const logs = await Promise.all(computer.recipe.services.map(async ({ name }) => `== ${name} ==\n${(await computer.logs(name, logBytes)) || "(nothing was printed)"}\n`))
  return logs.join("\n")
}

// Waiting until something is so. The factory holds a call for at most 45 seconds, so this asks again until it is so or the time is over.

import { LIMITS, type Client, type ExitCode, type WayCommand, type WayContext } from "../../api/contract"
import { commandsAt, isBuilt, operation, type Input, type Output } from "../../api/operations"
import { NoAnswer } from "../../api/src/client"
import { clock } from "./print"
import { foundIn, printMessages, silentIn } from "./said"

type Waits = Omit<Input<"events.wait">, "seconds">
export type End = { code: ExitCode; data: Output<"events.wait"> }

/** 0 it is so. 1 it failed. 3 a person is needed, unless that is what was waited for. 4 not so yet. */
export const codeOf = (data: Output<"events.wait">, until: Waits["until"]): ExitCode => (!data.reached ? 4 : data.state === "failed" ? 1 : data.state === "needs-you" && until !== "needs-you" ? 3 : 0)

export async function waitFor(c: Pick<WayContext, "terminal" | "flags">, client: Client, input: Waits, atMostMs: number | null, at: string | null = null, /** What stands on the screen already. */ said = ""): Promise<End> {
  const until = atMostMs === null ? Infinity : Date.now() + atMostMs
  const told = new Set<string>()
  let met = false, broke = 0, after = input.after
  for (;;) {
    // Whoever sits there reads at once how it stands, and not only when something has changed.
    const left = until - Date.now(), seconds = !met && !c.flags.json ? 0 : Math.max(0, Math.min(LIMITS.waitSeconds, Math.ceil(left / 1_000)))
    try {
      const data = await client.call("events.wait", { ...input, ...(after ? { after } : {}), seconds })
      met = true; broke = 0
      const found = foundIn(data.now)
      if (!c.flags.json && found?.length) {
        // Messages have a form of their own. Each is told once, when it is whole.
        const fresh = found.filter(message => !message.writing && !told.has(message.id))
        for (const { id } of fresh) told.add(id)
        if (fresh.length && said) c.terminal.say()
        printMessages(c.terminal, fresh, clock)
        if (data.reached) for (const line of silentIn(data.now)) c.terminal.say(commandsAt(line, at))
      } else if (!c.flags.json && data.words && data.words !== said) { said = data.words; for (const line of commandsAt(said, at).split("\n")) c.terminal.say(line) }
      if (data.reached || until - Date.now() <= 0) return { code: codeOf(data, input.until), data }
      // With "changed" it has to be the same place from the first question on, or what happens between two of them is never seen.
      if (input.until === "changed" || input.of.startsWith("room:")) after ??= data.mark
    } catch (error) {
      // A factory that is started anew during hours of waiting is no reason to give up.
      if (!met || !(error instanceof NoAnswer) || until - Date.now() <= 0) throw error
      await Bun.sleep(Math.min(30_000, 1_000 * 2 ** Math.min(broke++, 5), Math.max(0, until - Date.now())))
    }
  }
}

const talks = isBuilt(operation("messages.post"))
export const waitMore = `${talks ? "It also takes a message, until it is answered, a wish, until it is done, and room:everyone, until somebody writes there. " : ""}Ends with 0 when it is done, 1 when it failed, 3 when a person is needed, 4 when the time of --at-most is over. Without --at-most it waits as long as it takes.`
export const waitExamples: WayCommand["examples"] = ["daychain wait G12", "daychain wait G12 --until done --at-most 2h && ./deploy", "daychain wait K7QM", ...(talks ? ["daychain wait m_01J8", "daychain wait room:everyone --at-most 1h"] : [])]

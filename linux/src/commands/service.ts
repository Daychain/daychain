// Talks to the running service of a factory: with systemd about whether it runs, and through its administrator's socket about everything else.

import type { AdminCalls, AdminState, Places, ServerStatus } from "../contract"
import { EXIT_SETTINGS } from "../contract"
import { Stop } from "./entry"
import type { Machine } from "./machine"
import { readLog } from "./log"
import { withAdminSocket } from "./socket"

/** Throws when nobody answers, and the service's own sentence when it refuses. */
export async function ask<Call extends keyof AdminCalls>(where: Places, call: Call, body: AdminCalls[Call]["asks"]): Promise<AdminCalls[Call]["gives"]> {
  const [method, path] = call.split(" ") as [string, string]
  return withAdminSocket(where, async unix => {
    const answer = await fetch(`http://localhost${path}`, {
      // A connection that is kept would be used again for the next path of the same name, and that may be another factory's.
      unix, method, signal: AbortSignal.timeout(10_000), keepalive: false,
      ...(method === "POST" ? { headers: { "content-type": "application/json" }, body: JSON.stringify(body ?? {}) } : {}),
    } as RequestInit)
    const said = await answer.json() as AdminCalls[Call]["gives"] & { error?: string }
    if (!answer.ok) throw new Stop(`The factory refused: ${said.error ?? `answer ${answer.status}`}`)
    return said
  })
}

/** Null when it does not answer. */
export const stateOf = (where: Places): Promise<AdminState | null> => ask(where, "GET /admin/state", null).catch(() => null)

type Unit = { is: ServerStatus["factories"][number]["service"]; /** A mistake in its settings: systemd does not start it again. */ settings: boolean; starts: number }

export async function unitOf(server: Machine, where: Places): Promise<Unit> {
  const { out } = await server.look(["systemctl", "show", where.service, "-p", "ActiveState,SubState,ExecMainStatus,NRestarts"])
  const said = Object.fromEntries(out.split("\n").map((line) => line.split("=", 2))) as Record<string, string | undefined>
  const active = said["ActiveState"]
  return {
    is: active === "active" ? "running" : active === "failed" ? "failed" : active === "activating" || active === "reloading" ? "starting" : "stopped",
    settings: active === "failed" && Number(said["ExecMainStatus"]) === EXIT_SETTINGS,
    starts: Number(said["NRestarts"] ?? 0),
  }
}

/** Waits until the service answers. `was` is the `run` it had before a restart. One that was started again three times will not come up by waiting. */
export async function untilItAnswers(server: Machine, where: Places, was: string | null = null, ms = 60_000): Promise<AdminState> {
  const before = (await unitOf(server, where)).starts
  for (const end = Date.now() + ms; ;) {
    const state = await stateOf(where)
    if (state && state.run !== was) return state
    const unit = await unitOf(server, where)
    if (unit.is === "failed" || unit.starts - before >= 3 || Date.now() > end) throw new Stop(await whyNot(server, where, unit))
    await Bun.sleep(200)
  }
}

export async function whyNot(server: Machine, where: Places, unit: Unit): Promise<string> {
  const [last] = (await readLog(server, where, 20).catch(() => [])).filter((line) => line.text && !line.fromSystemd).slice(-1), said = last ? ` It said: "${last.text}"` : ""
  if (unit.settings) return `A mistake in the settings stopped the factory, and it is not started again by itself.${said}`
  if (unit.is === "stopped") return "The factory is stopped."
  return unit.is === "failed" || unit.starts > 0 ? `The factory does not stay up.${said}` : `The factory does not answer.${said}`
}

/** Lets running steps finish and starts the service again, with its settings and secrets read anew. The service does this by itself once it was asked. */
export async function restartGently(server: Machine, where: Places, say: (text: string) => void, before?: () => void): Promise<void> {
  const state = await stateOf(where)
  if (!state) {
    before?.()
    await server.change(["systemctl", "reset-failed", where.service])
    await server.change(["systemctl", "restart", where.service])
    await untilItAnswers(server, where)
    return
  }
  // Otherwise systemd waits longer after each restart that was asked for, as it does after a crash.
  await server.change(["systemctl", "reset-failed", where.service])
  await ask(where, "POST /admin/restart", null)
  if (state.working) say(`Waiting for ${state.working === 1 ? "one running step" : `${state.working} running steps`} to finish. You can leave: the factory starts again by itself when they are done.`)
  for (let now = await stateOf(where); now?.run === state.run; now = await stateOf(where)) await Bun.sleep(500)
  await untilItAnswers(server, where, state.run)
}

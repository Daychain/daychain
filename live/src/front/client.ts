// How the keeper speaks to the front. A front that does not answer is asked again
// for a moment: it may just be starting.

import type { Asked, Front, FrontRoute, Seconds } from "../../contract"
import { Later, Stop } from "../words"

export function frontAt(o: { admin: string; address: string; port: number; patience?: number }): Front {
  const patience = o.patience ?? 5_000
  async function ask<T>(path: string, init: RequestInit = {}, wait = 5_000): Promise<T> {
    const until = Date.now() + patience
    for (;;) {
      let answer: Response
      try { answer = await fetch(`http://front${path}`, { ...init, unix: o.admin, signal: AbortSignal.timeout(wait) } as RequestInit) } catch (error) {
        if (Date.now() < until) { await Bun.sleep(100); continue }
        throw new Later(`The program that receives visitors does not answer. ${(error as Error).name === "TimeoutError" ? "It took too long." : "It is probably not running."}`)
      }
      const value = (await answer.json()) as T
      if (!answer.ok) throw new Stop(`The program that receives visitors refused the new routes: ${String(value)}`)
      return value
    }
  }
  return {
    set: (routes: FrontRoute[]) => ask<void>("/routes", { method: "PUT", body: JSON.stringify(routes) }),
    quiet: (to, most: Seconds) => ask<boolean>(`/quiet?to=${encodeURIComponent(`${to.address}:${to.port}`)}&most=${most}`, {}, most * 1000 + 5_000),
    asked: after => ask<Asked[]>(`/asked?after=${after}`),
    async visit(host, path) {
      const answer = await fetch(`http://${o.address}:${o.port}${path}`, { headers: { host }, redirect: "manual", signal: AbortSignal.timeout(10_000) })
      return { status: answer.status, body: (await answer.text()).slice(0, 1024 * 1024) }
    },
  }
}

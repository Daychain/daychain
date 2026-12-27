// The administrator's socket: what the commands of a server ask the running service. Whoever can open the file is root or the factory's own user, so
// there is no sign-in. These calls exist nowhere else. What they mean stands in linux/src/contract.ts.

import type { AdminCalls, AdminPerson, AdminState, ErrorBody } from "../../../shell/connect/contract/client-contract"
import { DOOR_HOST } from "../../../shell/connect/contract/client-contract"
import { record } from "../audit"
import { json, Refusal } from "../http/answers"
import { readBody } from "../http/read"
import { codeOf, doorCode, No, no } from "../no"
import type { FactoryIdentity, Log, SettingsNow, Troubles, Work } from "../parts"
import type { PeopleHere } from "../people"
import type { InviteHere } from "../people/book"
import { ROLES } from "../people/roles"
import type { Store } from "../store"
import { factoryHolds } from "./holds"
import { toTrouble } from "./shapes"

type Of = { settings: SettingsNow; people: PeopleHere; identity: FactoryIdentity; work: Work; troubles: Troubles; log: Log; version: string; run: string; home: string; store: Store }
type Gives<C extends keyof AdminCalls> = AdminCalls[C]["gives"]

export function adminCalls({ settings, people, identity, work, troubles, log, version, run, home, store }: Of): (request: Request) => Promise<Response> {
  const { book } = people
  const state = (): AdminState => {
    const [trouble] = troubles.list()
    return {
      key: identity.key, name: settings.now().name, version, run, ready: work.ready(), working: work.working(), waiting: work.waiting(),
      holds: [...new Set([...work.holds(), ...factoryHolds(home)])], trouble: trouble ? toTrouble(trouble) : null, owners: people.owners().map(({ id, name }): AdminPerson => ({ id, name })),
    }
  }
  /** The record says that it was done on the server, because nobody signed in for it. */
  const note = (action: string, target: string, detail: string) => void record(store, { actor: "the server", via: "system", action, target, detail }, Date.now())

  function whomFor(value: unknown): InviteHere["for"] {
    const said = (typeof value === "object" && value !== null ? value : {}) as { device?: unknown; person?: unknown; role?: unknown }
    if (typeof said.device === "string") return { device: said.device }
    const role = ROLES.find(role => role === said.role)
    return typeof said.person === "string" && role ? { person: said.person, role } : no("wrong", `Say whom the code is for: { "device": "<id of a person>" }, or { "person": "<name>", "role": "owner" }.`, { at: "for" })
  }

  const calls: { [C in keyof AdminCalls]: (body: Record<string, unknown>) => Gives<C> } = {
    "GET /admin/state": state,
    "POST /admin/restart"() {
      note("service.restart", "", "")
      work.restartWhenQuiet()
      return state()
    },
    "POST /admin/first-owner"({ name }) {
      const { person, made } = book.firstOwner(typeof name === "string" ? name : no("wrong", "Say the name of the first owner.", { at: "name" }))
      if (made) note("person.add", person.id, `${person.name}, the first owner, made on the server`)
      return { id: person.id, name: person.name }
    },
    "POST /admin/invites"(body) {
      const whom = whomFor(body.for), { invite, code } = book.makeInvite(whom, null, null), person = "device" in whom ? book.get(whom.device)!.name : whom.person
      note("invite.create", invite.id, "device" in whom ? `a further device of ${person}, made on the server` : `${person}, as ${whom.role}, made on the server`)
      return { code: code!, ends: invite.ends, person }
    },
  }

  return async request => {
    try {
      // A page in a browser cannot reach a socket. A program that passes requests on from elsewhere uses another name.
      if (request.headers.get("host") !== DOOR_HOST) return json(403, { error: "This socket only answers to the name localhost.", code: "role" } satisfies ErrorBody)
      const name = `${request.method} ${new URL(request.url).pathname}`, call = Object.hasOwn(calls, name) ? calls[name as keyof AdminCalls] : null
      if (!call) return json(404, { error: "There is no such call.", code: "not-found" } satisfies ErrorBody)
      return json(200, call(request.method === "GET" ? {} : await readBody(request)))
    } catch (error) {
      if (error instanceof No) return json(error.status, { error: error.message, code: doorCode(error.code) } satisfies ErrorBody)
      if (error instanceof Refusal) return json(error.status, { error: error.message, code: doorCode(codeOf(error.status)) } satisfies ErrorBody)
      log.add("error", "admin", `A call on the administrator's socket failed: ${error instanceof Error ? error.message : String(error)}`)
      return json(500, { error: "Something went wrong in the service.", code: "broken" } satisfies ErrorBody)
    }
  }
}

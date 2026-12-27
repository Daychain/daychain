// Addresses that are told what happens here. Everything that goes there leaves the factory, so an owner says yes to the address and to how much.

import type { MakeOwns } from "../kit"
import { refuse } from "../refuse"
import { listed, quote } from "../words"
import { paged, will } from "./shared"

const typesOf = (types: readonly string[]): string => (types.length ? `of these kinds: ${listed(types.map(type => quote(type, 60)))}` : "of every kind")
export const webhookOwns: MakeOwns = kit => {
  const { hooks } = kit, inProjects = (projects: readonly string[] | null | undefined): string => (projects?.length ? `in ${listed(projects.map(id => quote(id, 60)))}` : "in every project")
  const known = (projects: readonly string[] | undefined): void => { for (const [i, id] of (projects ?? []).entries()) if (!kit.o.projects().some(port => port.id === id)) refuse("wrong", `There is no project ${quote(id, 60)}.`, { at: `projects[${i}]` }) }
  return {
    "webhooks.list": { run: async input => paged(hooks.list(), input, hook => hook.id) },
    "webhooks.create": {
      async run(input, at) { known(input.projects); return { data: hooks.create({ url: input.url, types: input.types ?? [], projects: input.projects, full: input.full ?? false, by: kit.actor(at.caller) }), once: ["secret"] } },
      async would(input) {
        hooks.fault(input)
        known(input.projects)
        return will([`Tells this address from now on what happens ${inProjects(input.projects)}: ${quote(input.url, 1_000)}`, `It hears of events ${typesOf(input.types ?? [])}.`, input.full ? "It gets the whole text of each event, with words of agents, people and files." : "It gets only what changed and its number, and no texts."])
      },
    },
    "webhooks.change": {
      run: async input => hooks.change(input.webhook, { url: input.url, types: input.types, on: input.on }),
      async would(input) {
        const hook = hooks.get(input.webhook)
        hooks.fault(input)
        return will([`Changes the webhook to ${quote(hook.url, 1_000)}.`, ...(input.url !== undefined && input.url !== hook.url ? [`From now on this address is told instead: ${quote(input.url, 1_000)}`] : []), ...(input.types ? [`It hears of events ${typesOf(input.types)}. Until now: ${typesOf(hook.types)}.`] : []), ...(input.on === undefined ? [] : [input.on ? "It is switched on." : "It is switched off."])])
      },
      async decides(input) {
        const hook = hooks.get(input.webhook)
        if (input.url !== undefined && input.url !== hook.url) return "Another address is told what happens here."
        // "goal." covers "goal.done". An empty list covers everything.
        const more = input.types && hook.types.length && (!input.types.length || input.types.some(type => !hook.types.some(has => type.startsWith(has.replace(/\*$/, "")))))
        return more ? "The address is told more than until now." : input.on && hook.state === "off" ? "The address is told again what happens here." : null
      },
    },
    "webhooks.renew": { run: async input => ({ data: hooks.renew(input.webhook), once: ["secret"] }), would: async input => will(`Makes a new key for the webhook to ${quote(hooks.get(input.webhook).url, 1_000)}. For a day everything is signed with the old one as well.`) },
    "webhooks.test": { run: async input => hooks.test(input.webhook) },
    "webhooks.deliveries": { run: async input => paged(hooks.deliveries(input.webhook), input, delivery => delivery.id) },
    "webhooks.send_again": { run: async input => hooks.again(input.webhook, input.delivery) },
    "webhooks.remove": { run: async input => hooks.remove(input.webhook) },
  }
}

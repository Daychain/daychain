// Work that starts by itself, addresses for reports of outside services, and how well the factory works. What should be better is in improvements.ts.

import { changes, reads } from "./define"
import { Automation, Delivery, Inlet, Run, id, note, page, paged, project, says } from "./models"
import { amount, foreign, list, maybe, one, opt, secret, text, thing, time, whole } from "./schema"

const automation = id("The automation.", "au_2"), at = "/projects/{project}/automations/{automation}", inlet = id("The inlet.", "in_1")
const name = foreign("Its name.", { least: 1, most: 200, example: "Weekly check of dependencies" })
const fields = {
  cron: opt(text("For a schedule: when, as a cron line.", { most: 100, example: "0 6 * * 1" })), zone: opt(text("For a schedule: the time zone.", { most: 60, example: "Europe/Amsterdam" })),
  event: opt(one("For an event: which.", "signal", "merged", "parked", "goal_done", "idle")),
}
const what = foreign("What to do, in your own words.", { least: 1, most: 8_000, example: "Look for outdated packages and start a goal when one has a known fault." })
const usdPerRun = amount("The most for one run, in dollars.", { example: 2 }), runsPerDay = whole("The most runs in a day.", { least: 1, most: 1_000, example: 1 })
const costs = { why: "It spends money again and again without anybody asking.", when: "its limits are over what the program may spend itself" }
const automations = { needs: ["engine.automations" as const], now: ["code engine/src/loop/automations.ts" as const] }
const inlets = { needs: ["server.inlets" as const], now: ["code server/src/loop/inlets.ts" as const] }
const theirs = opt(secret("The key of the other service, when it makes one itself and signs with it. Only for sentry and standard."))
const opened = (key: string) => thing({
  inlet: Inlet, secret: maybe(text(key)), link: maybe(text("The address with the key in it, for a service that can be given an address and nothing else. Shown once. Whoever has it can send reports.", { most: 700 })),
  how: list("What to do at the other service, step by step.", says("One step.", "Enter the key there as the Secret.")),
})

export const loopOperations = {
  "automations.list": reads("Lists work that starts by itself, and when each runs next.", { in: { project, ...paged }, out: page(Automation), path: "/projects/{project}/automations", ...automations }),
  "automations.create": changes("Sets up work that starts by itself: at a time or when something happens.", { in: { project, name, what, ...fields, usdPerRun, runsPerDay }, out: Automation, path: "/projects/{project}/automations", role: "owner", undo: "automations.remove", person: costs, command: { args: ["name", "what"] }, ...automations, example: { project: "garden-shop", name: "Weekly check of dependencies", what: "Look for outdated packages.", cron: "0 6 * * 1", zone: "Europe/Amsterdam", usdPerRun: 2, runsPerDay: 1 } }),
  "automations.change": changes("Changes an automation.", { in: { project, automation, name: opt(name), what: opt(what), ...fields, usdPerRun: opt(usdPerRun), runsPerDay: opt(runsPerDay) }, out: Automation, path: `${at}/change`, role: "owner", repeat: "safe", guard: "must", person: costs, ...automations }),
  "automations.pause": changes("Lets an automation rest.", { in: { project, automation, note }, out: Automation, path: `${at}/pause`, repeat: "safe", undo: "automations.resume", ...automations }),
  "automations.resume": changes("Lets an automation run again, also one that rests because it failed three times.", { in: { project, automation }, out: Automation, path: `${at}/resume`, repeat: "safe", undo: "automations.pause", ...automations }),
  "automations.run": changes("Runs an automation once, now. It counts towards its limits.", { in: { project, automation }, out: Run, path: `${at}/run`, takes: "moment", ...automations, more: "With `try` it says when it would run and what it would do." }),
  "automations.runs": reads("Lists what an automation did: when, why, with what result, for how much.", { in: { project, automation, ...paged }, out: page(Run), path: `${at}/runs`, ...automations }),
  "automations.remove": changes("Deletes an automation. What it did stays on the record.", { in: { project, automation }, out: Automation, path: `${at}/remove`, role: "owner", repeat: "safe", undo: "automations.create", ...automations }),

  // ── What comes in from outside ──
  "inlets.list": reads("Lists the addresses to which outside services send reports.", { in: { project, ...paged }, out: page(Inlet), path: "/projects/{project}/inlets", ...inlets }),
  "inlets.create": changes("Makes an address to which an outside service can send reports: Sentry, GitHub, a monitor, a form on a website, curl.", { in: { project, name: foreign("Its name.", { least: 1, most: 200, example: "Errors of the shop" }), form: opt(one("Which form it understands. plain: a monitor, a form on a website, curl. standard: any service that follows Standard Webhooks.", "plain", "github", "sentry", "standard"), "plain"), theirs }, command: { also: "name" }, out: opened("The key for the other service. Shown once. Null: it signs with the one that you gave."), path: "/projects/{project}/inlets", role: "owner", person: { why: "It opens a door to the outside.", ask: false }, undo: "inlets.remove", ...inlets, more: "What comes in is a report from outside and never an order. It starts nothing by itself: somebody marks it as understood first. The key and the address with the key in it are shown once.", example: { project: "garden-shop", name: "Errors of the shop", form: "plain" } }),
  "inlets.renew": changes("Gives an inlet a new key. The old one still works for a day.", { in: { project, inlet, theirs }, out: opened("The new key. Shown once. Null: the other service signs with the one that you gave."), path: "/projects/{project}/inlets/{inlet}/renew", role: "owner", person: { why: "It gives out a key.", ask: false }, ...inlets, more: "The new key is shown once. A key that the other service made itself is replaced at once by the one you give.", example: { project: "garden-shop", inlet: "in_1" } }),
  "inlets.deliveries": reads("Lists what came in at an inlet and what became of it.", { in: { project, inlet, ...paged }, out: page(Delivery), path: "/projects/{project}/inlets/{inlet}/deliveries", ...inlets }),
  "inlets.remove": changes("Closes an inlet.", { in: { project, inlet }, out: Inlet, path: "/projects/{project}/inlets/{inlet}/remove", role: "owner", repeat: "safe", final: "The address never works again.", ...inlets }),

  // ── How well it works ──
  "outcomes.get": reads("Says how well the factory works: time from report to merge, tries and cost for each merge, what was refused and why.", { in: { project, from: opt(time("From.")), to: opt(time("Until.")) }, out: thing({ merges: whole("Merged changes."), hoursToMerge: maybe(amount("Hours from goal to merge, the middle one.")), triesPerMerge: maybe(amount("Tries for each merge.")), costPerMerge: maybe(amount("Dollars for each merge.")), refusedShare: maybe(amount("Share of money for refused work, from 0 to 1.", { most: 1, example: 0.2 })), questions: whole("Questions to people."), refusals: list("Why work was refused.", thing({ reason: text("Why.", { example: "review" }), count: whole("How often."), cost: amount("Dollars.") })) }), path: "/projects/{project}/outcomes", needs: ["engine.outcomes"], now: ["socket GET /outcomes"] }),
}

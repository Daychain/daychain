// Nothing in Daychain is without an operation, and nothing in the catalogue points at something that is not there.

import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { expect, test } from "bun:test"
import { commands } from "../../cli/src/commands"
import { SERVER_COMMANDS } from "../../linux/src/contract"
import { SCREEN_CALLS } from "../../shell/connect/contract/client-contract"
import { all, commandName, isName, type Today } from "../operations"
import { apart } from "../operations/coverage"
import { EVENT_TYPES, WORK } from "../contract"

const root = join(import.meta.dir, "../.."), read = (file: string): string => readFileSync(join(root, file), "utf8")
const said = new Set<string>(all.flatMap(([, it]) => it.now)), covered = (way: string): boolean => said.has(way) || Object.hasOwn(apart, way)

/** Wherever the service declares a route. A file that is moved or added is found by itself. */
const routes = [...new Set([...new Bun.Glob("**/*.ts").scanSync(join(root, "server/src"))].sort().flatMap(file => [...read(`server/src/${file}`).matchAll(/(?:^\s+|return |[[,] ?)(GET|POST|PUT|PATCH|DELETE)\("(\/api\/[^"]+)"/gm)].map(([, method, path]) => `http ${method} ${path}`)))]
const sockets = [...new Set(["engine/src/serve.ts", "engine/src/look/serve.ts"].flatMap(file => [...read(file).matchAll(/^\/\/\s+GET\s+(\/[\w/:]+)/gm)].map(([, path]) => `socket GET ${path}`)))]
const engineText = read("engine/src/contract.ts"), actions = [...engineText.slice(engineText.indexOf("export type EngineAction ="), engineText.indexOf("export type ActionResult")).matchAll(/kind: ((?:"[\w.]+"(?: \| )?)+)/g)].flatMap(([, kinds]) => kinds!.split(" | ").map(kind => `engine ${kind.replaceAll('"', "")}`))
const words = [...commands.map(it => it.name), ...SERVER_COMMANDS].map(name => `cli ${name}`)

test("the lists were found", () => {
  expect(routes.length).toBeGreaterThanOrEqual(50)
  expect(sockets.length).toBeGreaterThanOrEqual(26)
  expect(actions.length).toBeGreaterThanOrEqual(20)
  expect(words.length).toBeGreaterThanOrEqual(24)
})

test("every route, every reading and action of the engine and every command has an operation", () => {
  expect([...routes, ...sockets, ...actions, ...words].filter(way => !covered(way))).toEqual([])
})

test("every call the app may make has an operation", () => {
  const today = new Set(routes.map(route => route.replace(/:\w+/g, "*")))
  expect(SCREEN_CALLS.map(call => call as string).filter(call => !today.has(`http ${call}`) && !covered(`screen ${call}`))).toEqual([])
})

test("the catalogue points only at what is there", () => {
  const known = new Set([...routes, ...sockets, ...actions, ...words]), native = read("shell/connect/contract/client-contract.ts")
  const there = (way: string): boolean => {
    const [kind, ...rest] = way.split(" "), what = rest.join(" ")
    if (kind === "code") return existsSync(join(root, what))
    if (kind === "screen") return (SCREEN_CALLS as readonly string[]).includes(what) || native.includes(what.split(/[ /*]+/).filter(Boolean).at(-1)!)
    return known.has(way)
  }
  expect([...said, ...Object.keys(apart)].filter(way => !there(way))).toEqual([])
  expect((Object.keys(apart) as Today[]).filter(way => said.has(way))).toEqual([])
})

// Everything somebody can do in Daychain, does in another tool, or was asked for, as it was collected before the catalogue was written.
const asked: Record<string, string> = {
  factories: "factories.list factories.add factories.rename factories.switch factories.remove factory.health factory.identity factory.status factory.start factory.stop factory.install factory.move",
  projects: "projects.list projects.get projects.create projects.setup projects.result projects.place projects.archive projects.remove projects.rename",
  holds: "work.pause work.resume goals.pause work.hand_over work.take work.return products.open products.remark",
  goals: "goals.list goals.get goals.create goals.cancel goals.change goals.move goals.finish goals.resume contracts.get contracts.list contracts.agree contracts.propose plans.get plans.approve plans.reject",
  tasks: "tasks.list tasks.get tasks.create tasks.move tasks.retry tasks.cancel tasks.change tasks.split tasks.depend tasks.assign tasks.why attempts.list attempts.get attempts.compare attempts.story attempts.brief attempts.forget",
  live: "agents.list agents.watch agents.screen agents.terminal agents.files agents.browser agents.take_over agents.give_back agents.message agents.stop",
  changes: "changes.list changes.diff changes.approve merges.approve changes.send_back comments.add comments.settle findings.list findings.settle changes.explain changes.undo",
  proof: "proof.list proof.get proof.verify validations.run checks.run",
  publishing: "publishing.connect publishing.open publishing.status publishing.settle publishing.scan releases.list releases.get releases.prepare releases.word releases.go_live releases.refuse releases.watch releases.roll_back places.list places.get places.look places.create places.change places.remove places.stop places.start places.allow_alone places.logs domains.add domains.check domains.remove copies.list copies.create copies.check copies.restore",
  questions: "questions.list questions.answer questions.withdraw questions.correct questions.assign questions.remind approvals.get approvals.give approvals.withdraw proposals.list proposals.confirm proposals.dismiss",
  messages: "messages.list messages.post messages.change messages.remove messages.react messages.read files.send channels.create channels.change channels.join channels.leave channels.archive",
  orchestrator: "chats.list chats.create chats.get chats.send chats.stop chats.change chats.remove chats.export",
  people: "me.get people.list people.change_role people.remove people.assign invites.create invites.list invites.withdraw invites.accept devices.list devices.sign_out tokens.list tokens.create tokens.revoke programs.create programs.renew programs.change programs.stop",
  models: "models.list models.name models.try providers.add providers.change providers.remove providers.test accounts.list accounts.sign_in routing.get routing.set breakers.list breakers.reset",
  parts: "parts.list parts.get parts.create parts.change parts.remove parts.eject parts.test scorers.run benchmarks.run imports.add imports.remove imports.update parts.upgrade rules.list wishes.list wishes.add wishes.build wishes.settle wishes.undo wishes.usage library.list library.save library.use library.remove settings.get settings.set settings.reset settings.list autonomy.set history.list history.back",
  loop: "automations.create automations.run automations.pause automations.resume automations.list automations.change automations.remove automations.runs inlets.create inlets.renew inlets.deliveries signals.report signals.list improvements.list improvements.get improvements.edit improvements.start improvements.decline improvements.open improvements.place improvements.join improvements.unjoin improvements.sort improvements.verdict lessons.list lessons.propose lessons.adopt lessons.measure lessons.retire issues.create issues.list issues.link issues.sync issues.preview outcomes.get projects.readiness",
  extensions: "connectors.find connectors.add connectors.test connectors.change connectors.remove connectors.allow plugins.find plugins.look plugins.install plugins.update plugins.switch plugins.remove secrets.list secrets.set secrets.prepare secrets.change secrets.sign_in secrets.remove secrets.test secrets.used",
  memory: "memory.find memory.get memory.write memory.retire memory.adopt memory.dispute memory.restore",
  records: "decisions.list records.list records.export records.commands records.outside shares.create shares.list shares.end search.all spending.get spending.split spending.forecast spending.export limits.get limits.set notices.settings notices.change notices.list notices.read notices.mute",
  running: "factory.doctor trouble.list factory.restart updates.check updates.install updates.go_back backups.create backups.list backups.check backups.restore logs.read",
  calls: "events.stream events.wait events.since webhooks.create webhooks.list webhooks.remove calls.get calls.read calls.run operations.find operations.get jobs.get jobs.stop",
}
test("nothing that was asked for is missing", () => {
  expect(Object.values(asked).flatMap(line => line.split(" ")).filter(name => !isName(name))).toEqual([])
})

test("the lists in the contract name what is there", () => {
  expect(WORK.filter(start => !all.some(([name]) => name.startsWith(start)))).toEqual([])
  expect(new Set(EVENT_TYPES).size).toBe(EVENT_TYPES.length)
  expect(new Set(all.map(([name]) => commandName(name))).size).toBe(all.length)
})

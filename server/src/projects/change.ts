// Everything about a factory that can be changed by a call: its workers, skills and computers, the models of each role, where models come from, what
// it builds on, its settings, its saved requests, and the way back to an earlier version. Nobody has to open a file for any of it. Each of them only
// works the change out here. shape.ts shows it, asks for the yes and writes it.

import type { Handlers } from "../../../api/contract"
import type { Input, Output } from "../../../api/operations"
import { quote } from "../../../api/src/words"
import { settingOf } from "../../../extend/settings"
import { typedValue } from "../../../extend/src/commands/settings"
import { changeSetting, changeSettings, explain, shows, titled } from "../../../extend/src/settings/index"
import type { Ask, Change, ChoiceKey, Choice, ModelChoice, Principal, Provider, Resolution, Value, Where } from "../../../factory/src/contract"
import { weaker } from "../../../factory/src/guard"
import { addImport, back, edit, eject, fillRequest, history, make, naming, protections, remove, removeImport, requests, resolve, saveRequest, updateImports, upgrade } from "../../../factory/src/index"
import { spelled } from "../../../factory/src/models"
import { no } from "../no"
import { pageOf } from "../page"
import { keeperOf, partIn, refOf, settingVersion } from "./factory"
import { one } from "./handlers"
import { type Projects, valueOf } from "./index"
import { type Plan, type Shaping, shaping } from "./shape"

type Kind = Output<"parts.get">["kind"]
type Pick = Input<"routing.set">["picks"][number]
type Layer = NonNullable<Input<"settings.set">["layer"]>
const choiceIn = ({ program, provider, model, effort }: Pick): ModelChoice => ({ harness: program === "claude-code" ? "claude" : program, provider, model, effort })
const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1)

export function changeHandlers({ projects }: { projects: Projects }): Handlers {
  const way = shaping(projects), whereOf = (id: string | undefined): Where => projects.where(one(projects, id)) ?? no("not-now", "This project is not set up yet. It needs a few answers first.")
  /** `would` and `decides` as they are, and what `run` gives in the form of its own operation. */
  const giving = <I, O>(shape: Shaping<I>, out: (input: I) => Promise<O>) => ({ ...shape, run: async (input: I, at: Parameters<Shaping<I>["run"]>[1]) => { await shape.run(input, at); return out(input) } })
  const seenPart = async (where: Where, { kind, name }: { kind: Kind; name: string }) => { const part = await partIn(where, kind, name); return { version: part.version!, now: part } }
  const seenSetting = async (where: Where, { key }: { key: string }) => { const { settings } = await resolve(where), found = settings.find(item => item.key === key); return { version: settingVersion(found), now: found ? { key, value: found.value } : null } }
  /** Without an id it gets one from its title, which only the change itself knows. */
  const saving = (tell: (id: string) => void = () => {}) => way<Input<"library.save">>({
    message: ({ title }) => `Save the request "${title}"`,
    async work(where, { id, title, text }) { const made = valueOf(await saveRequest(where, { ...(id === undefined ? {} : { id }), title, text })); tell(made.id); return { change: made.change } },
  })

  return {
    // ── Parts ──
    "parts.create": way({
      message: ({ kind, name }) => `Add the ${kind} ${name}`,
      async work(where, { kind, name, text, about, says, picks, roles, step }, by) {
        if (kind !== "worker" && kind !== "skill" && kind !== "runner") return no("not-built", `Daychain cannot make a ${kind} yet. It can make a worker, a skill or a runner.`, { at: "kind" })
        const words = { ...(about !== undefined && { about }), ...(says !== undefined && { says }), ...(picks && { models: picks.map(choiceIn) }), ...(roles && { roles }) }, said = Object.keys(words).length > 0
        if (text !== undefined && said) no("wrong", "Give the whole file, or say what it is for and what it does. Not both.", { at: "text" })
        const change = valueOf(await make(where, kind, name, text ?? (said ? words : undefined)))
        if (step === undefined) return { change, given: true }
        if (kind !== "worker") no("wrong", "Only a worker does a step of the work.", { at: "step" })
        const place = await stepIn(where, step)
        return { change: valueOf(await changeSettings(where, [[place, name]], by, { ...change, says: change.says.filter(line => !line.startsWith("Nobody uses it yet.")) })).change, given: true }
      },
    }),
    "parts.change": way<Input<"parts.change">>({ message: ({ kind, name }) => `Change the ${kind} ${name}`, seen: seenPart, work: async (where, { kind, name, text }) => ({ change: valueOf(await edit(where, refOf(kind, name), text)).change }) }),
    "parts.remove": way({ message: ({ kind, name }) => `Take the ${kind} ${name} away`, work: async (where, { kind, name }) => ({ change: valueOf(await remove(where, refOf(kind, name))).change }) }),
    "parts.eject": way({ message: ({ kind, name }) => `Copy the ${kind} ${name}`, work: async (where, { kind, name }) => ({ change: valueOf(await eject(where, refOf(kind, name.replace(/^@[^/]+\//, "")))), copy: true }) }),
    "parts.upgrade": way({ message: () => "Upgrade the factory files", work: async where => { const { from, to, differences, ejected, change } = valueOf(await upgrade(where)); return { change: { files: change.files, says: [`From Daychain ${from} to ${to}.`, ...differences.flatMap(({ says }) => says), ...ejected.flatMap(({ says }) => says), ...change.says] } } } }),

    // ── What it builds on ──
    "imports.add": way({ message: ({ source }) => `Build on ${source}`, work: async (where, { source }) => ({ change: await added(where, source) }) }),
    "imports.update": way({ message: () => "Update what the factory builds on", work: async (where, { source }) => ({ change: valueOf(await updateImports(where, source === undefined ? null : aliasOf(await resolve(where), source))) }) }),
    "imports.remove": way({ message: ({ source }) => `Do not build on ${source} any more`, work: async (where, { source }) => ({ change: valueOf(await removeImport(where, aliasOf(await resolve(where), source))) }) }),

    // ── Models ──
    "providers.add": way({
      message: ({ name }) => `Add the model service ${name}`,
      async work(where, { name, speaks, url, secret, local }, by) {
        if (providersIn(await resolve(where))[name]) no("wrong", `There is a model service ${JSON.stringify(name)} already. providers.change changes it.`, { at: "name" })
        return { change: await inFiles(where, `providers.${name}`, { speaks, url, ...(secret ? { key: secret } : {}), ...(local ? { local } : {}) }, by) }
      },
    }),
    "providers.change": way({
      message: ({ name }) => `Change the model service ${name}`,
      async work(where, { name, url, secret }, by) {
        const now = providersIn(await resolve(where))[name] ?? no("not-found", `The files of this factory name no model service ${JSON.stringify(name)}.`, { at: "name" })
        if (url === undefined && secret === undefined) no("wrong", "Say what is to be different: its address or the name of its key.")
        return { change: await inFiles(where, `providers.${name}`, { ...now, ...(url === undefined ? {} : { url }), ...(secret === undefined ? {} : { key: secret }) } as Record<string, Value>, by) }
      },
    }),
    "providers.remove": way({ message: ({ name }) => `Take the model service ${name} away`, work: async (where, { name }, by) => ({ change: await inFiles(where, `providers.${name}`, undefined, by) }) }),
    "routing.set": way({
      message: ({ role }) => `Change the models of ${role}`,
      async work(where, { role, picks }, by) {
        const { asked, inForce, settings } = await resolve(where), crew = (asked ?? inForce)?.crew ?? no("not-now", "The factory files cannot be read. settings.check says why.")
        const worker = (Object.hasOwn(crew, role) ? crew[role as keyof typeof crew].worker : null) ?? no("not-found", `There is no role ${JSON.stringify(role)}. There are: ${Object.keys(crew).join(", ")}.`, { at: "role" })
        const [first, ...stronger] = picks.map(pick => spelled(choiceIn(pick)) as unknown as Value), ladder = settings.find(({ key }) => key === `workers/${worker}/ladder`)?.value, also = Object.entries(crew).filter(([name, seat]) => name !== role && seat.worker === worker).map(([name]) => name.replaceAll("_", " "))
        const { change } = valueOf(await changeSettings(where, [[`workers/${worker}/model`, first], ...(stronger.length || (Array.isArray(ladder) && ladder.length) ? [[`workers/${worker}/ladder`, stronger] as const] : [])], by))
        return { change: { ...change, says: [...(change.files.length ? change.says : [`These are the models of ${role.replaceAll("_", " ")} already.`]), ...(also.length ? [`The same worker also does this, with the same models: ${also.join(", ")}.`] : [])] } }
      },
    }),
    "models.name": way({
      message: ({ name }) => `Say what the model ${name} is`,
      async work(where, { name, pick }) {
        const choice = choiceIn(pick), provider = pick.provider === null ? null : providersIn(await resolve(where))[pick.provider] ?? no("not-found", `The files of this factory name no model service ${JSON.stringify(pick.provider)}. providers.add adds one.`, { at: "pick" })
        const { says, asks } = await renamed(projects, where, name, { choice, provider })
        return { change: { files: [], says: [`On this computer "${name}" means ${modelText(choice)}, wherever the files of a factory say it.`, ...(says.length ? says : ["No factory here says that name yet."])] }, name: { name, choice, provider }, asks, why: says.length ? "Work that goes by this name gets other models." : null }
      },
    }),

    // ── Settings ──
    "settings.set": way<Input<"settings.set">>({ message: ({ key }) => `Change ${key}`, seen: seenSetting, work: (where, { key, value, layer }, by) => setTo(where, key, value as Value, layer, by) }),
    "settings.reset": way({ message: ({ key }) => `Take back ${key}`, work: (where, { key, layer }, by) => setTo(where, key, undefined, layer, by) }),

    // ── Versions ──
    "history.list": { run: async ({ project, after, limit }) => pageOf((await history(whereOf(project))).map(({ id, at, says, counted, now }) => ({ id: short(id), at, says, counted, now })), { after, limit }) },
    "history.back": way({
      message: () => "Go back to an earlier version of the factory",
      async work(where, { version }) {
        const all = version === undefined ? [] : (await history(where)).filter(({ id }) => short(id).startsWith(version.replace(/^sha256:/, "")))
        if (version !== undefined && all.length !== 1) no("not-found", all.length ? "Several versions begin like this. Give more of it." : "There is no such version here. history.list shows them.", { at: "version" })
        return { change: valueOf(await back(where, all[0]?.id ?? null)).change }
      },
    }),

    // ── Saved requests ──
    "library.list": {
      async run({ project, find, after, limit }) {
        const words = find?.trim().toLowerCase(), all = (await requests(whereOf(project))).filter(({ title, text }) => !words || `${title}\n${text}`.toLowerCase().includes(words))
        return pageOf(all.map(item => ({ ...item, from: "factory" as const })), { after, limit })
      },
    },
    "library.save": {
      ...saving(),
      async run(input, at) {
        let saved = ""
        await saving(id => { saved = id }).run(input, at)
        const it = (await requests(whereOf(input.project))).find(({ id }) => id === saved)
        return it ? { ...it, from: "factory" } : no("broken", "It was saved and cannot be read.")
      },
    },
    "library.use": {
      async run({ project, id, blanks = [] }) {
        const filled = Object.fromEntries(blanks.map(blank => { const at = blank.indexOf("="); return at > 0 ? [blank.slice(0, at).trim(), blank.slice(at + 1)] : no("wrong", "Write each blank as name=words.", { at: "blanks" }) }))
        return { text: valueOf(await fillRequest(whereOf(project), id, filled)) }
      },
    },
    "library.remove": giving(way<Input<"library.remove">>({ message: ({ id }) => `Delete the saved request ${id}`, work: async (where, { id }) => ({ change: valueOf(await remove(where, `requests/${id}`)).change }) }), async () => ({ ok: true })),
  }
}

// ── Working out ──────────────────────────────────────────────────────────────

const short = (id: string): string => id.replace(/^sha256:/, "").slice(0, 16)
const providersIn = ({ settings }: Resolution): Record<string, Provider> => Object.fromEntries(settings.filter(({ key }) => /^providers\.[^/]+$/.test(key)).map(({ key, value }) => [key.slice("providers.".length), value as unknown as Provider]))

/** One value in the files. Undefined: what these files say goes, and what is below counts again. */
async function inFiles(where: Where, key: string, value: Value | undefined, by: Principal): Promise<Change> {
  const step = valueOf(await changeSetting(where, key, value, by, { files: true }))
  return step.by === "files" ? step.change : no("refused", `${key} is not kept in the files of a factory.`)
}

/** At the level that was named, or else where it counts: in the files, where the whole team has it, unless an owner chose something here before. */
async function setTo(where: Where, key: string, given: Value | undefined, layer: Layer | undefined, by: Principal): Promise<Plan> {
  const setting = settingOf(key)
  if (!setting) return { change: await inFiles(where, key, given, by) }
  const keeper = keeperOf(setting, key), resolution = await resolve(where), { settings, asked, inForce } = resolution, fixed = explain(resolution, key)?.fixed, found = settings.find(item => item.key === key), value = typeof given === "string" ? typedValue(setting, given) : given
  if (keeper) no("refused", `"${setting.title}" is not part of the factory's files. ${keeper}`, { at: "key" })
  if (fixed && !found?.followed) no("refused", `"${setting.title}" cannot be changed. ${fixed}`, { at: "key" })
  if (layer === "organization" || layer === "machine") no("refused", layer === "machine" ? "The rules of this computer hold for every factory on it. Only whoever looks after the computer changes them." : "What your organization has fixed is changed in its own factory, and never in one that builds on it.", { at: "layer" })
  if (layer === "person" && !setting.quick) no("wrong", `"${setting.title}" is the same for everybody, so it stands in the files. Leave the level out.`, { at: "layer" })
  if (layer === "project" && !setting.key.startsWith("<project>/") && ((asked ?? inForce)?.projects.length ?? 0) > 1) no("wrong", `"${setting.title}" is the same for every project of this factory. Leave the level out.`, { at: "layer" })
  const made = await changeSetting(where, key, value, by, { files: layer !== "person" && !(layer === undefined && found?.origin.chosen) }), [fault] = made.ok ? [] : made.problems
  // Doing it twice is the same as once, and no fault.
  if (fault && /^it is .* already$/.test(fault.what)) return { change: { files: [], says: [`${titled(setting, key)}: ${fault.what}. ${fault.fix}`] } }
  const step = valueOf(made)
  if (step.by === "files") return { change: step.change }
  if (step.by === "elsewhere") return no("refused", `"${setting.title}" is not part of the factory's files.`, { at: "key" })

  const before = found?.value ?? setting.standard, next = step.value ?? found?.under[0]?.value ?? setting.standard, name = titled(setting, key), guard = protections[key as keyof typeof protections]
  if (step.value !== null && JSON.stringify(before) === JSON.stringify(next)) return { change: { files: [], says: [`${name}: it is ${shows(setting, before)} already.`] } }
  const why = weaker(guard.stricter, next, before).length ? `${capital(guard.label)}. ${guard.risk}` : null
  return {
    change: { files: [], says: [`${name}: ${shows(setting, before)} becomes ${shows(setting, next)}.`, setting.does, step.value === null ? "What was chosen for this computer goes, and the files count again." : "It is chosen for this computer, stands in no file and counts more than the files.", ...(why ? [guard.risk] : [])] },
    choice: { key: key as ChoiceKey, value: step.value as Choice["value"] | null, by }, why,
  }
}

const modelText = (choice: ModelChoice): string => `${shows({ holds: { is: "model" } }, spelled(choice) as unknown as Value)}${choice.provider ? `, from ${choice.provider}` : ""}`
/** A name holds for every factory of this computer. So this says for each project who gets other models by it, and whoever judges stands first. `asks`: what the owner of this factory says yes to with it. */
async function renamed(projects: Projects, where: Where, name: string, from: { choice: ModelChoice; provider: Provider | null }): Promise<{ says: string[]; asks: Ask[] }> {
  const trees = new Map<string, string[]>(), judges: string[] = [], makers: string[] = [], waits: string[] = [], text = (picks: readonly ModelChoice[]): string => picks.map(modelText).join(", then ") || "nobody"
  for (const { tree, name, archived } of projects.rows()) if (tree && archived === null) trees.set(tree, [...(trees.get(tree) ?? []), quote(name, 80)])
  let own: Ask[] = []
  for (const [tree, called] of trees) {
    const { roles, asks, problems: [fault] } = valueOf(await naming({ ...where, tree }, name, from)), names = called.join(" and "), same = new Map<string, string[]>()
    if (fault) no("refused", `The factory of ${names} could not work with it: ${fault.what}. ${fault.fix}`, { at: "pick" })
    for (const { role, judges, before, after } of roles) { const line = `${judges ? "judges" : "works"}|${text(before)} becomes ${text(after)}.`; same.set(line, [...(same.get(line) ?? []), role.replaceAll("_", " ")]) }
    for (const [line, who] of same) { const [does, change] = [line.slice(0, line.indexOf("|")), line.slice(line.indexOf("|") + 1)]; (does === "judges" ? judges : makers).push(`Who ${does} in ${names} (${who.join(", ")}): ${change}`) }
    if (tree === where.tree) own = asks
    else if (asks.length) waits.push(`In ${names} an owner has to say yes to that as well. Until then everything goes on there as it was.`)
  }
  return { says: [...judges, ...makers, ...waits], asks: own }
}

async function stepIn(where: Where, step: string): Promise<string> {
  const all = (await resolve(where)).settings.flatMap(({ key }) => /^blueprint\/([^/]+)\/worker$/.exec(key)?.[1] ?? []), wanted = step.trim().toLowerCase().replace(/[\s-]+/g, "_"), found = all.find(name => name === step || name === wanted)
  return `blueprint/${found ?? no("not-found", `There is no step ${JSON.stringify(step)}. There are: ${all.join(", ")}.`, { at: "step" })}/worker`
}

/** "acme/shared@v2 standard workers/coder": where it is, and after it which bundles and parts are wanted. Without a word about that it is the bundle "standard". */
async function added(where: Where, said: string): Promise<Change> {
  const [source = "", ...wanted] = said.trim().split(/\s+/), alias = /([^/:@]+)(?:@[^@]*)?$/.exec(source)?.[1]?.replace(/\.git$/, "").replace(/[^\w-]+/g, "-").replace(/^[-_]+|[-_]+$/g, "") || no("wrong", "Write it as owner/repository@version.", { at: "source" })
  if (wanted.length) return valueOf(await addImport(where, alias, { source, path: "", bundles: wanted }))
  const shown = valueOf(await addImport(where, alias, { source, path: "", bundles: [] }))
  if (shown.says.some(line => line.startsWith("the bundle standard "))) return valueOf(await addImport(where, alias, { source, path: "", bundles: ["standard"] }))
  return no("wrong", `Say what you want of it, after the address: ${source} <bundle or part>. ${shown.says.join(" ")}`, { at: "source" })
}
/** By its short name, or by its address as imports.list shows it. */
function aliasOf(resolution: Resolution, said: string): string {
  const all = (resolution.asked ?? resolution.inForce)?.sources ?? [], plain = said.replace(/ \(.*\)$/, "").replace(/@[^@/]*$/, ""), found = all.find(item => item.alias === said) ?? all.find(item => item.alias !== null && (item.source === plain || item.source.endsWith(`:${plain}`)))
  return found?.alias ?? no("not-found", `This factory does not build on ${JSON.stringify(said)}. It builds on: ${all.map(({ source }) => source).join(", ") || "nothing else"}.`, { at: "source" })
}

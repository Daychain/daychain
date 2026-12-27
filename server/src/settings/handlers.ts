// What people and programs can ask about the service itself: its settings, what is wrong, its log, a report for somebody who helps, and one part of
// it started again.

import { realpathSync, statSync } from "node:fs"
import { arch, platform, release } from "node:os"
import { isAbsolute } from "node:path"
import type { Handlers } from "../../../api/contract"
import { ConfigError } from "../config"
import type { Engines } from "../engines/index"
import type { Images } from "../engines/images"
import type { ServiceLog } from "../log"
import { no } from "../no"
import { pageOf } from "../page"
import type { Jobs, Settings, TroubleNow, Troubles } from "../parts"
import { type Projects } from "../projects/index"
import type { ServiceSettings } from "./index"

export type SettingHandlerOptions = { settings: ServiceSettings; log: ServiceLog; troubles: Troubles; projects: Projects; engines: Engines; images: Images; jobs: Jobs; version: string; home: string }

const troubleOut = ({ id, what, next, fix, since, fixes }: TroubleNow) => ({ id, what, next, fix, since, fixes })
/** The log goes on from a line and not from a place in a list, because it grows while somebody reads it. */
const lineIn = (after: string): number => { const found = /^p_(\d{1,15})$/.exec(after); return found ? Number(found[1]) : no("wrong", "That is not a part of this list. Give the `next` of the last answer.", { at: "after" }) }
/** So many lines of the log go into a report. */
const LINES = 200

const SAYS = { zone: "Time zone", port: "Port", address: "Address from outside", computersMb: "Memory for closed computers, in MB", bind: "Address it listens on", hosts: "More names it answers to", localSignIn: "The app on this computer is signed in by itself", updatesFrom: "Address for newer versions", copiesIn: "Folder for the copies", copiesKept: "For how many days copies stay" }, CHANGED = Object.keys(SAYS) as (keyof typeof SAYS)[]

export function settingHandlers({ settings, log, troubles, projects, engines, images, jobs, version, home }: SettingHandlerOptions): Handlers {
  const change = (to: Partial<Settings>) => { try { return settings.change(to) } catch (error) { if (error instanceof ConfigError) return no("wrong", error.message.replace(/^.*config\.json: /, "")); throw error } }
  /** It has to be there, because a folder that is made for a disk that is not connected fills the wrong disk. */
  function folderForCopies(folder: string): void {
    if (settings.now().admin) no("not-now", "On a server its administrator decides where the copies go: /var/backups/daychain, or the disk that is mounted there.", { at: "copiesIn" })
    if (!isAbsolute(folder) || !statSync(folder, { throwIfNoEntry: false })?.isDirectory()) no("wrong", `There is no folder ${folder} on the factory's computer. Connect the disk that it is on, or make the folder first.`, { at: "copiesIn" })
    if (`${realpathSync(folder)}/`.startsWith(`${realpathSync(home)}/`)) no("wrong", "That folder is in the data of the factory itself, so the copies would be gone together with it. Take one on another disk.", { at: "copiesIn" })
  }
  return {
    "factory.settings": { run: async () => { const { zone, port, address, computersMb, bind, hosts, localSignIn, updatesFrom, copiesIn, copiesKept } = settings.now(); return { zone, port, address, computersMb, bind, hosts: hosts.filter(name => !address || name !== new URL(address).hostname), localSignIn, updatesFrom, copiesIn, copiesKept } } },
    "factory.change_settings": {
      async run(input) {
        if (input.copiesIn) folderForCopies(input.copiesIn)
        const asked = Object.fromEntries(CHANGED.filter(name => input[name] !== undefined).map(name => [name, input[name]])), { now, afterRestart } = change(asked)
        // A new address is one more name the service answers to. That follows from it, and nobody changed it.
        const theirs = (names: string[]) => names.filter(name => asked[name] !== undefined)
        if (now.length || afterRestart.length) log.add("info", "service", `Settings were changed: ${[...now, ...afterRestart].join(", ")}.`)
        return { now: theirs(now), afterRestart: theirs(afterRestart) }
      },
      async would(input) {
        const before = settings.now(), names = CHANGED.filter(name => input[name] !== undefined && JSON.stringify(input[name]) !== JSON.stringify(before[name])), said = (value: unknown): string => (typeof value === "boolean" ? value ? "yes" : "no" : (Array.isArray(value) ? value.join(", ") : String(value ?? "")) || "none")
        // Somebody who looks at this address decides who can knock at the door, so it is said and not only shown.
        const opens = names.includes("bind") && !/^(127\.|localhost$|::1$)/.test(input.bind!) ? ["Everybody in the same network can reach the sign-in of the factory then."] : []
        return { would: [...names.map(name => `${SAYS[name]}: ${said(before[name])} becomes ${said(input[name])}.`), ...opens], possible: names.length > 0, costs: null, files: [], ...(names.length ? {} : { why: "All of it is like that already." }) }
      },
    },
    "factory.restart": {
      async run({ part }, at) {
        const id = /^(?:engine(?: of)?[ :]+)?"?([^"]+?)"?$/i.exec(part.trim())?.[1], all = projects.rows().filter(row => engines.view(row.id) !== null).map(row => `engine ${row.id}`)
        if (!id || !engines.view(id)) return no("not-found", `There is no part ${JSON.stringify(part)} that can be started again. ${all.length ? `There are: ${all.join(", ")}.` : "No engine runs now."}`, { at: "part" })
        const job = jobs.start("factory.restart", { project: id, by: at.caller, says: "Its steps are put away, and it starts again." }, async work => {
          await engines.again(id)
          for (let tries = 0; tries < 600 && !work.signal.aborted; tries++) {
            const view = engines.view(id)
            if (view?.is === "up") { work.say("It runs again.", 1); return { part } }
            if (!view || view.is === "stuck") throw Object.assign(new Error(view?.why || "It is not wanted any more."), { code: "refused" })
            await Bun.sleep(500)
          }
          throw Object.assign(new Error("It was started and does not answer yet. trouble.list says more."), { code: "engine-silent" })
        })
        return { data: job, job: job.id }
      },
    },
    "factory.report": {
      async run() {
        const { address, port, zone, computersMb, admin, demo } = settings.now(), docker = await images.runs(), { items } = log.read({ limit: LINES })
        const text = [
          `Daychain ${version}, Bun ${Bun.version}, ${platform()} ${release()} on ${arch()}`, docker.reason,
          `Settings: port ${port ?? "none"}, ${address ? "with" : "without"} an address from outside, zone ${zone}, ${computersMb} MB for computers${admin ? ", on a server" : ""}${demo ? ", with the example" : ""}`,
          "", "Projects:", ...projects.rows().map(row => { const view = engines.view(row.id); return `  ${row.id}: ${row.archived !== null ? "put away" : row.state}${view ? `, engine ${view.is}${view.why ? `: ${view.why}` : ""}${view.snapshot ? `, ${view.snapshot.state}, ${view.snapshot.working} at work` : ""}` : ""}` }),
          "", "What is wrong:", ...(troubles.list().map(item => `  since ${new Date(item.since).toISOString()} ${item.id}: ${item.what} ${item.next}`)), ...(troubles.list().length ? [] : ["  nothing"]),
          "", `The last lines of the log (${items.length}):`, ...items.reverse().map(line => `  ${new Date(line.at).toISOString()} ${line.level} ${line.part}: ${line.line}`),
        ].join("\n")
        return { text: log.clean(text).slice(0, 200_000) }
      },
    },
    "trouble.list": { run: async ({ after, limit }) => pageOf(troubles.list().map(troubleOut), { after, limit }) },
    "logs.read": {
      async run({ level, part, find, after, limit = 50 }) {
        const { items, next } = log.read({ limit, ...(level === undefined ? {} : { level }), ...(part === undefined ? {} : { part }), ...(find === undefined ? {} : { find }), ...(after === undefined ? {} : { after: lineIn(after) }) })
        return { items: items.map(({ at, level, part, line }) => ({ at, level, part, line })), next: next === null ? null : `p_${next}`, mark: null }
      },
    },
  }
}

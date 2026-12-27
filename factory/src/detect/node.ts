// JavaScript and TypeScript: Node with npm, pnpm or Yarn, then Bun and Deno.

import type { Draft, Language, Start } from "./draft"
import { fields, major, number, parsed, pinned, port, type Repo, search, words } from "./repo"

type Manager = {
  name: string
  setup: string[][]
  hosts: string[]
  run(script: string): string[]
  /** A program that is one of the dependencies. */
  exec(...command: string[]): string[]
  /** A script in every workspace that has it. */
  everywhere(script: string): string[]
  /** A script in one workspace. */
  only(workspace: string, script: string): string[]
}
type Package = { folder: string; name: string; scripts: Record<string, string>; uses: Set<string> }

/** Web frameworks with the port they take when nobody names one. The more specific comes first. */
const frameworks: [dependency: string, port: number][] = [
  ["next", 3000], ["nuxt", 3000], ["astro", 4321], ["@sveltejs/kit", 5173], ["@remix-run/dev", 5173], ["@react-router/dev", 5173], ["@angular/core", 4200], ["gatsby", 8000],
  ["react-scripts", 3000], ["@vue/cli-service", 8080], ["@docusaurus/core", 3000], ["@11ty/eleventy", 8080], ["vite", 5173], ["webpack-dev-server", 8080], ["parcel", 1234],
]
const servers = ["express", "fastify", "koa", "hono", "@nestjs/core", "@hapi/hapi", "polka", "h3", "elysia"]
const scripts: Record<string, string[]> = {
  test: ["test", "test:unit", "tests"],
  lint: ["lint:check", "lint:ci", "lint"],
  typecheck: ["typecheck", "type-check", "check-types", "check:types", "types", "tsc"],
  build: ["build"],
}
const longTermNames: Record<string, string> = { hydrogen: "18", iron: "20", jod: "22", krypton: "24" }
const testFile = "**/*{.,_}{test,spec}.{js,mjs,cjs,ts,mts,tsx,jsx}"

export const node: Language = { name: "Node", manifests: ["package.json"], sources: /\.([cm]?[jt]sx?|vue|svelte|astro)$/, detect: fromPackage }

function fromPackage(repo: Repo): Draft {
  const manifest = parsed(repo, "package.json"), root = readPackage(repo, ""), notes: string[] = []
  const manager = managerOf(repo, manifest), bun = manager.name === "Bun"
  const members = workspaces(repo, manifest)
  const all = [root, ...members]

  const checks: Draft["checks"] = {}
  for (const [check, names] of Object.entries(scripts)) {
    const own = names.map(name => [name, root.scripts[name]] as const).find(([, text]) => usable(check, text))
    if (own) { checks[check] = check === "test" ? test(manager, own[0], own[1]!, notes) : manager.run(own[0]); continue }
    const shared = names.find(name => members.some(member => usable(check, member.scripts[name])))
    if (shared) checks[check] = manager.everywhere(shared)
  }
  if (!checks["test"]) {
    const uses = (name: string) => all.some(item => item.uses.has(name)), files = repo.find(testFile).length > 0
    const direct = uses("vitest") ? manager.exec("vitest", "run") : uses("jest") ? manager.exec("jest") : uses("mocha") ? manager.exec("mocha") : bun && files ? ["bun", "test"] : !bun && repo.find("**/*.test.{js,mjs,cjs}").length ? ["node", "--test"] : null
    if (direct) { checks["test"] = direct; notes.push(`package.json has no test script. "${direct.join(" ")}" is used, because the test files suggest it.`) }
  }

  const { start, note } = startOf(repo, manager, root, members)
  if (all.some(item => item.uses.has("electron"))) notes.push("This is a desktop app made with Electron. A computer of the factory has no screen, so only its checks run.")
  if (all.some(item => item.uses.has("expo") || item.uses.has("react-native"))) notes.push("This has a mobile app made with React Native. The factory runs its checks, not the app on a phone.")

  return {
    language: bun ? "Bun" : "Node", manager: bun ? null : manager.name, checks, start, noStart: note, notes,
    image: bun ? `oven/bun:${number(/^bun@(.+)/.exec(String(manifest["packageManager"]))?.[1]) ?? pinned(repo, "bun") ?? "1"}` : `node:${nodeVersion(repo, manifest)}-bookworm-slim`,
    setup: all.some(item => item.uses.size) || members.length ? manager.setup : [],
    hosts: all.some(item => item.uses.size) || members.length ? manager.hosts : [],
  }
}

function readPackage(repo: Repo, folder: string): Package {
  const manifest = parsed(repo, folder ? `${folder}/package.json` : "package.json")
  return {
    folder, name: typeof manifest["name"] === "string" ? manifest["name"] : folder,
    scripts: Object.fromEntries(Object.entries(fields(manifest["scripts"])).filter((entry): entry is [string, string] => typeof entry[1] === "string")),
    uses: new Set([...Object.keys(fields(manifest["dependencies"])), ...Object.keys(fields(manifest["devDependencies"]))]),
  }
}

function workspaces(repo: Repo, manifest: Record<string, unknown>): Package[] {
  const listed = manifest["workspaces"]
  const patterns = [...words(listed), ...words(fields(listed)["packages"]), ...words(parsed(repo, "pnpm-workspace.yaml")["packages"])]
  const tidy = (pattern: string): string => `${pattern.replace(/^!?(\.\/)?/, "").replace(/\/$/, "")}/package.json`
  const out = new Set(patterns.filter(pattern => pattern.startsWith("!")).flatMap(pattern => repo.find(tidy(pattern))))
  const found = new Set(patterns.filter(pattern => !pattern.startsWith("!")).flatMap(pattern => repo.find(tidy(pattern))))
  return [...found].filter(file => !out.has(file)).map(file => readPackage(repo, file.slice(0, -"/package.json".length)))
}

function managerOf(repo: Repo, manifest: Record<string, unknown>): Manager {
  const [, named, version] = /^(npm|pnpm|yarn|bun)@([\w.-]+)/.exec(String(manifest["packageManager"] ?? "")) ?? []
  const name = named ?? (repo.has("pnpm-lock.yaml") ? "pnpm" : repo.has("bun.lock") || repo.has("bun.lockb") ? "bun" : repo.has("yarn.lock") ? "yarn" : "npm")
  const npm = ["registry.npmjs.org"]

  if (name === "bun") return {
    name: "Bun", hosts: npm, setup: [["bun", "install", ...(repo.has("bun.lock") || repo.has("bun.lockb") ? ["--frozen-lockfile"] : [])]],
    run: script => ["bun", "run", script], exec: (...command) => ["bunx", ...command],
    everywhere: script => ["bun", "run", "--filter", "*", script], only: (workspace, script) => ["bun", "run", "--filter", workspace, script],
  }
  if (name === "pnpm") {
    const pnpm = ["npx", "--yes", version ? `pnpm@${version}` : "pnpm"]
    return {
      name, hosts: npm, setup: [[...pnpm, "install", ...(repo.has("pnpm-lock.yaml") ? ["--frozen-lockfile"] : [])]],
      run: script => [...pnpm, "run", script], exec: (...command) => [...pnpm, "exec", ...command],
      everywhere: script => [...pnpm, "--recursive", "--if-present", "run", script], only: (workspace, script) => [...pnpm, "--filter", workspace, "run", script],
    }
  }
  if (name === "yarn") {
    const kept = repo.find(".yarn/releases/yarn-*.cjs")[0], modern = repo.has(".yarnrc.yml") || (version !== undefined && Number(major(version)) > 1)
    const yarn = kept ? ["node", kept] : modern ? ["npx", "--yes", `@yarnpkg/cli-dist${version ? `@${version}` : ""}`] : ["npx", "--yes", version ? `yarn@${version}` : "yarn@1"]
    return {
      name: "Yarn", hosts: [...npm, "registry.yarnpkg.com"], setup: [[...yarn, "install", ...(repo.has("yarn.lock") ? [modern ? "--immutable" : "--frozen-lockfile"] : [])]],
      run: script => [...yarn, "run", script], exec: (...command) => [...yarn, "run", ...command],
      everywhere: script => (modern ? [...yarn, "workspaces", "foreach", "--all", "run", script] : [...yarn, "workspaces", "run", script]), only: (workspace, script) => [...yarn, "workspace", workspace, "run", script],
    }
  }
  return {
    name: "npm", hosts: npm, setup: [["npm", repo.has("package-lock.json") || repo.has("npm-shrinkwrap.json") ? "ci" : "install"]],
    run: script => (script === "test" ? ["npm", "test"] : ["npm", "run", script]), exec: (...command) => ["npx", ...command],
    everywhere: script => ["npm", "run", script, "--workspaces", "--if-present"], only: (workspace, script) => ["npm", "run", script, "--workspace", workspace],
  }
}

const usable = (check: string, text: string | undefined): boolean => text !== undefined && !text.includes("no test specified") && !(check === "lint" && /--(fix|write)\b/.test(text))

function test(manager: Manager, script: string, text: string, notes: string[]): string[] {
  const command = manager.run(script)
  if (!/(^|\s)(watch|--watch(All)?)(\s|$)/.test(text)) return command
  notes.push(`The script "${script}" keeps watching for changes, so it is started with --watch=false.`)
  return [...command, ...(manager.name === "npm" ? ["--"] : []), "--watch=false"]
}

function startOf(repo: Repo, manager: Manager, root: Package, members: Package[]): { start: Start | null; note: string | null } {
  const found = [root, ...members].flatMap(item => {
    const script = ["dev", "start", "serve", "develop"].find(name => item.scripts[name])
    const at = script && portOf(repo, item, item.scripts[script]!)
    return at ? [{ item, script, at }] : []
  })
  const own = found.find(({ item }) => item === root) ?? (found.length === 1 ? found[0] : undefined)
  if (own) return { start: { command: own.item === root ? manager.run(own.script) : manager.only(own.item.name, own.script), port: own.at }, note: null }
  if (found.length) return { start: null, note: `There are several apps to start: ${found.map(({ item }) => item.folder).join(", ")}. Choose one with --start and --port.` }
  const script = ["start", "dev"].find(name => root.scripts[name])
  return { start: null, note: script ? `The script "${script}" may start the product, but no port was found.` : null }
}

function portOf(repo: Repo, item: Package, script: string): number | null {
  const here = item.folder ? repo.at(item.folder) : repo
  const said = port(/(?:^|\s)(?:--port[= ]|-p[= ]?|PORT=)(\d{2,5})\b/.exec(script)?.[1])
  if (said) return said
  const framework = frameworks.find(([name]) => item.uses.has(name))
  const config = port(search(here, here.files.filter(file => /^(vite|astro|nuxt|webpack)\.config\.\w+$/.test(file)), /\bport\s*:\s*(\d{2,5})/))
  if (framework) return config ?? framework[1]
  if (!servers.some(name => item.uses.has(name)) && !/\b(node|bun|tsx|nodemon|deno)\b/.test(script)) return null
  const files = here.files.filter(file => /^([\w-]+\/){0,2}(server|index|main|app)\.[cm]?[jt]s$/.test(file) && !/test|spec/.test(file))
  return port(search(here, files, /PORT\)?\s*(?:\|\||\?\?)\s*["']?(\d{2,5})/, /\.listen\(\s*(\d{2,5})/, /\bport\s*[:=]\s*(\d{2,5})/i) ?? search(here, [".env.example", ".env.sample"], /^PORT=["']?(\d{2,5})/m))
}

function nodeVersion(repo: Repo, manifest: Record<string, unknown>): string {
  const written = (repo.text(".nvmrc") ?? repo.text(".node-version") ?? "").trim()
  const pin = longTermNames[written.replace("lts/", "").toLowerCase()] ?? number(written) ?? pinned(repo, "nodejs", "node")
  if (pin) return pin
  const range = fields(manifest["engines"])["node"]
  const fits = (version: string): boolean => typeof range !== "string" || Bun.semver.satisfies(`${version}.99.0`, range)
  return fits("26") ? "26.15.0" : ["24", "22", "20", "18"].find(fits) ?? "26.15.0"
}

export const deno: Language = {
  name: "Deno", manifests: ["deno.json", "deno.jsonc"], sources: /\.[cm]?[jt]sx?$/,
  detect(repo, manifest) {
    const config = parsed(repo, manifest), tasks = fields(config["tasks"])
    const checks: Draft["checks"] = {}
    if (tasks["test"]) checks["test"] = ["deno", "task", "test"]
    else if (repo.find(testFile).length) checks["test"] = ["deno", "test"]
    checks["lint"] = tasks["lint"] ? ["deno", "task", "lint"] : ["deno", "lint"]
    if (tasks["build"]) checks["build"] = ["deno", "task", "build"]
    const name = ["dev", "start", "serve"].find(task => tasks[task]), text = name ? String(fields(tasks[name])["command"] ?? tasks[name]) : ""
    const at = port(/--port[= ](\d{2,5})/.exec(text)?.[1] ?? search(repo, repo.files.filter(file => /^(src\/)?(main|server|mod|app|index|dev)\.tsx?$/.test(file)), /\bport\s*:\s*(\d{2,5})/)) ?? (/deno serve|vite/.test(text) ? (text.includes("vite") ? 5173 : 8000) : null)
    return {
      language: "Deno", manager: null, image: `denoland/deno:${pinned(repo, "deno") ?? "debian"}`, setup: [["deno", "install"]], checks, notes: [],
      start: name && at ? { command: ["deno", "task", name], port: at } : null, noStart: name ? `The task "${name}" may start the product, but no port was found.` : null, hosts: ["jsr.io", "npm.jsr.io", "registry.npmjs.org", "deno.land"],
    }
  },
}

// Proposes a recipe for a project that has none. A person or a check run still
// has to confirm it: a manifest does not say how a product is really started.
import { readFile } from "node:fs/promises"
import { join } from "node:path"
import type { Recipe } from "./contract.ts"
import { defaultLimits, validateRecipe } from "./recipe.ts"

export type Proposal = {
  proposal: true
  /** The manifest it was worked out from. */
  from: string
  recipe: Recipe
  /** What was assumed and should be checked, in plain sentences. */
  assumptions: string[]
}

type Draft = Partial<Omit<Recipe, "image">> & { image: string }

export async function detect(project: string): Promise<Proposal | null> {
  const read = (name: string) => readFile(join(project, name), "utf8").catch(() => null)
  const proposal = (from: string, draft: Draft, assumptions: string[]): Proposal => ({
    proposal: true,
    from,
    recipe: validateRecipe(draft),
    assumptions,
  })

  const packageJson = await read("package.json")
  if (packageJson !== null) {
    const has = async (name: string) => (await read(name)) !== null
    const lock = (await has("pnpm-lock.yaml")) ? "pnpm" : (await has("yarn.lock")) ? "yarn" : (await has("package-lock.json")) ? "npm" : null
    return proposal("package.json", ...fromPackageJson(packageJson, lock))
  }
  const pyproject = await read("pyproject.toml")
  if (pyproject !== null) return proposal("pyproject.toml", ...fromPyproject(pyproject))
  if ((await read("Cargo.toml")) !== null) return proposal("Cargo.toml", ...fromCargo())
  return null
}

const devPorts: [dependency: string, port: number][] = [["next", 3000], ["astro", 4321], ["vite", 5173]]
const installs = {
  npm: ["npm", "ci"],
  pnpm: ["npx", "--yes", "pnpm", "install", "--frozen-lockfile"],
  yarn: ["yarn", "install", "--frozen-lockfile"],
}

function fromPackageJson(text: string, lock: keyof typeof installs | null): [Draft, string[]] {
  const manifest = record(parse(() => JSON.parse(text), "package.json"))
  const scripts = record(manifest.scripts)
  const dependencies = { ...record(manifest.dependencies), ...record(manifest.devDependencies) }
  const assumptions = ["The app runs on Node 26."]
  const draft: Draft = { image: "node:26.15.0-bookworm-slim" }

  if (Object.keys(dependencies).length > 0) {
    draft.setup = [lock ? installs[lock] : ["npm", "install"]]
    draft.allowHosts = lock === "yarn" ? ["registry.npmjs.org", "registry.yarnpkg.com"] : ["registry.npmjs.org"]
    assumptions.push(`Dependencies are installed from the public registry with "${draft.setup[0]!.join(" ")}".`)
  }
  const start = ["dev", "start"].find((name) => typeof scripts[name] === "string")
  if (start) {
    const port = devPorts.find(([name]) => name in dependencies)?.[1] ?? 3000
    draft.services = [{ name: "app", command: ["npm", "run", start], port, ready: "/", readySeconds: 60 }]
    draft.env = { PORT: String(port) }
    assumptions.push(`"npm run ${start}" starts the app, and it listens on port ${port}.`)
  } else {
    assumptions.push("No start or dev script was found, so nothing is started.")
  }
  draft.checks = Object.fromEntries(
    ["test", "lint", "typecheck", "build"]
      .filter((name) => typeof scripts[name] === "string" && !String(scripts[name]).includes("no test specified"))
      .map((name) => [name, ["npm", "run", name]]),
  )
  return [draft, assumptions]
}

function fromPyproject(text: string): [Draft, string[]] {
  const usesPytest = text.includes("pytest")
  parse(() => Bun.TOML.parse(text), "pyproject.toml")
  return [
    {
      image: "python:3.12-slim",
      setup: [["pip", "install", "--user", ".", ...(usesPytest ? ["pytest"] : [])]],
      checks: { test: usesPytest ? ["python", "-m", "pytest"] : ["python", "-m", "unittest"] },
      allowHosts: ["pypi.org", "files.pythonhosted.org"],
    },
    ["The project runs on Python 3.12.", "It installs with pip from the public index.", "Nothing is started, because the manifest does not say how to run the app."],
  ]
}

function fromCargo(): [Draft, string[]] {
  return [
    {
      image: "rust:1.100.1-bookworm",
      setup: [["cargo", "fetch"]],
      checks: { build: ["cargo", "build"], test: ["cargo", "test"] },
      env: { CARGO_HOME: "/home/computer/.cargo" },
      allowHosts: ["index.crates.io", "static.crates.io"],
      limits: { ...defaultLimits, memoryMb: 1536, pids: 512 },
    },
    ["The project builds with Rust 1.100 in 1.5 GB of memory.", "Nothing is started, because the manifest does not say how to run the app."],
  ]
}

function parse(read: () => unknown, name: string): unknown {
  try {
    return read()
  } catch {
    throw new Error(`${name} could not be read, so no recipe can be proposed.`)
  }
}

function record(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {}
}

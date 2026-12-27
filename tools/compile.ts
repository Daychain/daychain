// Makes one program of a file and everything it can reach. Every program of Daychain is made here: for a Linux server, for the Mac app, and by
// cli/bin/build for this machine.
//
//   bun tools/compile.ts <file> <where it goes> [<system> <Bun for that system>]     without the last two: for this machine

import { readFileSync, rmSync } from "node:fs"
import { join } from "node:path"
import { licences } from "./licences"

/**
 * The browser library reads files beside itself, by a path that would be the one of the machine it was built on: not found on
 * another machine, and the name of somebody's folder in every copy of the program. The two that it reads at its start are taken in.
 * The others belong to parts that Daychain does not use (a recorder, viewers, one picture format, a downloader).
 */
const BROWSER: [from: RegExp, to: string][] = [
  [/require\(import_path\d*\.default\.join\(packageRoot, "package\.json"\)\)/g, 'require("../package.json")'],
  [/require\(import_path\d*\.default\.join\(packageRoot, "browsers\.json"\)\)/g, 'require("../browsers.json")'],
  [/\b__dirname\b/g, '"/nonexistent/playwright-core/lib"'],
  [/\b__filename\b/g, '"/nonexistent/playwright-core/lib/coreBundle.js"'],
]
const browser: Bun.BunPlugin = {
  name: "playwright-core in one program",
  setup(build) {
    build.onLoad({ filter: /playwright-core\/lib\/coreBundle\.js$/ }, ({ path }) => {
      let contents = readFileSync(path, "utf8")
      for (const [from, to] of BROWSER) {
        if (!contents.match(from)) throw new Error(`playwright-core is written in another way than before: ${from} is not in it. Look at tools/compile.ts.`)
        contents = contents.replaceAll(from, to)
      }
      return { contents, loader: "js" }
    })
  },
}

const REPOSITORY = join(import.meta.dir, "..")

/**
 * The version stands in two places: the program says the one of factory/, and its service the one of server/package.json. When they differ, an
 * update to that program finds another version running than it put there, and goes back.
 */
export function versionsApart(root: string): string | null {
  const program = /export const version = "([^"]+)"/.exec(readFileSync(join(root, "factory/src/box.ts"), "utf8"))?.[1], service = (JSON.parse(readFileSync(join(root, "server/package.json"), "utf8")) as { version: string }).version
  return program === service ? null : `The program is not built: factory/src/box.ts says version ${program} and server/package.json says ${service}. Write the same in both.`
}

/** Null when it is made, otherwise what went wrong. `more`: for tests, which put a version and a key of their own into it. */
export async function compile(entry: string, outfile: string, system = `${process.platform}-${process.arch}`, bun = process.execPath, more: Bun.BunPlugin[] = []): Promise<string | null> {
  // Before anything is built. A package that is loaded only when it is used, such as the one that speaks with other services, would else be left out
  // without a word, and every program carries the licences of what is in it.
  try { licences() } catch (error) { return (error as Error).message }
  const apart = versionsApart(REPOSITORY)
  if (apart) return apart
  const made = await Bun.build({
    entrypoints: [entry],
    plugins: [browser, ...more],
    // The program must not read a .env or a bunfig.toml of the folder it is started in: those belong to other people's projects.
    compile: { target: `bun-${system}` as Bun.Build.CompileTarget, executablePath: bun, outfile, autoloadDotenv: false, autoloadBunfig: false },
    // Read in advance: a small command then takes about 20 ms and not 80, for a few MB more. It needs the modern form of modules, and leaves
    // comments out, in which Bun writes from where it took each file.
    format: "esm",
    bytecode: true,
    minify: { syntax: true, whitespace: true },
    throw: false,
  })
  if (!made.success) {
    const missing = [...new Set(made.logs.flatMap(log => /Could not resolve: "([^"./][^"]*)"/.exec(String(log))?.[1] ?? []))]
    return [...made.logs.map(String), ...(missing.length ? [`Not there: ${missing.join(", ")}. The parts that have packages of their own name them in a bun.lock. Get them in each: cd engine && bun install --frozen-lockfile, and the same in extend.`] : [])].join("\n")
  }
  // The path of a folder of this machine has no place in it.
  if (!readFileSync(outfile).includes(`${REPOSITORY}/`)) return null
  rmSync(outfile)
  return "The program holds the path of the folder it was built in. Something in it looks for a file there, and would not find it on another machine."
}

if (import.meta.main) {
  const [entry, outfile, system, bun] = process.argv.slice(2)
  if (!entry || !outfile || (system && !bun)) {
    console.error("It takes a file and the path of the program, and for another system also its name and its Bun.")
    process.exit(2)
  }
  const wrong = await compile(entry, outfile, system, bun)
  if (wrong) {
    console.error(wrong)
    process.exit(1)
  }
}

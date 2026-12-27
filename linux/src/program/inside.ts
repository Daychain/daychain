// `daychain inside`: whether everything the program needs is in it. build.sh asks this of a program that stands alone.

import { boxFiles, starterFiles, version } from "../../../factory/src/box"
import service from "../../../server/package.json"
import { serviceFiles } from "../unit"
import { pages } from "./pages"

export type Part = { what: string; files: string[]; found: boolean; /** What does not work without it. */ without: string }

export async function parts(): Promise<Part[]> {
  const engine = await loads(() => import("../../../engine/src/engine")), browser = await loads(() => import("../../../engine/src/validate/surfaces/web"))
  const services = await loads(async () => (await import("../../../extend/src/connect/client")).load())
  return [
    { what: "service and command, in one version", files: [`service ${service.version}`, `command ${version}`], found: service.version === version, without: "An update cannot tell which version answers." },
    { what: "app pages", files: Object.keys(pages), found: "index.html" in pages, without: "The service has nothing to show." },
    { what: "default factory", files: [...boxFiles.keys()], found: boxFiles.size > 0, without: "A factory cannot be made or read." },
    { what: "starters", files: [...starterFiles.keys()], found: starterFiles.size > 0, without: "A new project cannot be made." },
    { what: "service files for systemd", files: serviceFiles.map(({ path }) => path), found: serviceFiles.every(({ text }) => text.includes("[Unit]")), without: "The server cannot start the factory." },
    { what: "engine with its instructions and skills", files: ["engine/src"], found: engine === null, without: `No work is done. ${engine ?? ""}`.trim() },
    { what: "browser control", files: ["playwright-core"], found: browser === null, without: `A web product cannot be tried as a visitor would. ${browser ?? ""}`.trim() },
    { what: "client for other services", files: ["@modelcontextprotocol/client"], found: services === null, without: `No service that speaks MCP can be connected. ${services ?? ""}`.trim() },
  ]
}

async function loads(part: () => Promise<unknown>): Promise<string | null> {
  try { await part(); return null } catch (error) { return (error as Error).message.split("\n")[0]! }
}

export async function inside(args: string[]): Promise<0 | 1> {
  const all = await parts()
  if (args.includes("--json")) console.log(JSON.stringify({ parts: all }))
  else for (const { what, files, found, without } of all) console.log(found ? `found    ${what} (${files.length})` : `MISSING  ${what}: ${files.join(", ")}. ${without}`)
  return all.every(({ found }) => found) ? 0 : 1
}

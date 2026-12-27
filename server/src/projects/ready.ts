// How ready a project is for agents, said so that the first line that is not right is the next thing to do. It only reads and asks. Nothing of the
// project runs, and nothing is fetched.

import { existsSync } from "node:fs"
import { join } from "node:path"
import type { Output } from "../../../api/operations"
import { programs as modelPrograms } from "../../../cli/src/models"
import type { Images } from "../engines/images"
import { needed } from "../engines/keys"
import type { Programs } from "../engines/programs"
import type { Troubles } from "../parts"
import type { Id } from "../protocol"
import { hasCommit, isRepository } from "./git"
import { type Projects, sentence } from "./index"

type Readiness = Output<"projects.readiness">
type Line = Readiness["lines"][number]

const plain = (command: string[]): string => command.map(word => (/^[\w@%+=:,./-]+$/.test(word) ? word : JSON.stringify(word))).join(" ")

export async function readiness(id: Id, { projects, images, programs, troubles }: { projects: Projects; images: Images; programs: Programs; troubles: Troubles }): Promise<Readiness> {
  const it = projects.row(id), must: Line[] = [], tested: Line[] = [], better: Line[] = []
  const line = (to: Line[], ok: boolean, what: string, next: string): void => void to.push({ what, ok, next: ok ? null : next })
  const resolution = it.state === "set" ? await projects.read(id) : null, part = projects.part(id), recipe = part?.profile.recipe ?? null, folder = part?.path ?? it.folder

  if (it.state === "making") return { level: "not-yet", lines: [{ what: "It is being copied.", ok: false, next: "Wait until that is done." }] }
  if (!folder) line(must, false, "Nobody has said in which folder it is.", "Say it with projects.place.")
  else if (!isRepository(folder)) line(must, false, `There is no git repository in ${folder}.`, 'Run "git init" there and make a first commit.')
  else { const begun = await hasCommit(folder); line(must, begun, begun ? "It is a git repository with a commit to begin from." : "Its repository has no commit yet.", "Make the first commit there.") }

  if (!resolution) line(must, false, "Its questions are not answered yet.", "Answer them with projects.setup.")
  else if (resolution.state === "broken" || resolution.state === "refused") line(must, false, "Its factory files cannot be used as they are.", sentence(resolution.problems.filter(({ level }) => level === "error" || level === "refused")).slice(0, 480))
  else line(must, resolution.inForce !== null, resolution.inForce ? "An owner has said yes to its factory." : "Its factory waits for an owner's yes.", "Look at what waits with approvals.get, and say yes if it is right.")

  // Before the questions are answered, a look at the files says the same things.
  const seen = recipe ?? (folder && it.state === "new" ? (await projects.found(id).catch(() => null))?.recipe ?? null : null), test = seen?.checks["test"], gate = part ? seen?.checks[part.profile.gate] : test
  if (it.starter && !seen) line(tested, true, "It begins with a small product that has a test.", "")
  else {
    line(tested, test !== undefined, test ? `It is tested with: ${plain(test)}` : gate ? `No tests were found. A change only has to pass: ${plain(gate)}` : "Nobody has said how it is tested.", gate && !test ? "Let the first goal be tests for what matters most." : "Say it with check in projects.setup, or under checks in the runner of its factory files.")
    const starts = seen?.services[0]
    line(better, starts !== undefined, starts ? `It starts with: ${plain(starts.command)}${starts.port ? `, on port ${starts.port}` : ""}` : "Nobody has said how it starts, so nobody can try it like a customer.", "Say it with start in projects.setup, with the port in the command.")
  }

  const docker = await images.runs()
  line(must, docker.ok, docker.ok ? "Sealed computers can run here." : `Agents work in sealed computers. ${docker.reason}`, "Install Docker on the factory's computer, or start it.")
  if (docker.ok && recipe) {
    const there = await images.has(recipe.image), fetching = troubles.list(id).find(trouble => trouble.id === `image:${id}`)
    line(must, there === true, there ? `The computer image ${recipe.image} is here.` : fetching?.what ?? `The computer image ${recipe.image} is not on the factory's computer yet.`, resolution?.inForce ? fetching?.next ?? "It is fetched by itself when the engine starts." : "It is fetched once, after an owner said yes to it.")
  }

  if (part) {
    const picks = Object.values(part.profile.roles).flat()
    for (const program of modelPrograms) if (picks.some(pick => pick.harness === program.id && !pick.provider)) { const account = await programs.account(program.id); line(must, account?.state === "ok", account?.says ?? `${program.name} is not known here.`, `Sign in with accounts.sign_in ${program.id}, or on the factory's computer.`) }
    const missing = troubles.list(id).find(trouble => trouble.id === `key:${id}`), names = resolution?.asked ? needed(resolution.asked, part.id).map(({ name }) => name) : []
    if (names.length && resolution?.inForce) line(must, !missing, missing ? missing.what : `The keys it needs are there: ${names.join(", ")}.`, missing?.fix ?? "Give the key.")
  }
  if (folder) { const told = ["AGENTS.md", "CLAUDE.md", "CONTRIBUTING.md"].find(name => existsSync(join(folder, name))); line(better, told !== undefined, told ? `${told} tells agents how to work here.` : "No file tells agents how to work here.", "Write AGENTS.md with how it is built, tested and laid out.") }

  const fine = (all: Line[]): boolean => all.every(({ ok }) => ok)
  return { level: !fine(must) ? "not-yet" : !fine(tested) ? "basic" : !fine(better) ? "good" : "very-good", lines: [...must, ...tested, ...better].map(item => ({ what: item.what.slice(0, 300), ok: item.ok, next: item.next?.slice(0, 500) ?? null })) }
}

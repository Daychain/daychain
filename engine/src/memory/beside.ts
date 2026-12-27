// The files that come with a skill, in the computer of the agent that opened it,
// so that its small programs can run there. They lie beside the project and not
// in it: nothing of them can become part of the work.

import { posix } from "node:path"
import type { Computer, SeatSkill } from "../contract"

/** Every computer has a folder for temporary files that the agent may write in. */
export const SKILLS_FOLDER = "/tmp/skills"

/** Gives the folder of this skill, or null when it has no files. */
export async function putBeside(computer: Computer, { name, files }: Pick<SeatSkill, "name" | "files">): Promise<string | null> {
  const folder = `${SKILLS_FOLDER}/${name}`, wanted = files.map(({ path, text }) => ({ at: posix.join(folder, path), text })).filter(({ at }) => at.startsWith(`${folder}/`))
  if (!wanted.length || !/^[a-z0-9][a-z0-9-]*$/.test(name)) return null
  for (const { at, text } of wanted) await computer.writeFile(at, text)
  // Without this one it still runs through its interpreter, so a computer that cannot do it is no reason to stop.
  const programs = wanted.filter(({ text }) => text.startsWith("#!")).map(({ at }) => at)
  if (programs.length) await computer.exec(["chmod", "+x", "--", ...programs], { timeoutMs: 20_000 }).catch(() => {})
  return folder
}

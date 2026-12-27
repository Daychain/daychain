// What the factory found out about its own computer, in the words for a person. It names programs, commands and operations;
// those that are known get plain words here, and one that is new is shown as it is.

import type { Output } from "../calls"

type Line = Output<"factory.doctor">["lines"][number]
export type Seen = { what: string; says: string; ok: boolean; must: boolean }

const first = (text: string): string => /^.+?[.!?](?=\s|$)/.exec(text)?.[0] ?? text

const KNOWN: [form: RegExp, say: (line: Line, found: RegExpExecArray) => { what: string; says: string }][] = [
  [/^Git$/, ({ ok }) => ({ what: "Keeping every state of your project", says: ok ? "The program for it is there." : "The program for it is missing. It is called Git." })],
  [/^Containers$/, ({ ok }) => ({ what: "Closed-off computers for the team", says: ok ? "They can run." : "They do not run. Start the container program on this computer, or install one: Docker Desktop, or Colima." })],
  [/^Room on the disk$/, ({ found }) => ({ what: "Room on the disk", says: found })],
  [/^Engine of "(.+)"$/, ({ ok, found }, [, project]) => ({ what: `The part that does the work for ${project}`, says: ok ? "It answers." : found })],
]

export function doctorOf(line: Line): Seen {
  const { what, found, fix, ok, must } = line
  for (const [form, say] of KNOWN) {
    const match = form.exec(what)
    if (match) return { ok, must, ...say(line, match) }
  }
  // "with accounts.sign_in": the name of an operation is for a program.
  const next = fix && !/\b[a-z]+\.[a-z_]+\b/.test(fix) ? ` ${fix}` : ""
  return { ok, must, what, says: ok ? found : `${first(found)}${must ? next : " The work can go on without it."}` }
}

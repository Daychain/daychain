// What would be different, before anything is: the sentences of the factory, the lines of its files for who wants them, and
// the two answers.

import { useMemo, type ReactNode } from "react"
import type { Name } from "../../../api/operations"
import { parseDiff } from "../diff"
import { exactTime } from "../format"
import { NeedsYes } from "../ask/NeedsYes"
import { Wrong } from "../start/Shape"
import { Button, Buttons } from "../ui/Button"
import { Fold } from "../ui/Facts"
import { StateMark } from "../ui/StateMark"
import { SAY } from "../words"
import type { Trial } from "../every/trial"
import { useAnswer } from "./kept"
import type { Shape } from "./shape"
import { plain, sayAll } from "./way"

/** A sentence, and what belongs to it. The factory writes the second kind with two spaces in front. */
export type Told = { says: string; more: string[] }
/** Said to programs that ask: the name of a setting as the files have it, the value that was sent, a place in a file. */
const ONLY_NAMES = /^(Key|Value|Scope|Evidence|Layer|Version|Replaces): |^(About|Says|Text|Its text): "|^[^:]+: stages, /
/** What judges would be told is listed line by line, as the files have it, with who hears it in front. */
const HEARD = /^\s+([a-z_@/-]+(?:, [a-z_@/-]+)*): \w+(?: out)? [\w-]+, /
/** The factory names its parts as the files do, and has the time of a clock elsewhere. "@daychain/coder" is the coder. */
const said = (line: string): string =>
  line
    .trim()
    .replace(/, with the setting [\w@/.-]*\w/, "")
    .replace(/"?@daychain\/([a-z][\w-]*)"?/g, (_, name: string) => plain(name))
    .replace(/the files of (\d{4}-\d\d-\d\d) (\d\d:\d\d) \(UTC\)/, (_, day: string, time: string) => `how it was on ${exactTime(Date.parse(`${day}T${time}Z`))}`)
    .replace(/\b(skill|worker) "([a-z0-9][a-z0-9-]*)"/g, (_, kind: string, name: string) => `${kind} “${plain(name)}”`)
    .replace(/\b(request) "([^"]*)"/g, "$1 “$2”")
export function toldOf(would: readonly string[]): { open: Told[]; names: string[] } {
  const open: Told[] = [], names: string[] = []
  for (const line of would) {
    const [, who] = HEARD.exec(line) ?? []
    if (who && open.length) {
      names.push(line.trim())
      const last = open.at(-1)!
      if (last.says.endsWith(":")) last.says = `${last.says.slice(0, -1)} changes, for the ${sayAll(who.split(", ").map((role) => plain(role).toLowerCase()))}.`
    } else if (ONLY_NAMES.test(line)) names.push(line)
    else if (/^\s/.test(line) && open.length) open.at(-1)!.more.push(said(line))
    else if (line.trim()) open.push({ says: said(line), more: [] })
  }
  return { open, names }
}

type Props<N extends Name> = {
  of: Shape<N>
  /** The button that does it: "Use it". Three dots are added when a person has to say yes once more. */
  yes: string
  /** What it is, for the line that tells what became of it: "Your rule". */
  says: string
  onDone: (input: NonNullable<Shape<N>["input"]>) => void
  onNever: () => void
  /** In place of the sentences of the factory, which then stand in the fold. */
  instead?: ReactNode
  /** Above its sentences: what somebody wrote, as it will stand there. */
  above?: ReactNode
  title?: string
}

export function Differs<N extends Name>({ of, yes, says, onDone, onNever, instead, above, title = "What would be different" }: Props<N>) {
  const { trial, input, why, now, busy } = of
  const box = useAnswer<HTMLDivElement>(of.is === "shown" && now.is !== "asks")
  if (of.is === "looking")
    return (
      <p className="how-looks" role="status">
        <StateMark of="working" quiet />
        <span>Looking what would be different. Nothing is done yet.</span>
      </p>
    )
  // Everything that is wrong is said where it was asked, and what was written stays there.
  if (now.is === "asks") return <NeedsYes ask={now.ask} />
  if (!trial || !input) return why ? <Wrong {...why} /> : null
  const { open, names } = toldOf(trial.would)
  return (
    <div className="how-differs" role="region" aria-label={title} ref={box} tabIndex={-1}>
      <h3>{title}</h3>
      {above}
      {instead ?? <Sentences of={open} />}
      {trial.asks ? <p className="how-asks">An owner has to say yes to it, with a proof that it is a person.</p> : null}
      {why ? <Wrong {...why} /> : null}
      <Buttons>
        <Button kind="main" busy={busy} off={of.off} onPress={() => void of.go(says).then((done) => done && onDone(input))}>
          {trial.asks ? `${yes}…` : yes}
        </Button>
        <Button kind="bare" onPress={onNever}>
          {SAY.neverMind}
        </Button>
      </Buttons>
      <Fold>
        {instead ? <Sentences of={open} /> : null}
        {names.length ? (
          <div className="how-names">
            {names.map((line, i) => (
              <p key={i}>{line}</p>
            ))}
          </div>
        ) : null}
        <Files of={trial.files} />
      </Fold>
    </div>
  )
}

export function Sentences({ of }: { of: readonly Told[] }) {
  return (
    <ul className="how-list">
      {of.map(({ says, more }, i) => (
        <li key={i}>
          {says}
          {more.length ? (
            <ul>
              {more.map((each, j) => (
                <li key={j}>{each}</li>
              ))}
            </ul>
          ) : null}
        </li>
      ))}
    </ul>
  )
}

/** Words that are added, with the plus in front of them that everybody knows from a list of changes. */
export function Added({ children }: { children: ReactNode }) {
  return (
    <p className="how-added">
      <span aria-hidden="true">+</span>
      <span>{children}</span>
    </p>
  )
}

/** The lines of the files, as a program would write them. */
export function Files({ of }: { of: Trial["files"] }) {
  const files = useMemo(() => of.map(({ path, diff }) => ({ path, lines: parseDiff(diff)[0]?.lines ?? [], diff })), [of])
  if (!files.length) return <p>No file of the factory changes. It is kept in its memory.</p>
  return files.map(({ path, lines, diff }) => (
    <figure key={path} className="how-file">
      <figcaption className="mono">{path}</figcaption>
      <div className="how-lines mono" tabIndex={0} role="group" aria-label={`Lines of ${path}`}>
        {lines.length
          ? lines.map(({ kind, text }, i) =>
              kind === "hunk" || kind === "note" ? null : (
                <div key={i} data-is={kind}>
                  <span aria-hidden="true">{kind === "add" ? "+" : kind === "del" ? "−" : " "}</span>
                  {kind === "ctx" ? null : <span className="sr-only">{kind === "add" ? "New: " : "Gone: "}</span>}
                  <span>{text || " "}</span>
                </div>
              ),
            )
          : diff}
      </div>
    </figure>
  ))
}

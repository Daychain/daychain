import type { Id } from "@protocol"
import { useReadSoon } from "../change/soon"
import type { Got } from "../calls"
import type { Output } from "../../../api/operations"
import { isGone, Reading } from "../goal/Reading"
import { Fold } from "../ui/Facts"
import { SideSheet } from "../ui/Window"
import { shown } from "./plain"

type Part = Output<"attempts.brief">["parts"][number]

/** What each kind of thing in a brief is to a person, in the order in which it is read. */
const KINDS: readonly [name: string, ...kinds: string[]][] = [
  ["The work itself", "task", "goal"],
  ["What was agreed", "contract"],
  ["How this kind of work is done", "instructions"],
  ["Skills", "skill"],
  ["What was remembered from before", "memory"],
  ["What others left behind", "handoff", "findings", "thread", "change", "tests"],
  ["From the project", "doc", "file", "files", "map"],
]
/** What stands once, and has an id or nothing as its name. */
const ONCE: Record<string, string> = { task: "What this piece of the plan asks for", goal: "The goal it belongs to", contract: "The points you agreed with", findings: "What others found wrong in it", thread: "What was said about it", change: "What was made so far", tests: "The checks it has to pass", map: "Which files there are", instructions: "The instructions for this kind of colleague", handoff: "What the one before handed over", memory: "A note from earlier work" }
const nameOf = ({ kind, name }: Part): string => ONCE[kind] ?? (kind === "skill" ? shown(name).replace(/[-_]/g, " ") : shown(name))

/** What a colleague was told when the work began: which rules, notes and skills. */
export function Told({ project, attempt, who, open, onClose }: { project: Id; attempt: number; who: string; open: boolean; onClose: () => void }) {
  const got = useReadSoon("attempts.brief", open ? { project, attempt } : null, project)
  if (!got) return null
  return (
    <SideSheet open={open} onClose={onClose} title={`What ${who} was told`}>
      <div className="mate-told">
        {got.is === "failed" && isGone(got.why) ? <p>Nothing was kept of it.</p> : <Reading got={got as Got<Output<"attempts.brief">>} shape="list" what={`What ${who} was told`} works="The story of the work, and the work itself." inside>
          {({ parts }) => (parts.length ? <Parts of={parts} who={who} /> : <p>Nothing was kept of it.</p>)}
        </Reading>}
      </div>
    </SideSheet>
  )
}

function Parts({ of, who }: { of: readonly Part[]; who: string }) {
  const known = new Set(KINDS.flatMap(([, ...kinds]) => kinds))
  const groups = [...KINDS.map(([title, ...kinds]) => ({ title, parts: of.filter((part) => kinds.includes(part.kind)) })), { title: "Other things", parts: of.filter((part) => !known.has(part.kind)) }]
  return (
    <>
      <p>This is what {who} had at hand when the work began. Later words of people stand in the story.</p>
      {groups.map(({ title, parts }) =>
        parts.length ? (
          <section key={title}>
            <h3>{title}</h3>
            <ul>
              {[...new Map(parts.map((part) => [`${nameOf(part)}/${part.whole}`, part])).values()].map((part) => (
                <li key={`${part.kind}/${part.name}`}>
                  {nameOf(part)}
                  {part.whole ? null : <span> Only by its name. It could be opened when it was needed.</span>}
                </li>
              ))}
            </ul>
          </section>
        ) : null,
      )}
      <Fold>
        <ul className="mate-parts-kept">
          {of.map((part, i) => (
            <li key={i}>
              {shown(`${part.kind} ${part.name}`)}
              {part.version ? `, version ${part.version}` : ""}
            </li>
          ))}
        </ul>
      </Fold>
    </>
  )
}

// Where one improvement stands in the order, why, and what a person can say that changes it: how bad it is, what it is, and
// that it comes first. The points are the factory's; what a person says beats them.

import { say } from "../ui"
import { Button } from "../ui/Button"
import { Segments } from "../ui/Choices"
import { MenuButton, type MenuItem } from "../ui/Menu"
import { Section } from "../ui/Page"
import { StateMark } from "../ui/StateMark"
import type { Deeds } from "./deeds"
import { plain } from "./said"
import { BAD, isJudged, KINDS, type Improvement, type Settings } from "./words"

const TENS = ["", "first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth"]
/** "the third", "number 72". */
const nth = (place: number): string => (place > 0 && place < TENS.length ? `the ${TENS[place]}` : `number ${place}`)

export function Place({ of, deeds, settings, titleOf }: { of: Improvement; deeds: Deeds; settings: Settings | null; titleOf: (id: string) => string | undefined }) {
  const { can, off, busy, run } = deeds
  const judged = isJudged(of)
  const edit = async (change: { kind?: Improvement["kind"]; severity?: number }): Promise<void> => {
    const end = await run("improvements.edit", { project: of.project, improvement: of.id, ...change }, { says: "what it is", seen: of.version })
    if (end && "data" in end) say(end.data.state === "ready" ? `It stands at place ${end.data.place} now` : "Noted")
  }
  const bad = (level: number): MenuItem => ({ id: String(level), label: BAD[level]!, checked: judged && of.severity === level, disabled: off !== undefined, onSelect: () => void edit({ severity: level }) })
  return (
    <Section
      title="Its place"
      act={
        can.place ? (
          <Button kind="link" busy={busy === "improvements.place"} off={off} onPress={() => void deeds.first(of, !of.pinned)}>
            {of.pinned ? "Give it back to the order" : "Put it first"}
          </Button>
        ) : null
      }
    >
      <p className="improve-text">
        It is {nth(of.place)} of {of.state === "ready" ? "what comes next" : "those that nobody looked at yet"}. {plain(of.why, titleOf)}
      </p>
      <p className="improve-text improve-quiet">{of.alone.may ? (settings?.way === "itself" ? "It may begin by itself." : "The factory saw it itself, so it could begin by itself, if you allow that.") : plain(of.alone.why, titleOf)}</p>
      {can.edit ? (
        <div className="improve-judge">
          <Segments label="What it is" of={KINDS.map(({ id, name }) => ({ id, name }))} value={of.kind} onChoose={(kind) => (off !== undefined ? say(off) : kind !== of.kind ? void edit({ kind }) : undefined)} />
          <MenuButton label="How bad it is" className="button" items={[0, 1, 2, 3].map(bad)}>
            <StateMark of={judged ? "in_progress" : "todo"} quiet />
            {judged ? BAD[of.severity] : "Nobody said how bad it is"}
          </MenuButton>
        </div>
      ) : null}
    </Section>
  )
}

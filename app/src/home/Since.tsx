// The first two sentences of Home: how many things wait for you, and what happened since you last looked.

import { PageHead } from "../ui/Page"
import { headOf, sinceOf } from "./order"
import type { Away } from "./places"
import type { HomeRead } from "./read"

const list = (names: readonly string[]): string => (names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`)

type Props = { home: HomeRead; away: readonly Away[]; now: number }

export function Since({ home, away, now }: Props) {
  const { seen, things, unknown, works, news, since } = home
  // What goes on is only said of a factory that can be heard.
  const moves = works.some(({ factory, goal }) => ["running", "validating", "contract", "draft"].includes(goal.state) && !away.some((each) => each.factory === factory))
  const quiet = unknown.filter(({ away }) => away)
  const heard = quiet.filter(({ factory }) => things.some((each) => each.factory === factory)).map(({ name }) => name)
  const silent = quiet.filter(({ name }) => !heard.includes(name)).map(({ name }) => name)
  const slow = unknown.filter(({ why }) => !why).map(({ name }) => name)
  const calm = things.length || !unknown.length ? [] : seen.filter(({ factory }) => !unknown.some((each) => each.factory === factory)).map(({ name }) => name)
  return (
    <PageHead
      title={headOf(things.length, unknown.length)}
      says={[
        // Something may have come in a list that could not be read, so nobody is told that nothing did.
        sinceOf(since, now, news, unknown.length === quiet.length),
        calm.length ? `${list(calm)} ${calm.length === 1 ? "has" : "have"} nothing for you.` : "",
        slow.length ? `${list(slow)} ${slow.length === 1 ? "has" : "have"} not answered yet.` : "",
        heard.length ? `${list(heard)} ${heard.length === 1 ? "does" : "do"} not answer now, so this is how it was.` : "",
        silent.length ? `${list(silent)} ${silent.length === 1 ? "does" : "do"} not answer, so what waits there is not known.` : "",
        moves ? (things.length || unknown.length ? "The rest goes on without you." : "Everything goes on without you.") : "",
      ].filter(Boolean).join(" ")}
    />
  )
}

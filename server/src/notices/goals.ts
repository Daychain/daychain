// Good news from the engines: a goal is done. Told once to each person who wants to hear it, whatever happens in between, because notices/ keeps the
// name of every piece of news.

import type { EngineSnapshot, Goal } from "../../../engine/src/contract"
import type { Telling } from "../parts"
import type { Id, Millis } from "../protocol"

/** What was finished longer ago is no news, for example when a project comes back from the archive. */
const NEWS_MS = 24 * 3_600_000

export function goalNews(o: { notices: Telling; name(project: Id): string; now(): Millis }): (project: Id, snapshot: EngineSnapshot) => void {
  // Engines are asked every other second. What was told in this run is not looked up again.
  const told = new Set<string>()
  const finished = ({ state }: Goal): boolean => state === "done" || state === "done_with_exceptions"
  return (project, { goals, tasks }) => {
    for (const goal of goals.filter(finished)) {
      const news = `goal-done:${project}:${goal.id}:${goal.state}`
      if (told.has(news)) continue
      told.add(news)
      if (o.now() - Math.max(goal.created, ...tasks.filter(task => task.goal === goal.id).map(({ updated }) => updated)) > NEWS_MS) continue
      const title = goal.title.replace(/\s+/g, " ").trim().slice(0, 160)
      o.notices.tell({ kind: "goal-done", project, about: { kind: "goal", id: goal.id }, news, says: goal.state === "done" ? `"${title}" is done in "${o.name(project)}".` : `"${title}" is finished in "${o.name(project)}", but not all of it was reached. The goal says what is missing.` })
    }
  }
}

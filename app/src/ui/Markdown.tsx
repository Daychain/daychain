import { type ComponentType, memo, useEffect, useMemo, useSyncExternalStore } from "react"
import "../styles/markdown.css"

// A reply rendered as Markdown. The part that parses is a quarter of what the first page would weigh,
// so it comes beside the page. Until it is there, and when it cannot be fetched, the text stands as it was written.

/** What a task id can look like in running text. */
export const ID = /[A-Za-z0-9](?:[A-Za-z0-9._-]*[A-Za-z0-9])?/g

/** The task ids a text names, in order. Two texts with the same answer are linked the same way. */
export function tasksIn(text: string, hasTask: (id: string) => boolean): string[] {
  return [...text.matchAll(ID)].map((match) => match[0]).filter(hasTask)
}

export type ParsedProps = { text: string; linked: string; hasTask: (id: string) => boolean }

let parsed: ComponentType<ParsedProps> | null = null
let loading: Promise<void> | null = null
const waiting = new Set<() => void>()

/** Fetches the part that parses. When that fails, the next reply that is drawn asks again. */
export function loadMarkdown(): Promise<void> {
  loading ??= import("./MarkdownParsed").then(
    (all) => {
      parsed = all.Parsed
      for (const tell of waiting) tell()
    },
    () => void (loading = null),
  )
  return loading
}
void loadMarkdown()

const subscribe = (tell: () => void) => {
  waiting.add(tell)
  return () => void waiting.delete(tell)
}

type Props = { text: string; hasTask: (id: string) => boolean }

/** Task ids that exist open the task. */
export const Markdown = memo(function Markdown({ text, hasTask }: Props) {
  const Parsed = useSyncExternalStore(subscribe, () => parsed)
  useEffect(() => void loadMarkdown(), [])
  // Tasks come and go while a workstream runs. A reply is only drawn again when one it names does.
  const linked = useMemo(() => tasksIn(text, hasTask).join("\n"), [text, hasTask])
  return <div className="md">{Parsed ? <Parsed text={text} linked={linked} hasTask={hasTask} /> : <p className="md-plain">{text}</p>}</div>
})

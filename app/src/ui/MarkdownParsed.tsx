import { createContext, isValidElement, memo, useContext, useMemo, type ReactNode } from "react"
import ReactMarkdown, { type Components } from "react-markdown"
import remarkGfm from "remark-gfm"
import { TaskChip } from "./Chips"
import { ID, type ParsedProps } from "./Markdown"

// Model output is untrusted. It is parsed as Markdown and nothing else: raw HTML is
// never turned into elements, images are never loaded, and a link opens only when
// it is plain http or https.

const TASK = "daychain-task:"

type Node = { type: string; value?: string; url?: string; children?: Node[] }

/** Splits a text into plain parts and links for the task ids that exist. */
export function splitTasks(text: string, hasTask: (id: string) => boolean): Node[] {
  const nodes: Node[] = []
  let from = 0
  for (const match of text.matchAll(ID)) {
    const id = match[0]
    if (!hasTask(id)) continue
    if (match.index > from) nodes.push({ type: "text", value: text.slice(from, match.index) })
    nodes.push({ type: "link", url: TASK + encodeURIComponent(id), children: [{ type: "text", value: id }] })
    from = match.index + id.length
  }
  if (from < text.length) nodes.push({ type: "text", value: text.slice(from) })
  return nodes
}

/** A remark plugin: task ids in prose become links. Code and existing links stay as they are. */
function linkTasks(hasTask: (id: string) => boolean) {
  const walk = (node: Node) => {
    if (!node.children || node.type === "link" || node.type === "linkReference") return
    node.children = node.children.flatMap((child) => {
      if (child.type === "text" && child.value) return splitTasks(child.value, hasTask)
      walk(child)
      return [child]
    })
  }
  return () => walk
}

export const safeUrl = (url: string) => (/^https?:\/\//i.test(url) || url.startsWith(TASK) ? url : "")

function decode(value: string): string {
  try {
    return decodeURIComponent(value)
  } catch {
    return ""
  }
}

/** The words of a link as plain text. */
function textOf(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node)
  if (Array.isArray(node)) return node.map(textOf).join("")
  return isValidElement<{ children?: ReactNode }>(node) ? textOf(node.props.children) : ""
}

const hostOf = (address: string): string | null => {
  try {
    return new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(address) ? address : `https://${address}`).hostname.replace(/^www\./, "").toLowerCase()
  } catch {
    return null
  }
}

/**
 * The words of a link are whatever the model wrote, and the model can be steered by task text.
 * When the words themselves look like an address on another host than the one the link opens,
 * this is the host to show beside them. Null when there is nothing to warn about.
 */
export function otherHost(words: string, href: string): string | null {
  const real = hostOf(href)
  if (!real) return null
  const named = [...words.matchAll(/(?:https?:\/\/)?(?:[a-z0-9-]+\.)+[a-z]{2,}(?::\d+)?/gi)].map((match) => hostOf(match[0]))
  return named.length && !named.includes(real) ? real : null
}

/** Whether a task exists, for the links inside the reply that is being drawn. */
const Tasks = createContext<(id: string) => boolean>(() => false)

function Link({ href, children }: { href?: string; children?: ReactNode }) {
  const hasTask = useContext(Tasks)
  if (href?.startsWith(TASK)) {
    const id = decode(href.slice(TASK.length))
    if (!hasTask(id)) return <span>{children}</span>
    return <TaskChip id={id} />
  }
  if (!href) return <span>{children}</span>
  const real = otherHost(textOf(children), href)
  return (
    <>
      {/* The desktop app has no status bar, so the address shows on hover. */}
      <a href={href} title={href} target="_blank" rel="noopener noreferrer nofollow">
        {children}
      </a>
      {real ? <span className="link-host"> ({real})</span> : null}
    </>
  )
}

// One set of renderers for every reply. A new set would be new component types, and React
// would throw away everything they had drawn, with a selection or a sideways scroll inside it.
const COMPONENTS: Components = {
  a: Link,
  img: ({ alt }) => <span>{alt}</span>,
  table: ({ children }) => (
    <div className="md-table">
      <table>{children}</table>
    </div>
  ),
}

/** Parses and draws one text. `linked` names the tasks it links: only when that changes is it parsed again. */
export const Parsed = memo(
  function Parsed({ text, hasTask }: ParsedProps) {
    const plugins = useMemo(() => [remarkGfm, linkTasks(hasTask)], [hasTask])
    return (
      <Tasks.Provider value={hasTask}>
        <ReactMarkdown remarkPlugins={plugins} components={COMPONENTS} urlTransform={safeUrl} skipHtml>
          {text}
        </ReactMarkdown>
      </Tasks.Provider>
    )
  },
  (before, after) => before.text === after.text && before.linked === after.linked,
)

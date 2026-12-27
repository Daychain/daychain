import { Fragment, useState, type ReactNode } from "react"
import type { Id } from "@protocol"
import { useFactory } from "../here"
import { useOpen } from "../place"
import { goGoal } from "../rooms"
import type { State } from "../states"
import { Buttons } from "../ui/Button"
import { StateMark } from "../ui/StateMark"
import { Window } from "../ui/Window"
import { pieces, seen } from "./plain"

// The words of a message with the simple marks people and models write: lists, bold, code and links. Nothing else becomes
// anything: no HTML, no pictures and no headings, so no text can look like a part of the app. A web address asks first.

/** Something of the project that the text names, by its place in the text. */
export type Known = { start: number; length: number; kind: string; id: Id; says: string }

export type Block = { is: "lines"; lines: Line[] } | { is: "list"; ordered: boolean; from: number; items: Line[] } | { is: "code"; text: string }
/** A part of the text with where it begins, so that a known thing in it is found again. */
export type Line = { text: string; at: number }

const BULLET = /^(\s{0,3})[-*•]\s+/
const NUMBER = /^(\s{0,3})(\d{1,3})[.)]\s+/

export function blocksOf(text: string): Block[] {
  const blocks: Block[] = []
  let at = 0
  let code: { text: string[] } | null = null
  let gap = false
  for (const raw of text.split("\n")) {
    const start = at
    at += raw.length + 1
    if (/^\s{0,3}```/.test(raw)) {
      if (code) blocks.push({ is: "code", text: code.text.join("\n") })
      code = code ? null : { text: [] }
      gap = true
      continue
    }
    if (code) {
      code.text.push(raw)
      continue
    }
    if (!raw.trim()) {
      gap = true
      continue
    }
    const last = blocks.at(-1)
    const number = NUMBER.exec(raw)
    const bullet = number ? null : BULLET.exec(raw)
    if (number || bullet) {
      const skip = (number ?? bullet)![0].length
      const item = { text: raw.slice(skip), at: start + skip }
      if (last?.is === "list" && last.ordered === !!number) last.items.push(item)
      else blocks.push({ is: "list", ordered: !!number, from: number ? Number(number[2]) : 1, items: [item] })
    } else if (last?.is === "lines" && !gap) last.lines.push({ text: raw, at: start })
    else blocks.push({ is: "lines", lines: [{ text: raw, at: start }] })
    gap = false
  }
  // A mark that was never closed: what follows it is still what somebody wrote.
  if (code?.text.length) blocks.push({ is: "code", text: code.text.join("\n") })
  return blocks
}

type Span = { is: "text" | "bold" | "code"; text: string; at: number } | { is: "web"; text: string; href: string; at: number }

const SPANS = /`([^`\n]+)`|\*\*(\S(?:.*?\S)?)\*\*|\[([^\]\n]{1,300})\]\((https?:\/\/[^\s)]{1,2000})\)|(https?:\/\/[^\s<>"“”`]{1,2000})/gi

export function spansOf({ text, at }: Line): Span[] {
  const spans: Span[] = []
  let from = 0
  const plain = (to: number) => void (to > from && spans.push({ is: "text", text: text.slice(from, to), at: at + from }))
  for (const found of text.matchAll(SPANS)) {
    const [all, code, bold, words, link, bare] = found
    let end = found.index + all.length
    plain(found.index)
    if (code !== undefined) spans.push({ is: "code", text: code, at: at + found.index + 1 })
    else if (bold !== undefined) spans.push({ is: "bold", text: bold, at: at + found.index + 2 })
    else if (link !== undefined) spans.push({ is: "web", text: words!, href: link, at: at + found.index })
    else {
      // The sign that ends the sentence is not a part of the address.
      let href = bare!.replace(/[.,:;!?'’]+$/, "")
      if (href.endsWith(")") && !href.includes("(")) href = href.slice(0, -1)
      end = found.index + href.length
      spans.push({ is: "web", text: href, href, at: at + found.index })
    }
    from = end
  }
  plain(text.length)
  return spans
}

/** The words, with every character that nobody sees shown by its number. */
export function Seen({ text }: { text: string }) {
  return (
    <>
      {pieces(text).map((piece, i) =>
        "text" in piece ? (
          <Fragment key={i}>{piece.text}</Fragment>
        ) : (
          <span key={i} className="words-hidden" title={`A character that cannot be seen: ${piece.hidden}`}>
            {piece.hidden}
          </span>
        ),
      )}
    </>
  )
}

type Props = {
  text: string
  links?: readonly Known[]
  /** Names that are called in it, to stand out: of people and colleagues here. */
  names?: RegExp | null
  /** How a known thing is now, for the mark at its link. */
  stateOf?: (kind: string, id: Id) => State | undefined
  onKnown?: (link: Known) => void
}

export function Words({ text, links = [], names, stateOf, onKnown }: Props) {
  const [web, setWeb] = useState<string | null>(null)
  const inside = (span: { text: string; at: number }): ReactNode => {
    const own = links.filter((link) => link.start >= span.at && link.start + link.length <= span.at + span.text.length).sort((a, b) => a.start - b.start)
    const parts: ReactNode[] = []
    let from = span.at
    for (const link of own) {
      if (link.start < from) continue
      parts.push(<Named key={`t${from}`} text={span.text.slice(from - span.at, link.start - span.at)} names={names} />)
      const state = stateOf?.(link.kind, link.id)
      parts.push(
        <button key={link.start} type="button" className="words-known" title={seen(link.says)} onClick={() => onKnown?.(link)}>
          {state ? <StateMark of={state} quiet /> : null}
          <Seen text={span.text.slice(link.start - span.at, link.start + link.length - span.at)} />
        </button>,
      )
      from = link.start + link.length
    }
    parts.push(<Named key={`t${from}`} text={span.text.slice(from - span.at)} names={names} />)
    return parts
  }
  const line = (each: Line) =>
    spansOf(each).map((span) => {
      if (span.is === "bold") return <strong key={span.at}>{inside(span)}</strong>
      if (span.is === "code")
        return (
          <code key={span.at}>
            <Seen text={span.text} />
          </code>
        )
      if (span.is === "web")
        return (
          <button key={span.at} type="button" className="words-web" title={seen(span.href)} onClick={() => setWeb(span.href)}>
            <Seen text={span.text} />
          </button>
        )
      return <Fragment key={span.at}>{inside(span)}</Fragment>
    })
  return (
    <div className="words" dir="auto">
      {blocksOf(text).map((block, i) => {
        if (block.is === "code")
          return (
            <pre key={i} tabIndex={0}>
              <code>
                <Seen text={block.text} />
              </code>
            </pre>
          )
        if (block.is === "list") {
          const items = block.items.map((item) => <li key={item.at}>{line(item)}</li>)
          return block.ordered ? (
            <ol key={i} start={block.from}>
              {items}
            </ol>
          ) : (
            <ul key={i}>{items}</ul>
          )
        }
        return (
          <p key={i}>
            {block.lines.map((each, j) => (
              <Fragment key={each.at}>
                {j ? <br /> : null}
                {line(each)}
              </Fragment>
            ))}
          </p>
        )
      })}
      {web ? <Address href={web} onClose={() => setWeb(null)} /> : null}
    </div>
  )
}

/** The names that are called stand out a little. Whom the message went to is said by the program and not by this. */
function Named({ text, names }: { text: string; names: RegExp | null | undefined }) {
  if (!text) return null
  if (!names) return <Seen text={text} />
  return text.split(names).map((part, i) =>
    i % 2 ? (
      <span key={i} className="words-name">
        <Seen text={part} />
      </span>
    ) : (
      <Seen key={i} text={part} />
    ),
  )
}

/** "@Mara" and "@Ada B", for `Words`. */
export function namesIn(names: readonly string[]): RegExp | null {
  const all = [...new Set(names)].filter(Boolean).sort((a, b) => b.length - a.length)
  return all.length ? new RegExp(`(@(?:${all.map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")}))(?![\\p{L}\\p{N}_])`, "giu") : null
}

/** Nobody knows where the address of a message leads. So all of it is shown before it opens. */
function Address({ href, onClose }: { href: string; onClose: () => void }) {
  const host = URL.canParse(href) ? new URL(href).host : ""
  return (
    <Window open onClose={onClose} title={host ? `Open ${host}?` : "Open this address?"}>
      <p className="words-address">
        <Seen text={href} />
      </p>
      <p className="talk-first">It stands in a message, and the factory did not look at it.</p>
      <Buttons>
        <a className="button" href={href} target="_blank" rel="noopener noreferrer nofollow" onClick={onClose}>
          Open it in the browser
        </a>
      </Buttons>
    </Window>
  )
}

/** Where a link to something of the project leads. */
export function useKnown(project: Id): (link: Pick<Known, "kind" | "id">) => void {
  const factory = useFactory()
  const open = useOpen()
  return ({ kind, id }) => {
    if (kind === "goal") goGoal(factory, project, id)
    else if (kind === "task") open(`goal-task:${id}`, { ws: project, beside: true })
    else if (kind === "change") open(`review:${id}`, { ws: project, beside: true })
    else factory.bench.open("home", { ws: null })
  }
}

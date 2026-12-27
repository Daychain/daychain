import { IconChevronDown, IconChevronRight, IconCode, IconMessagePlus } from "@tabler/icons-react"
import { memo, useCallback, useContext, useEffect, useMemo, useState, type CSSProperties } from "react"
import { useStore } from "../store"
import { Button, IconButton } from "../ui/Button"
import { Icon } from "../ui/Icon"
import { plural } from "../format"
import { Counts } from "./Counts"
import { entriesAt, NOTHING, useDesk, type Desk, type Entry } from "./desk"
import { opensEditors } from "./editor"
import { useNear } from "./near"
import { NotesAt } from "./Note"
import { onFile } from "./notes"
import { paintOf, piecesOf, type Paint } from "./paint"
import { otherWords, spotOf, type Cell, type Row } from "./pairs"
import { placesIn, type Sheet } from "./sheets"
import { ReachContext } from "./reach"
import type { File } from "./lines"

/** How many letters fit in a line, and how high a line is: enough to say how high a piece will be before it is drawn. */
export type Fit = { letters: number; line: number }

/** A line longer than this was written by a program. The start of it is enough until somebody wants the rest. */
const LONG = 2_000

const Code = memo(function Code({ cell, paint, find }: { cell: Cell; paint: readonly Paint[] | undefined; find: string }) {
  const [whole, setWhole] = useState(false)
  const { line, is, against } = cell
  const text = whole ? line.text : line.text.slice(0, LONG)
  const marks = useMemo(() => (against === null || line.text.length > LONG ? [] : is === "del" ? otherWords(line.text, against).old : otherWords(against, line.text).now), [line, is, against])
  const pieces = useMemo(() => piecesOf(text, paint, marks, placesIn(text, find)), [text, paint, marks, find])
  return (
    <code>
      {pieces.map(({ text, ink, other, found, unseen }, i) =>
        unseen ? (
          <span key={i} className="review-unseen" title="A sign that nobody sees. Some of these turn the order of the letters around.">
            {unseen}
          </span>
        ) : ink || other || found ? (
          <span key={i} data-ink={ink ?? undefined} data-other={other || undefined} data-found={found || undefined}>
            {text}
          </span>
        ) : (
          text
        ),
      )}
      {text.length < line.text.length ? (
        <button type="button" className="text-button review-rest" onClick={() => setWhole(true)}>
          {(line.text.length - text.length).toLocaleString("en")} more letters
        </button>
      ) : null}
    </code>
  )
})

const SIGN = { add: "+", del: "−", ctx: "" }
const SAID = { add: "new", del: "taken away", ctx: "" }

/** One line on one side: its number, which takes a note, its sign and its text. */
function Side({ cell, side, paint, find, may, old }: { cell: Cell | null; side: "old" | "new" | null; paint: ReadonlyMap<object, readonly Paint[]>; find: string; may: boolean; /** It was there before the notes already, while only what is new since then is shown. */ old: boolean }) {
  if (!cell) return <div className="review-side" data-is="none" data-side={side ?? undefined} />
  const { line, is } = cell
  const number = side === "old" ? line.old : (line.new ?? line.old)
  return (
    <div className="review-side" data-is={is} data-side={side ?? undefined} data-was={old || undefined}>
      {may ? (
        // The keys go from line to line by themselves, so the numbers are no stops for Tab.
        <button type="button" className="review-no" tabIndex={-1} aria-label={`Write a note on line ${number}${SAID[is] && `, ${SAID[is]}`}`}>
          {number}
        </button>
      ) : (
        <span className="review-no">{number}</span>
      )}
      <span className="review-sign">{SIGN[is]}</span>
      <Code cell={cell} paint={paint.get(line)} find={find} />
    </div>
  )
}

type LineProps = { row: Row & { is: "line" }; sheet: Sheet; paint: ReadonlyMap<object, readonly Paint[]>; entries: readonly Entry[] } & Pick<Desk, "cursor" | "find" | "may">
// It takes from the desk only what it needs, as its own properties: a note somewhere else draws no line again.
const Line = memo(function Line({ row, sheet, paint, entries, cursor, find, may }: LineProps) {
  const { path } = sheet.file
  const here = useStore(cursor, (at) => (at?.file !== path ? null : at.row === row.at ? "at" : at.range.has(row.at) ? "in" : null))
  const fresh = sheet.news?.lines
  const two = row.cells.length === 2
  return (
    <>
      <div className="review-row" data-row-at={row.at} data-here={here ?? undefined} data-two={two || undefined}>
        {row.cells.map((cell, i) => (
          <Side key={i} cell={cell} side={two ? (i === 0 ? "old" : "new") : null} paint={paint} find={find} may={may} old={!!fresh && !!cell && cell.is !== "ctx" && !fresh.has(cell.line)} />
        ))}
      </div>
      {entries.length ? <NotesAt of={entries} /> : null}
    </>
  )
}, (a, b) => a.row === b.row && a.sheet === b.sheet && a.paint === b.paint && a.find === b.find && a.may === b.may && a.cursor === b.cursor && a.entries === b.entries)

/** What stays the same between two places. When the factory can give the lines, they can be seen. */
function Gap({ row, sheet, onAround }: { row: Row & { is: "gap" }; sheet: Sheet; onAround?: ((file: File, gap: Row & { is: "gap" }) => Promise<void>) | undefined }) {
  const [busy, setBusy] = useState(false)
  return (
    <div className="review-gap">
      <span>{!row.hidden ? null : sheet.news ? `${plural(row.hidden, "line that is as it was", "lines that are as they were")}` : `${plural(row.hidden, "line", "lines")} that ${row.hidden === 1 ? "stays" : "stay"} the same`}</span>
      {row.says ? <span className="review-in">{row.says}</span> : null}
      {onAround && row.hidden && !sheet.news ? (
        <Button kind="bare" busy={busy} onPress={() => (setBusy(true), void onAround(sheet.file, row).finally(() => setBusy(false)))}>
          Show them
        </Button>
      ) : null}
    </div>
  )
}

type PieceProps = { of: readonly Row[]; at: number; sheet: Sheet; paint: ReadonlyMap<object, readonly Paint[]>; fit: Fit; onAround?: ((file: File, gap: Row & { is: "gap" }) => Promise<void>) | undefined }
function Piece({ of, at, sheet, paint, fit, onAround }: PieceProps) {
  const desk = useDesk()
  const guess = useMemo(() => {
    const high = (cell: Cell | null) => (cell ? Math.max(1, Math.ceil(Math.min(cell.line.text.length, LONG) / fit.letters)) : 1)
    return of.reduce((sum, row) => sum + (row.is === "line" ? Math.max(...row.cells.map(high)) : 1.5) * fit.line, 0)
  }, [of, fit])
  const { box, near, high, show } = useNear(guess)
  const reach = useContext(ReachContext)
  useEffect(() => reach.add(sheet.file.path, at, show), [reach, sheet.file.path, at, show])
  return (
    <div ref={box} className="review-piece" style={near ? undefined : { height: `${high}px` }}>
      {near
        ? of.map((row) => {
            if (row.is === "gap") return <Gap key={row.at} row={row} sheet={sheet} onAround={onAround} />
            if (row.is === "said") return <p key={row.at} className="review-gap">{row.text}</p>
            const [one, ...more] = [...new Set(row.cells.flatMap((cell) => (cell ? [spotOf(cell.line)] : [])))].map((spot) => entriesAt(desk, sheet.file.path, spot)).filter((entries) => entries.length)
            return <Line key={row.at} row={row} sheet={sheet} paint={paint} entries={one ? (more.length ? [one, ...more].flat() : one) : NOTHING} cursor={desk.cursor} find={desk.find} may={desk.may} />
          })
        : null}
    </div>
  )
}

const STATE: Record<File["state"], string> = { added: "New", deleted: "Taken away", renamed: "Has another name now", changed: "" }
const EMPTY: ReadonlyMap<object, readonly Paint[]> = new Map()

type Props = {
  sheet: Sheet
  open: boolean
  onTurn: (path: string, open: boolean) => void
  seen: "yes" | "no" | "changed"
  onSeen?: ((path: string, seen: boolean) => void) | undefined
  fit: Fit
  onEditor: (path: string, line: number) => void
  onAround?: ((file: File, gap: Row & { is: "gap" }) => Promise<void>) | undefined
}

/** One file with all its lines. Its name stays at the top while they go by. */
export const SheetBox = memo(function SheetBox({ sheet, open, onTurn, seen, onSeen, fit, onEditor, onAround }: Props) {
  const desk = useDesk()
  const { file, pieces, spots, news } = sheet
  const paint = useMemo(() => (open ? paintOf(file.path, file.lines) : EMPTY), [open, file])
  const digits = useMemo(() => String(file.lines.reduce((most, line) => Math.max(most, line.old ?? 0, line.new ?? 0), 10)).length, [file])
  const first = file.lines.find((line) => line.new !== null)?.new ?? 1
  // Notes on lines that are not on the page stand at the head of the file, with the line they were about.
  const lost = useMemo(() => {
    const all: Entry[] = []
    for (const [key, entries] of desk.entries) if (key.startsWith(`${file.path}\n`) && !spots.has(key.slice(file.path.length + 1))) all.push(...entries)
    return all
  }, [desk.entries, file.path, spots])
  const onAll = entriesAt(desk, file.path, null)
  const name = file.path.slice(file.path.lastIndexOf("/") + 1)
  const write = useCallback(() => desk.notes.write(onFile(file.path)), [desk.notes, file.path])
  const none = file.binary ? "It is no text, so its lines cannot be shown." : !file.lines.length ? (file.state === "renamed" ? "Only its name is another one." : file.state === "added" ? "It is empty." : "None of its lines is another one.") : null
  return (
    <section className="review-sheet" aria-label={file.path} data-file={file.path}>
      <header className="review-sheet-head">
        <button type="button" className="review-sheet-name" aria-expanded={open} title={file.path} onClick={() => onTurn(file.path, !open)}>
          <Icon of={open ? IconChevronDown : IconChevronRight} size={14} />
          <span className="review-path">
            <b>{name}</b> <span>{file.path.slice(0, -name.length - 1)}</span>
          </span>
        </button>
        {STATE[file.state] ? <span className="review-sheet-state">{file.from ? `Was ${file.from}` : STATE[file.state]}</span> : null}
        {seen === "changed" ? <span className="review-sheet-state">Another one since you saw it</span> : null}
        {file.added || file.removed ? <Counts added={file.added} removed={file.removed} /> : null}
        <span className="review-sheet-acts">
          {desk.may ? <IconButton icon={IconMessagePlus} label="Write a note on this file" onPress={write} action="review.note.file" /> : null}
          <IconButton icon={IconCode} label={opensEditors() ? "Open it in your editor" : "Copy its place for your editor"} onPress={() => onEditor(file.path, first)} action="review.editor" />
          {onSeen ? (
            <button type="button" role="checkbox" aria-checked={seen === "yes"} className="review-tick" onClick={() => onSeen(file.path, seen !== "yes")}>
              <Tick />
              <span>Seen</span>
            </button>
          ) : null}
        </span>
      </header>
      {open ? (
        <div className="review-sheet-lines" style={{ "--no-ch": digits } as CSSProperties}>
          {onAll.length || lost.length ? (
            <div className="review-sheet-notes">
              <NotesAt of={onAll} />
              {lost.length ? (
                <>
                  <p className="review-gap">{news ? "Notes on lines that are not new since then" : "Notes on lines that are not part of this change any more"}</p>
                  <NotesAt of={lost} about />
                </>
              ) : null}
            </div>
          ) : null}
          {news?.lines === null ? <p className="review-gap">Too long to say line by line what is new in it since your notes. This is all of it.</p> : news?.gone ? <p className="review-gap">{plural(news.gone, "changed line", "changed lines")} of then {news.gone === 1 ? "is" : "are"} not there any more</p> : null}
          {file.state === "added" && file.lines.length ? <p className="review-gap">A new file with {plural(file.added, "line", "lines")}</p> : null}
          {none ? <p className="review-none">{none}</p> : null}
          {pieces.map((rows, i) => (
            <Piece key={i} of={rows} at={i} sheet={sheet} paint={paint} fit={fit} onAround={onAround} />
          ))}
        </div>
      ) : null}
    </section>
  )
})

/** The square of something that is ticked off. */
export const Tick = () => (
  <i className="review-box" aria-hidden="true">
    <svg viewBox="0 0 12 12">
      <path d="m2.5 6.4 2.3 2.3 4.7-5.2" />
    </svg>
  </i>
)

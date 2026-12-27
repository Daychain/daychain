import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type FocusEvent, type KeyboardEvent, type MouseEvent, type PointerEvent, type Ref, type RefObject } from "react"
import { hasMod } from "../shell/shortcuts"
import { useStore } from "../store"
import { useDesk, type Cursor } from "./desk"
import { Files } from "./Files"
import type { File } from "./lines"
import { onFile } from "./notes"
import { spotOf, type Row } from "./pairs"
import { createReach, ReachContext } from "./reach"
import { SheetBox, type Fit } from "./SheetBox"
import { beginsAt, isOpen, PIECE, seenAs, spotOn, type Sheet } from "./sheets"

/** What the keys, the box for everything and the bar above the lines can ask of the lines. */
export type LinesHandle = {
  /** To the next place that changed, or the one before. */
  change: (by: 1 | -1) => void
  file: (by: 1 | -1) => void
  /** Ticks the file off and goes on to the next one that nobody saw. */
  seen: () => void
  note: () => void
  noteOnFile: () => void
  /** Folds or opens the file that somebody is in. */
  fold: () => void
  row: (sheet: number, row: number) => void
  /** To the first place that changed. */
  begin: () => void
  editor: () => void
}

type Props = {
  ref?: Ref<LinesHandle>
  sheets: readonly Sheet[]
  /** All files of the change, for the list at the side. */
  files: readonly File[]
  scroller: RefObject<HTMLElement | null>
  seen: Readonly<Record<string, string>>
  /** Left out where nobody ticks files off: between two tries. */
  onSeen?: ((path: string, seen: boolean) => void) | undefined
  folds: Readonly<Record<string, boolean>>
  onFold: (path: string, open: boolean) => void
  onEditor: (path: string, line: number) => void
  onAround?: ((file: File, gap: Row & { is: "gap" }) => Promise<void>) | undefined
}

const FIRST: Fit = { letters: 80, line: 19 }

export function LineByLine({ ref, sheets, files, scroller, seen, onSeen, folds, onFold, onEditor, onAround }: Props) {
  const desk = useDesk()
  const { cursor } = desk
  const area = useRef<HTMLDivElement | null>(null)
  const probe = useRef<HTMLElement | null>(null)
  const [reach] = useState(createReach)
  const [fit, setFit] = useState(FIRST)
  /** The file at the top of the window, for the list at the side. */
  const [at, setAt] = useState<string | null>(null)
  const still = useRef(0)
  /** The line at the top of the window, so that the reader stays at it when the lines are laid out another way. */
  const top = useRef<{ file: string; spot: string } | null>(null)

  const beside = useMemo(() => sheets.some(({ rows }) => rows.some((row) => row.is === "line" && row.cells.length === 2)), [sheets])
  // How many letters fit in a line. The letters all have the same width, so ten of them say it.
  useLayoutEffect(() => {
    const element = area.current
    if (!element || typeof ResizeObserver === "undefined") return
    const measure = () => {
      const letter = probe.current!.getBoundingClientRect()
      if (!letter.width) return
      const room = element.clientWidth / (beside ? 2 : 1) - (letter.width / 10) * 9
      const next = { letters: Math.max(10, Math.floor(room / (letter.width / 10))), line: letter.height }
      setFit((was) => (was.letters === next.letters && was.line === next.line ? was : next))
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [beside])

  // Which file is at the top. One question to the page for each time it is drawn, however many files there are.
  useEffect(() => {
    const box = scroller.current
    if (!box || !document.elementFromPoint) return
    let frame = 0
    const look = () => {
      frame = 0
      const lines = area.current?.getBoundingClientRect()
      if (!lines || performance.now() < still.current) return
      const from = Math.max(lines.top, box.getBoundingClientRect().top + 5 * fit.line)
      const there = document.elementFromPoint(lines.left + lines.width / 2, from + 4)
      const file = there?.closest<HTMLElement>("[data-file]")
      if (!file || !area.current!.contains(file)) return
      setAt(file.dataset.file!)
      const spot = there!.closest<HTMLElement>("[data-row-at]")?.dataset.rowAt
      top.current = spot && lines.top < box.getBoundingClientRect().top ? { file: file.dataset.file!, spot } : null
    }
    const soon = () => void (frame ||= requestAnimationFrame(look))
    soon()
    box.addEventListener("scroll", soon, { passive: true })
    return () => {
      box.removeEventListener("scroll", soon)
      cancelAnimationFrame(frame)
    }
  }, [scroller, fit.line, sheets])

  const sectionOf = (path: string) => [...(area.current?.querySelectorAll<HTMLElement>("[data-file]") ?? [])].find((each) => each.dataset.file === path)
  const goFile = useCallback((path: string) => {
    // It stays the chosen one, also when the page ends before it can stand at the top.
    still.current = performance.now() + 400
    setAt(path)
    sectionOf(path)?.scrollIntoView?.({ block: "start" })
  }, [])

  const goRow = useCallback(
    (index: number, row: number, range?: ReadonlySet<string>) => {
      const sheet = sheets[index]
      const line = sheet?.rows[row]
      if (!sheet || !line) return
      const { path } = sheet.file
      if (!isOpen(sheet.file, seen, folds)) onFold(path, true)
      const go = () => {
        reach.show(path, Math.floor(row / PIECE))
        const element = [...(sectionOf(path)?.querySelectorAll<HTMLElement>("[data-row-at]") ?? [])].find((each) => each.dataset.rowAt === line.at)
        element?.scrollIntoView?.({ block: "center" })
        return element
      }
      still.current = performance.now() + 400
      setAt(path)
      cursor.set({ file: path, row: line.at, range: range ?? new Set([line.at]), byKey: true })
      go()
      // What comes near gets its true height now, and that can move the line away again.
      requestAnimationFrame(() => requestAnimationFrame(go))
    },
    [sheets, seen, folds, onFold, reach, cursor],
  )

  const laid = useRef(beside)
  useEffect(() => {
    if (laid.current === beside) return
    laid.current = beside
    const was = top.current
    const sheet = was && sheets.find((each) => each.file.path === was.file)
    if (!sheet) return
    const row = sheet.rows.findIndex((each) => each.at === was.spot || (each.is === "line" && each.cells.some((cell) => cell && spotOf(cell.line) === was.spot)))
    if (row === -1) return
    still.current = performance.now() + 400
    const go = () => {
      reach.show(was.file, Math.floor(row / PIECE))
      const element = [...(sectionOf(was.file)?.querySelectorAll<HTMLElement>("[data-row-at]") ?? [])].find((each) => each.dataset.rowAt === sheet.rows[row]!.at)
      element?.scrollIntoView?.({ block: "start" })
    }
    let frame = requestAnimationFrame(() => (go(), (frame = requestAnimationFrame(go))))
    return () => cancelAnimationFrame(frame)
  }, [beside, sheets, reach])

  /** Where the reader is: at a line, or at the beginning of the file at the top. */
  const place = useCallback((): { sheet: number; row: number } => {
    const now = cursor.get()
    const sheet = sheets.findIndex((each) => each.file.path === (now?.file ?? at))
    if (sheet === -1) return { sheet: 0, row: -1 }
    return { sheet, row: now && now.file === sheets[sheet]!.file.path ? sheets[sheet]!.rows.findIndex((row) => row.at === now.row) : -1 }
  }, [sheets, at, cursor])

  const step = useCallback(
    (by: 1 | -1, fits: (sheet: Sheet, row: number) => boolean): boolean => {
      let { sheet, row } = place()
      for (;;) {
        const here = sheets[sheet]
        if (!here) return false
        for (row += by; row >= 0 && row < here.rows.length; row += by) {
          if (!fits(here, row)) continue
          goRow(sheet, row)
          return true
        }
        sheet += by
        // Files that are folded are left out on the way.
        while (sheets[sheet] && !isOpen(sheets[sheet]!.file, seen, folds)) sheet += by
        row = by === 1 ? -1 : (sheets[sheet]?.rows.length ?? 0)
      }
    },
    [place, sheets, goRow, seen, folds],
  )

  const current = useCallback(() => sheets[place().sheet], [sheets, place])
  const handle = useMemo<LinesHandle>(
    () => ({
      change: (by) => (area.current?.focus({ preventScroll: true }), void step(by, beginsAt)),
      file(by) {
        area.current?.focus({ preventScroll: true })
        const next = sheets[place().sheet + (at === null && !cursor.get() ? 0 : by)]
        if (!next) return
        const row = next.rows.find((each) => each.is === "line")
        cursor.set(row && isOpen(next.file, seen, folds) ? { file: next.file.path, row: row.at, range: new Set([row.at]), byKey: true } : null)
        goFile(next.file.path)
      },
      seen() {
        const now = place().sheet
        const sheet = sheets[now]
        if (!sheet || !onSeen) return
        const was = seenAs(sheet.file, seen) === "yes"
        onSeen(sheet.file.path, !was)
        if (was) return
        const next = [...sheets.slice(now + 1), ...sheets.slice(0, now)].find(({ file }) => seenAs(file, seen) !== "yes")
        cursor.set(null)
        if (!next) return
        // The next one counts at once, so that a second press is for it. The page goes there once this one is folded.
        still.current = performance.now() + 400
        setAt(next.file.path)
        requestAnimationFrame(() => goFile(next.file.path))
      },
      note() {
        if (!desk.may) return
        const now = cursor.get()
        const sheet = current()
        if (!sheet) return
        const rows = sheet.rows.flatMap((row, i) => (now?.file === sheet.file.path && now.range.has(row.at) ? [i] : []))
        const spot = rows.length ? spotOn(sheet, rows[0]!, rows.at(-1)!) : null
        desk.notes.write(spot ?? onFile(sheet.file.path))
      },
      noteOnFile() {
        const sheet = current()
        if (!desk.may || !sheet) return
        if (!isOpen(sheet.file, seen, folds)) onFold(sheet.file.path, true)
        desk.notes.write(onFile(sheet.file.path))
      },
      fold() {
        const sheet = current()
        if (sheet) onFold(sheet.file.path, !isOpen(sheet.file, seen, folds))
      },
      row: (sheet, row) => goRow(sheet, row),
      begin() {
        const sheet = sheets.findIndex((each) => each.rows.some((_, i) => beginsAt(each, i)))
        if (sheet !== -1) goRow(sheet, sheets[sheet]!.rows.findIndex((_, i) => beginsAt(sheets[sheet]!, i)))
      },
      editor() {
        const sheet = current()
        const row = sheet?.rows[place().row]
        const line = row?.is === "line" ? (row.cells.at(-1)?.line.new ?? row.cells[0]?.line.old) : null
        if (sheet) onEditor(sheet.file.path, line ?? 1)
      },
    }),
    [step, sheets, place, at, cursor, goFile, goRow, onSeen, seen, folds, onFold, desk.may, desk.notes, current, onEditor],
  )
  useImperativeHandle(ref, () => handle, [handle])

  /** The arrow keys go from line to line, with Shift they take the lines along, and Enter writes there. */
  const keys = (event: KeyboardEvent<HTMLDivElement>) => {
    // With the key for shortcuts it belongs to the app: that and Enter sends the notes.
    if (event.target !== event.currentTarget || event.altKey || hasMod(event)) return
    if (event.key === "Enter") (event.preventDefault(), handle.note())
    if (event.key === "Escape" && cursor.get()) (event.preventDefault(), cursor.set(null))
    const by = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0
    if (!by || (event.shiftKey && !cursor.get())) return
    event.preventDefault()
    if (!event.shiftKey) return void step(by, ({ rows }, i) => rows[i]!.is === "line")
    const now = cursor.get()!
    const { sheet, row } = place()
    const rows = sheets[sheet]!.rows
    let to = row + by
    while (rows[to] && rows[to]!.is !== "line") to += by
    if (rows[to]) goRow(sheet, to, reachTo(rows, now, to))
  }

  const press = (event: MouseEvent<HTMLDivElement>) => {
    const number = (event.target as HTMLElement).closest<HTMLElement>("button.review-no")
    const row = number?.closest<HTMLElement>("[data-row-at]")?.dataset.rowAt
    const path = number?.closest<HTMLElement>("[data-file]")?.dataset.file
    const sheet = sheets.find((each) => each.file.path === path)
    if (!number || !sheet) return
    const to = sheet.rows.findIndex((each) => each.at === row)
    const now = cursor.get()
    // With Shift it is about every line from the last one that was pressed.
    const range = event.shiftKey && now && now.file === path ? reachTo(sheet.rows, now, to) : new Set([row!])
    cursor.set({ file: sheet.file.path, row: row!, range, byKey: false })
    const rows = sheet.rows.flatMap((each, i) => (range.has(each.at) ? [i] : []))
    const spot = spotOn(sheet, rows[0]!, rows.at(-1)!, (number.closest<HTMLElement>("[data-side]")?.dataset.side as "old" | "new" | undefined) ?? null)
    if (spot) desk.notes.write(spot)
  }

  /** Whoever comes here with the keyboard sees where they are: at the first line of the file at the top. */
  const arrive = (event: FocusEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget || !event.target.matches(":focus-visible") || place().row !== -1) return
    const sheet = current()
    const row = sheet?.rows.find((each) => each.is === "line")
    if (sheet && row && isOpen(sheet.file, seen, folds)) cursor.set({ file: sheet.file.path, row: row.at, range: new Set([row.at]), byKey: true })
  }

  /** Text that is marked with the pointer is of one side: nobody wants old and new mixed when they copy it. */
  const mark = (event: PointerEvent<HTMLDivElement>) => {
    const side = (event.target as HTMLElement).closest<HTMLElement>("[data-side]")?.dataset.side
    if (side) event.currentTarget.dataset.marks = side
    else delete event.currentTarget.dataset.marks
  }

  return (
    <ReachContext value={reach}>
      <div className="review-lines">
        <Files files={files} shown={sheets} at={at} seen={seen} onSeen={onSeen} onGo={(path) => (cursor.set(null), goFile(path))} />
        <div ref={area} className="review-sheets" data-lines="" role="group" tabIndex={0} aria-label="The lines. The arrow keys go from line to line, and Enter writes a note." onFocus={arrive} onKeyDown={keys} onClick={press} onPointerDown={mark}>
          <code ref={probe} className="review-probe" aria-hidden="true">
            0000000000
          </code>
          {sheets.map((sheet) => (
            <SheetBox
              key={`${sheet.file.part}/${sheet.file.path}`}
              sheet={sheet}
              open={isOpen(sheet.file, seen, folds)}
              onTurn={onFold}
              seen={seenAs(sheet.file, seen)}
              onSeen={onSeen}
              fit={fit}
              onEditor={onEditor}
              onAround={onAround}
            />
          ))}
          <Aloud sheets={sheets} />
        </div>
      </div>
    </ReachContext>
  )
}

/** All lines between where somebody began and where they are now. */
function reachTo(rows: readonly Row[], now: Cursor, to: number): ReadonlySet<string> {
  const at = rows.findIndex((row) => row.at === now.row)
  const marked = rows.flatMap((row, i) => (now.range.has(row.at) ? [i] : []))
  // The other end stays where it is.
  const from = at === marked[0] ? (marked.at(-1) ?? at) : (marked[0] ?? at)
  return new Set(rows.slice(Math.min(from, to), Math.max(from, to) + 1).flatMap((row) => (row.is === "line" ? [row.at] : [])))
}

/** Says the line that a key went to, for who does not see it. */
function Aloud({ sheets }: { sheets: readonly Sheet[] }) {
  const { cursor } = useDesk()
  const now = useStore(cursor, (at) => at)
  const row = now?.byKey ? sheets.find((sheet) => sheet.file.path === now.file)?.rows.find((each) => each.at === now.row) : undefined
  const cell = row?.is === "line" ? (row.cells.at(-1) ?? row.cells[0]) : null
  const more = now && now.range.size > 1 ? `${now.range.size} lines, up to ` : ""
  return (
    <span className="sr-only" aria-live="polite">
      {cell ? `${more}line ${cell.line.new ?? cell.line.old}${cell.is === "add" ? ", new" : cell.is === "del" ? ", taken away" : ""}. ${cell.line.text.trim() || "Empty"}` : ""}
    </span>
  )
}

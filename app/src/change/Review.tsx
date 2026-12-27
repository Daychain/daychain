import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import type { ScreenProps } from "../tabs"
import { useCalls, useList, useRead, wordsOf } from "../calls"
import { parseDiff, type DiffLine } from "../diff"
import { NotRead, Reading } from "../goal/Reading"
import type { Change } from "../goal/made"
import { atIt } from "../goal/steps"
import { useTeam } from "../goal/use"
import { useFactory } from "../here"
import { useAction, useTabName } from "../place"
import { usePick, useTabScroll } from "../remember"
import { createStore, own } from "../store"
import { say, viewport } from "../ui"
import { copy } from "../actions"
import { Button } from "../ui/Button"
import { LastHeard } from "../ui/Trouble"
import { Loading } from "../ui/Loading"
import { Page } from "../ui/Page"
import type { MenuItem } from "../ui/Menu"
import { useCompared, type Compared } from "./compared"
import { DeskContext, layEntries, type Cursor, type Desk } from "./desk"
import { opensEditors, openAt } from "./editor"
import { EditorWindow, useEditor } from "./EditorWindow"
import { Foot } from "./Foot"
import { Head } from "./Head"
import { InWords } from "./InWords"
import { LineByLine, type LinesHandle } from "./LineByLine"
import { useLines, type File } from "./lines"
import { NearProvider, useWatch } from "./near"
import { NotesAt } from "./Note"
import { useNotes, useSeenFiles, useSent, WHOLE } from "./notes"
import type { Row } from "./pairs"
import { useSending } from "./sending"
import { findIn, patchOf, sheetOf, sheetsSince, type Around } from "./sheets"
import { printOf } from "./since"
import { useCanSoon } from "./soon"
import { Tools, type Part } from "./Tools"
import type { Two } from "./Tries"
import { useWidth } from "./width"
import "../styles/review.css"

const isPart = (value: unknown): value is Part => value === "words" || value === "lines"
const isFolds = (value: unknown): value is Record<string, boolean> => !!value && typeof value === "object" && Object.values(value).every((each) => typeof each === "boolean")
const NO_FOLDS: Record<string, boolean> = {}
const NO_FILES: readonly File[] = []

/** So many lines around a place are asked for at once. */
const AROUND = 200

/** A change to read and to say something about. `arg` is its id. */
export function Review({ project, arg: id }: ScreenProps) {
  const change = useRead("changes.get", { project, change: id })
  useTabName(change.data && `Change: ${change.data.title}`)
  return (
    <Reading got={change} shape="page" what="This change" works="The goal, its talk and its plan.">
      {(it) => <Inside project={project} change={it} />}
    </Reading>
  )
}

/** How much room the pane has: for a phone's one column, for one column, or for old and new beside each other. */
const roomOf = (rem: number): "phone" | "small" | "wide" => (rem < 34 ? "phone" : rem < 60 ? "small" : "wide")

function Inside({ project, change }: { project: string; change: Change }) {
  const { id } = change
  const key = `${project}/review/${id}`
  const calls = useCalls()
  // On a phone the words come first, and elsewhere the lines are right below them.
  const [first] = useState<Part>(() => (viewport() === "phone" ? "words" : "lines"))
  const task = useRead("tasks.get", { project, task: id })
  const goal = useRead("goals.get", task.data?.task.goal ? { project, goal: task.data.task.goal } : null)
  const agents = useTeam(project)
  const [remarks] = useList("comments.list", { project, change: id, limit: 200 })
  const [part, setPart] = usePick<Part>(`${key}/part`, first, isPart)
  const [beside, setBeside] = usePick("review/beside", false)
  const [space, setSpace] = usePick("review/space", true)
  const [folds, setFolds] = usePick(`${key}/folds`, NO_FOLDS, isFolds)
  const [seen, setSeen] = useSeenFiles(project, id)
  const [sent, setSent] = useSent(project, id)
  const [since, setSince] = useState(false)
  const [two, setTwo] = useState<Two | null>(null)
  const [find, setFind] = useState<string | null>(null)
  const [foundAt, setFoundAt] = useState(0)
  const [around, setAround] = useState<Around>({})
  const [editor, setEditor] = useEditor(project)
  const [asks, setAsks] = useState<{ path: string; line: number } | null>(null)
  const [cursor] = useState(() => createStore<Cursor | null>(null))

  const pane = useRef<HTMLDivElement | null>(null)
  const scroller = useTabScroll<HTMLDivElement>(`${key}/${part}`)
  const watch = useWatch(scroller)
  const lines = useRef<LinesHandle | null>(null)
  const room = useWidth(pane, "wide", roomOf)

  // The lines are only read once somebody wants them. After that they are there at once.
  const [wanted, setWanted] = useState(part === "lines")
  useEffect(() => void (part === "lines" && setWanted(true)), [part])
  const read = useLines(project, wanted ? change : null)
  const compared = useCompared(project, two)

  const maker = change.by?.name ?? ""
  const busy = atIt({ id }, agents)
  const notes = useNotes(project, id)
  const files = read.is === "there" ? read.now.files : NO_FILES
  const sending = useSending({ project, change, seen: read.is === "there" ? read.now.seen : change.seen, files, notes, sent, setSent, maker, atIt: busy?.name ?? null, team: agents })
  const may = sending.drawn && !two

  const between = compared?.text ?? ""
  const otherFiles = useMemo<readonly File[]>(() => parseDiff(between).map((file) => ({ ...file, part: "code", print: printOf(file) })), [between])
  const shown = two ? otherFiles : files
  const way = useMemo(() => ({ beside: beside && room === "wide", space }), [beside, room, space])
  const sheets = useMemo(() => (since && sent && !two ? sheetsSince(shown, sent.kept, way, around) : shown.map((file) => sheetOf(file, way, around, null))), [shown, since, sent, two, way, around])

  const entries = useMemo(() => layEntries(notes.all, sent, remarks.data?.items ?? []), [notes.all, sent, remarks.data])
  const desk = useMemo<Desk>(() => ({ project, change, maker, team: agents, notes, may, entries: two ? new Map() : entries, cursor, find: find ?? "" }), [project, change, maker, agents, notes, may, two, entries, cursor, find])

  // ── What is looked for ──
  const places = useMemo(() => findIn(sheets, find ?? ""), [sheets, find])
  const goFound = useCallback(
    (to: number) => {
      const place = places[to]
      if (!place) return
      setFoundAt(to)
      lines.current?.row(place.file, place.row)
    },
    [places],
  )
  const onFind = (words: string | null) => {
    setFind(words)
    setFoundAt(0)
  }
  // The first place is shown as soon as there is one. The keyboard stays in the field.
  useEffect(() => {
    if (!find) return
    const frame = requestAnimationFrame(() => goFound(0))
    return () => cancelAnimationFrame(frame)
    // Only for other words, and not when the lines are drawn another way.
  }, [find])

  // Whoever asks for what is new wants to stand at it, and not at the notes above it.
  useEffect(() => {
    if (!since) return
    const frame = requestAnimationFrame(() => lines.current?.begin())
    return () => cancelAnimationFrame(frame)
  }, [since])

  // ── What can be done ──
  const openEditor = useCallback(
    (path: string, line: number) => {
      if (opensEditors() && !editor) setAsks({ path, line })
      else openAt(editor, path, line)
    },
    [editor],
  )
  const onSeen = useCallback(
    (path: string, is: boolean) => {
      const file = files.find((each) => each.path === path)
      setSeen((was) => {
        const { [path]: _old, ...rest } = was
        return is && file ? { ...rest, [path]: file.print } : rest
      })
      setFolds((was) => {
        const { [path]: _old, ...rest } = was
        return rest
      })
    },
    [files, setSeen, setFolds],
  )
  const onFold = useCallback((path: string, open: boolean) => setFolds((was) => ({ ...was, [path]: open })), [setFolds])

  const canRead = useCanSoon("projects.read", project)
  const commit = change.commit
  const onAround = useCallback(
    async (file: File, gap: Row & { is: "gap" }) => {
      // The nearest ones first, when there are more than anybody wants to see at once.
      const count = Math.min(AROUND, gap.hidden)
      const from = gap.from + gap.hidden - count
      const answer = await calls.ask("projects.read" as "changes.get", { project, path: file.path, commit: commit ?? undefined, from, lines: count } as never)
      if (answer.got !== "data") return void say("These lines could not be read. Everything else is there.")
      const text = (answer.data as unknown as { text: string }).text.split("\n").slice(0, count)
      const more = text.map<DiffLine>((line, i) => ({ kind: "ctx", old: gap.oldFrom + (from - gap.from) + i, new: from + i, text: line }))
      setAround((was) => ({ ...was, [file.path]: [...(own(was as Record<string, readonly DiffLine[]>, file.path) ?? []), ...more] }))
    },
    [calls, project, commit],
  )
  const canAround = canRead === "yes" && commit !== null && !two

  const toLines = () => {
    if (part !== "lines") setPart("lines")
  }
  const by = (run: (handle: LinesHandle) => void) => () => {
    toLines()
    if (lines.current) run(lines.current)
  }
  const hasSince = sent !== null && !two
  useAction("review.part", () => setPart(part === "words" ? "lines" : "words"), pane)
  useAction("review.next", by((handle) => handle.change(1)), pane)
  useAction("review.last", by((handle) => handle.change(-1)), pane)
  useAction("review.file.next", by((handle) => handle.file(1)), pane)
  useAction("review.file.last", by((handle) => handle.file(-1)), pane)
  useAction("review.seen", by((handle) => handle.seen()), pane)
  useAction("review.fold", by((handle) => handle.fold()), pane)
  useAction("review.note", part === "lines" && !two ? by((handle) => handle.note()) : () => may && notes.write(WHOLE), pane)
  useAction("review.note.file", by((handle) => handle.noteOnFile()), pane)
  useAction("review.beside", () => (room === "wide" ? (toLines(), setBeside(!beside)) : say("There is only room for one column here")), pane)
  useAction("review.since", () => (hasSince ? (toLines(), setSince(!since)) : say("You sent no notes on this change from here")), pane)
  useAction("review.space", () => (toLines(), setSpace(!space)), pane)
  useAction("review.find", () => (toLines(), setFind(find ?? "")), pane)
  useAction("review.editor", by((handle) => handle.editor()), pane)
  useAction("review.send", sending.send, pane)

  const menu = (): MenuItem[] => [
    ...(room === "phone" && hasSince ? [{ id: "since", label: "Only what is new since my notes", checked: since, onSelect: () => (toLines(), setSince(!since)) }] : []),
    { id: "space", label: "Show where only white space changed", checked: space, onSelect: () => setSpace(!space) },
    { id: "all", label: files.length && files.every((file) => own(seen, file.path) === file.print) ? "Mark all as not seen" : "Mark all as seen", disabled: !files.length, divided: true, onSelect: () => {
      const all = files.every((file) => own(seen, file.path) === file.print)
      setSeen(all ? {} : Object.fromEntries(files.map((file) => [file.path, file.print])))
      setFolds({})
    } },
    { id: "open", label: "Open every file", disabled: !files.length, onSelect: () => setFolds(Object.fromEntries(files.map((file) => [file.path, true]))) },
    { id: "close", label: "Fold every file", disabled: !files.length, onSelect: () => setFolds(Object.fromEntries(files.map((file) => [file.path, false]))) },
    { id: "copy", label: "Copy all lines as a patch", says: "For another program", disabled: !files.length, divided: true, onSelect: () => void copy(patchOf(files), "The patch") },
    ...(opensEditors() ? [{ id: "editor", label: "Your editor…", says: "Which one, and where the project is", onSelect: () => setAsks({ path: "", line: 1 }) }] : []),
  ]

  const whole = entries.get("") ?? []
  const has = !!sent && sent.back.length > 0 && sent.seen === change.seen
  return (
    <DeskContext value={desk}>
      <NearProvider value={watch}>
        <div className="review" ref={pane} data-part={part} data-beside={way.beside || undefined}>
          <div className="review-body" ref={scroller} tabIndex={-1} data-lines="">
            <Page wide>
              <Head project={project} change={change} task={task.data} goal={goal.data} />
              <Tools
                part={part}
                onPart={setPart}
                room={room}
                beside={beside}
                onBeside={setBeside}
                hasSince={hasSince}
                since={since}
                onSince={setSince}
                find={find}
                found={{ at: Math.min(foundAt, Math.max(0, places.length - 1)), of: places.length }}
                onFind={onFind}
                onFound={(by) => goFound((foundAt + by + places.length) % Math.max(1, places.length))}
                menu={menu}
              />
              {remarks.is === "failed" ? <NotRead why={remarks.why} what="The notes on this change" works="The change itself, and the notes that you have not sent." inside /> : null}
              {whole.length && !two ? (
                <section className="review-whole" aria-label="Notes on all of the change">
                  <NotesAt of={whole} />
                </section>
              ) : null}
              {part === "words" ? (
                <InWords
                  project={project}
                  change={change}
                  task={task.data}
                  goal={goal.data}
                  maker={maker}
                  onLines={() => setPart("lines")}
                  onCompare={(both) => {
                    setTwo(both)
                    setPart("lines")
                  }}
                />
              ) : two ? (
                <Between two={two} of={compared} onBack={() => setTwo(null)}>
                  <LineByLine ref={lines} sheets={sheets} files={shown} scroller={scroller} seen={NOTHING_SEEN} folds={folds} onFold={onFold} onEditor={openEditor} />
                </Between>
              ) : read.is === "loading" ? (
                <Loading shape="list" what="The lines" />
              ) : read.is === "failed" ? (
                <>
                  <NotRead why={read.why} what="The lines of this change" works="What it does in words, and who looked at it." inside />
                  <div className="buttons">
                    <Button onPress={read.again}>Read the lines again</Button>
                  </div>
                </>
              ) : (
                <>
                  {read.why ? <LastHeard at={change.updated} /> : null}
                  {!files.length ? (
                    <p className="review-none">Nothing was written yet. The lines stand here as soon as there are some.</p>
                  ) : since && !sheets.length ? (
                    <>
                      <p className="review-none">{maker || "Its maker"} has not changed anything since your notes. This list fills by itself.</p>
                      <div className="buttons">
                        <Button onPress={() => setSince(false)}>Show all of it</Button>
                      </div>
                    </>
                  ) : (
                    <LineByLine ref={lines} sheets={sheets} files={shown} scroller={scroller} seen={seen} onSeen={onSeen} folds={folds} onFold={onFold} onEditor={openEditor} onAround={canAround ? onAround : undefined} />
                  )}
                  {read.now.more ? (
                    <div className="review-more">
                      <p>This change is very long. This is the first part of it.</p>
                      <Button busy={read.reading} onPress={read.readOn}>
                        Read on
                      </Button>
                    </div>
                  ) : null}
                </>
              )}
            </Page>
          </div>
          <Foot project={project} change={change} goal={goal.data?.goal ?? null} lines={part === "lines" && files.length > 0} maker={maker} notes={notes} sending={sending} may={sending.drawn} tries={two !== null} newer={read.is === "there" && read.newer} onNewer={() => read.is === "there" && read.take()} has={has} />
          <EditorWindow
            key={asks ? "open" : "shut"}
            open={asks !== null}
            desk={editor}
            onClose={() => setAsks(null)}
            onDone={(next) => {
              setEditor(next)
              if (asks?.path) openAt(next, asks.path, asks.line)
              setAsks(null)
            }}
          />
        </div>
      </NearProvider>
    </DeskContext>
  )
}
const NOTHING_SEEN: Record<string, string> = {}

/** Two tries beside each other, with the same lines as the change itself. Nothing is written here: a note belongs to the change. */
function Between({ two, of, onBack, children }: { two: Two; of: Compared | null; onBack: () => void; children: ReactNode }) {
  const name = useFactory().seat.get().name
  const why = of?.why ? wordsOf(of.why, name) : null
  return (
    <>
      <div className="review-compared">
        <span>
          {two.says}. {of?.got.data?.apart ? "The later one began at another state of the project, so work of others is among these lines too." : "What is new came with the later one."}
        </span>
        <Button onPress={onBack}>Back to the change</Button>
      </div>
      {!of ? (
        <p className="review-none">This factory cannot lay two tries beside each other.</p>
      ) : (
        <Reading got={of.got} shape="list" what="The two tries" works="The change itself." inside>
          {() => (of.text ? children : <p className="review-none">There is no difference between them.</p>)}
        </Reading>
      )}
      {of?.readOn ? (
        <div className="review-more">
          <p role={why ? "alert" : undefined}>{why ? `The next part could not be read. ${why.what} ${why.now}` : "There is much that is different. This is the first part of it."}</p>
          <Button busy={of.reading} onPress={of.readOn}>
            Read on
          </Button>
        </div>
      ) : null}
    </>
  )
}

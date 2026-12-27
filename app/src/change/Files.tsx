import { IconSearch } from "@tabler/icons-react"
import { memo, useDeferredValue, useEffect, useMemo, useRef, useState } from "react"
import { plural } from "../format"
import { Field } from "../ui/Field"
import { rowKeys } from "../ui/Rows"
import { Counts } from "./Counts"
import { notesIn, useDesk } from "./desk"
import type { File } from "./lines"
import { Tick } from "./SheetBox"
import { seenAs, type Sheet } from "./sheets"

type Props = {
  files: readonly File[]
  /** Those of them that are drawn. While only what is new is shown, the others stand quietly below. */
  shown: readonly Sheet[]
  at: string | null
  seen: Readonly<Record<string, string>>
  onSeen?: ((path: string, seen: boolean) => void) | undefined
  onGo: (path: string) => void
}

/** With more files than this there is a field to find one. */
const MANY = 12

/** Every file of the change: which one somebody is in, which were seen, and where notes are. */
export function Files({ files, shown, at, seen, onSeen, onGo }: Props) {
  const { entries } = useDesk()
  const [find, setFind] = useState("")
  const words = useDeferredValue(find.trim().toLowerCase())
  const drawn = useMemo(() => new Set(shown.map((sheet) => sheet.file.path)), [shown])
  const list = useRef<HTMLDivElement | null>(null)
  const count = files.filter((file) => seenAs(file, seen) === "yes").length
  const wanted = files.filter((file) => file.path.toLowerCase().includes(words))
  const quiet = files.filter((file) => !drawn.has(file.path))

  // The list follows the lines, inside itself and never with the page.
  useEffect(() => {
    const box = list.current
    const row = box?.querySelector<HTMLElement>('[aria-current="true"]')?.parentElement
    if (!box || !row || box.scrollHeight <= box.clientHeight) return
    const top = row.offsetTop - box.offsetTop
    if (top < box.scrollTop || top + row.offsetHeight > box.scrollTop + box.clientHeight) box.scrollTop = top - box.clientHeight / 3
  }, [at])

  const part = (name: string, of: "code" | "tests") => {
    const rows = wanted.filter((file) => file.part === of && drawn.has(file.path))
    return rows.length ? (
      <>
        {of === "tests" ? <p className="review-files-part">{name}</p> : null}
        <ul aria-label={name}>
          {rows.map((file) => (
            <FileRow key={file.path} file={file} here={file.path === at} seen={seenAs(file, seen) === "yes"} notes={notesIn(entries, file.path)} onSeen={onSeen} onGo={onGo} />
          ))}
        </ul>
      </>
    ) : null
  }
  return (
    <nav className="review-files" aria-label="Files">
      <p className="review-files-count" role="status">
        {quiet.length ? `${files.length - quiet.length} of ${plural(files.length, "file", "files")}` : count ? (count === files.length ? "You have seen all of it" : `${count} of ${plural(files.length, "file", "files")} seen`) : plural(files.length, "file", "files")}
      </p>
      {files.length > MANY ? <Field label="Find a file" bare type="search" icon={IconSearch} example="Find a file" value={find} onChange={setFind} /> : null}
      <div ref={list} className="review-files-list" onKeyDown={rowKeys}>
        {part("Code", "code")}
        {part("Tests", "tests")}
        {words && !wanted.length ? <p className="review-files-none">No file is called that.</p> : null}
        {quiet.length ? (
          <p className="review-files-none">{quiet.length === files.length ? "" : `${plural(quiet.length, "other file is as it was", "other files are as they were")}.`}</p>
        ) : null}
      </div>
    </nav>
  )
}

const FileRow = memo(function FileRow({ file, here, seen, notes, onSeen, onGo }: { file: File; here: boolean; seen: boolean; notes: number; onSeen: Props["onSeen"]; onGo: Props["onGo"] }) {
  const name = file.path.slice(file.path.lastIndexOf("/") + 1)
  return (
    <li className="review-file" data-here={here || undefined}>
      {onSeen ? (
        <button type="button" role="checkbox" aria-checked={seen} aria-label={`Seen: ${name}`} title={seen ? "Seen" : "Mark as seen"} className="review-tick" tabIndex={-1} onClick={() => onSeen(file.path, !seen)}>
          <Tick />
        </button>
      ) : null}
      <button type="button" className="review-file-name" data-row aria-current={here || undefined} title={file.path} onClick={() => onGo(file.path)}>
        <span data-gone={file.state === "deleted" || undefined}>{name}</span>
        <small>{file.path.slice(0, -name.length - 1) || "At the top"}</small>
      </button>
      {notes ? (
        <span className="review-file-notes" title={plural(notes, "note", "notes")}>
          {notes}
          <span className="sr-only"> {notes === 1 ? "note" : "notes"}</span>
        </span>
      ) : null}
      {file.added || file.removed ? <Counts added={file.added} removed={file.removed} /> : <span className="review-file-same">{file.state === "renamed" ? "Moved" : ""}</span>}
    </li>
  )
})

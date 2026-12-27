import { IconChevronRight, IconFile, IconFolder, IconFolderOpen } from "@tabler/icons-react"
import { useEffect, useMemo, useState } from "react"
import type { Id } from "@protocol"
import { paintOf, piecesOf } from "../change/paint"
import type { DiffLine } from "../diff"
import { nameOfFile } from "../goal/made"
import { NotRead } from "../goal/Reading"
import { usePick } from "../remember"
import { Icon } from "../ui/Icon"
import { Loading } from "../ui/Loading"
import { Late } from "./Late"
import { useLook } from "./look"
import { shown } from "./plain"

const FOLDER_MS = 5_000
const FILE_MS = 2_000
/** A longer file is no file that somebody reads here. */
const LINES = 4_000

type Props = {
  project: Id
  attempt: number
  who: string
  keep: string
  /** Files that this work changed, as far as it is known, the first one shown at first. */
  changed: readonly string[]
}

/** The files in the closed computer, as they are now: the folders at the left, and what is in the chosen one. */
export function Files({ project, attempt, who, keep, changed }: Props) {
  const [chosen, setChosen] = usePick<string>(`${keep}/file`, "")
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set([""]))
  /** Names that turned out to be folders when somebody opened them. */
  const [folders, setFolders] = useState<ReadonlySet<string>>(() => new Set())
  const at = chosen || changed[0] || ""
  const turn = (path: string) => setOpen((now) => (now.has(path) ? new Set([...now].filter((each) => each !== path)) : new Set([...now, path])))
  const isFolder = (path: string) => {
    setFolders((now) => new Set([...now, path]))
    setOpen((now) => new Set([...now, path]))
    setChosen("")
  }
  return (
    <div className="mate-files">
      <nav className="mate-tree" aria-label={`Files in the computer of ${who}`}>
        <Folder project={project} attempt={attempt} path="" open={open} folders={folders} at={at} changed={changed} onTurn={turn} onChoose={setChosen} />
      </nav>
      {at ? <File key={at} project={project} attempt={attempt} path={at} onFolder={isFolder} /> : <p className="mate-none">Choose a file to see how it is now.</p>}
    </div>
  )
}

type FolderProps = {
  project: Id
  attempt: number
  path: string
  open: ReadonlySet<string>
  folders: ReadonlySet<string>
  at: string
  changed: readonly string[]
  onTurn: (path: string) => void
  onChoose: (path: string) => void
}

/** The names in one folder. A name that ends in a stroke is a folder of its own. */
function Folder(all: FolderProps) {
  const { project, attempt, path, open, folders, at, changed, onTurn, onChoose } = all
  const look = useLook("agents.files", { project, attempt, path }, FOLDER_MS)
  const names = useMemo(() => {
    const lines = look.data?.kind === "folder" ? look.data.text.split("\n").map((name) => name.trim()).filter((name) => name && name !== "./" && name !== "../") : []
    const all = lines.map((name) => ({ name: name.replace(/\/$/, ""), folder: name.endsWith("/") }))
    return all.sort((a, b) => Number(b.folder) - Number(a.folder) || a.name.localeCompare(b.name))
  }, [look.data])
  if (look.is === "loading") return path ? <p className="mate-tree-says">Reads…</p> : <Loading shape="list" what="The files" />
  if (look.is === "failed") return path ? <p className="mate-tree-says">This folder could not be read. We ask again.</p> : <NotRead why={look.why!} what="The files" works="The story of the work, and the work itself." inside />
  if (!names.length) return <p className="mate-tree-says">{look.is === "none" ? "This folder is not there any more." : "Nothing is in here."}</p>
  return (
    <ul>
      {names.map(({ name, folder }) => {
        const full = path ? `${path}/${name}` : name
        const isOpen = open.has(full)
        const inside = folder || folders.has(full)
        const touched = inside ? changed.some((each) => each.startsWith(`${full}/`)) : changed.includes(full)
        return (
          <li key={full}>
            <button type="button" aria-expanded={inside ? isOpen : undefined} aria-current={!inside && full === at ? "true" : undefined} title={shown(full)} onClick={() => (inside ? onTurn(full) : onChoose(full))}>
              {inside ? <Icon of={IconChevronRight} size={12} /> : <span className="mate-tree-room" />}
              <Icon of={inside ? (isOpen ? IconFolderOpen : IconFolder) : IconFile} size={14} />
              <span className="truncate">{shown(name)}</span>
              {touched && !(inside && isOpen) ? <span className="mate-tree-note">changed</span> : null}
            </button>
            {inside && isOpen ? <Folder {...all} path={full} /> : null}
          </li>
        )
      })}
    </ul>
  )
}

function File({ project, attempt, path, onFolder }: { project: Id; attempt: number; path: string; onFolder: (path: string) => void }) {
  const look = useLook("agents.files", { project, attempt, path }, FILE_MS)
  const folder = look.data?.kind === "folder"
  useEffect(() => {
    if (folder) onFolder(path)
    // The way to say it is another one with every drawing, and it is said once.
  }, [folder, path])
  const text = look.data?.kind === "file" ? look.data.text : null
  const lines = useMemo(() => {
    if (text === null) return []
    const all = shown(text).replace(/\n$/, "").split("\n")
    return all.slice(0, LINES).map((line, i): DiffLine => ({ kind: "ctx", old: i + 1, new: i + 1, text: line }))
  }, [text])
  const paint = useMemo(() => paintOf(path, lines), [path, lines])
  const more = text === null ? 0 : text.split("\n").length - lines.length
  if (look.is === "loading" || folder) return <Loading shape="list" what={nameOfFile(path)} />
  if (look.is === "failed") return <NotRead why={look.why!} what="This file" works="The other files, and the work itself." inside />
  if (look.is === "none") return <p className="mate-none">{shown(nameOfFile(path))} is not there any more.</p>
  return (
    <div className="mate-file">
      <p className="mate-file-name">{shown(path)}</p>
      {look.is === "late" ? <Late at={look.at} /> : null}
      {text!.includes("\u0000") ? (
        <p className="mate-none">This file is no text, so there is nothing to read in it.</p>
      ) : text === "" ? (
        <p className="mate-none">This file is empty.</p>
      ) : (
        <pre className="mate-code" tabIndex={0} role="region" aria-label={`What is in ${shown(nameOfFile(path))}`}>
          {lines.map((line) => (
            <span key={line.new} className="mate-code-line" data-line={line.new}>
              {piecesOf(line.text, paint.get(line)).map((piece, j) => (piece.ink ? <span key={j} data-ink={piece.ink}>{piece.text}</span> : piece.text))}
              {"\n"}
            </span>
          ))}
        </pre>
      )}
      {more > 1 ? <p className="mate-quiet">{more.toLocaleString("en")} more lines are not shown.</p> : null}
    </div>
  )
}

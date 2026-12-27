import { IconArrowUp, IconFile, IconPhoto, IconPlus, IconX } from "@tabler/icons-react"
import { useId, useLayoutEffect, useRef, useState, type ClipboardEvent, type ComponentType, type DragEvent, type KeyboardEvent, type ReactNode, type Ref, type RefObject } from "react"
import { secretsIn } from "../../../engine/src/secrets"
import { SAY } from "../words"
import { Button, IconButton } from "./Button"
import { Icon } from "./Icon"
import { mentionAt, Mentions, type Mentioned, type MentionKeys } from "./Mentions"
import { StateMark } from "./StateMark"
import "../styles/writing.css"

/** What a slash as the first letter opens. It takes the keys that it needs, and leaves the others to the field. */
export type Finds = { keys: (event: KeyboardEvent<HTMLElement>) => boolean }
export type FindsProps = { query: string; field: RefObject<HTMLElement | null>; onDone: () => void; ref: Ref<Finds> }

type Props = {
  /** What to write: "What do you want to make better?", "Say something to Mara". */
  asks: string
  /** Who reads it, always: "Everybody in this goal reads it". */
  reader: ReactNode
  /** The text belongs to who shows this, so it can be kept for each place. See `useTabDraft`. */
  value: string
  onChange: (text: string) => void
  /** Sends the text and the files. Who shows this empties the field once they arrived, and not before. */
  onSend: () => void
  /** Pictures and files that go along. Without `onFiles` there is no button for them. */
  files?: readonly File[]
  onFiles?: (files: File[]) => void
  /** Finds people, colleagues, goals and files for what stands after an "@". Without it an "@" is a letter. */
  mention?: (words: string) => readonly Mentioned[]
  /** The box for everything, for a text that begins with a slash. Escape makes a letter of the slash. */
  finds?: ComponentType<FindsProps>
  /** Leads to the vault, for a text with a key in it. Such a text is never sent. */
  onVault?: () => void
  /** Why nothing can be sent now. Writing goes on, and what stands in the field stays. */
  off?: string
  sending?: boolean
  /** Other buttons for the same talk, for example "Take over". */
  act?: ReactNode
  /** The name of the button that sends. */
  send?: string
  autoFocus?: boolean
}

const isPicture = (file: File) => /^image\//.test(file.type)

/**
 * The field to write in, for a wish, a message and a note. It says who reads it and grows to eight lines. Enter sends,
 * Shift with Enter begins a new line. Files come by the button, by dropping and by pasting.
 */
export function Writing({ asks, reader, value, onChange, onSend, files = [], onFiles, mention, finds: Finds, onVault, off, sending = false, act, send = SAY.send, autoFocus }: Props) {
  const id = useId()
  const form = useRef<HTMLFormElement | null>(null)
  const area = useRef<HTMLTextAreaElement | null>(null)
  const chooser = useRef<HTMLInputElement | null>(null)
  const list = useRef<MentionKeys | null>(null)
  const box = useRef<Finds | null>(null)
  /** Escape was pressed at this slash. */
  const [letter, setLetter] = useState(false)
  const [caret, setCaret] = useState(0)
  /** Escape was pressed at this "@": it is a letter. */
  const [plain, setPlain] = useState(false)
  const [at, setAt] = useState<string | null>(null)
  const [over, setOver] = useState(false)
  /** The text that was held back because a key is in it. It counts until the text is another one. */
  const [held, setHeld] = useState<string | null>(null)

  const words = mention && !plain ? mentionAt(value, caret) : null
  const found = words === null ? [] : mention!(words).slice(0, 7)
  const slash = !!Finds && !letter && value.startsWith("/") && !value.includes("\n")
  const empty = !value.trim() && !files.length
  const isHeld = held !== null && held === value

  // Grow with the text, up to the height the style allows, then scroll inside.
  useLayoutEffect(() => {
    const element = area.current
    if (!element) return
    // What stands around it keeps its height while it is measured. A list above would lose its place otherwise.
    const around = element.parentElement!
    around.style.minHeight = `${around.offsetHeight}px`
    element.style.height = "auto"
    element.style.height = `${element.scrollHeight}px`
    around.style.minHeight = ""
  }, [value])

  const give = () => {
    if (empty || sending || off) return
    if (secretsIn(value).length) return setHeld(value)
    onSend()
  }
  const add = (more: FileList | null) => {
    if (onFiles && more?.length) onFiles([...files, ...more])
  }
  const pick = (one: Mentioned) => {
    const from = caret - (words?.length ?? 0) - 1
    const before = `${value.slice(0, from)}@${one.name} `
    onChange(before + value.slice(caret))
    setCaret(before.length)
    requestAnimationFrame(() => {
      area.current?.focus()
      area.current?.setSelectionRange(before.length, before.length)
    })
  }

  const keys = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    // While an input method is composing (Japanese, Chinese, Korean), Enter picks a word.
    if (event.nativeEvent.isComposing || event.keyCode === 229) return
    if (list.current?.onKey(event)) return
    if (slash && event.key === "Escape") {
      // The Escape of this field, and not of the window around it.
      event.stopPropagation()
      return setLetter(true)
    }
    if (slash && !event.shiftKey && box.current?.keys(event)) return
    if (event.key !== "Enter" || event.shiftKey) return
    event.preventDefault()
    give()
  }
  const paste = (event: ClipboardEvent) => {
    if (!onFiles || !event.clipboardData.files.length) return
    event.preventDefault()
    add(event.clipboardData.files)
  }
  const drag = (event: DragEvent) => {
    if (!onFiles || !event.dataTransfer.types.includes("Files")) return
    event.preventDefault()
    setOver(event.type !== "dragleave" || form.current!.contains(event.relatedTarget as Node | null))
    if (event.type !== "drop") return
    setOver(false)
    add(event.dataTransfer.files)
  }

  return (
    <form
      ref={form}
      className="writing"
      data-empty={empty || undefined}
      data-over={over || undefined}
      onSubmit={(event) => (event.preventDefault(), give())}
      onClick={(event) => event.target === event.currentTarget && area.current?.focus()}
      onDragOver={drag}
      onDragLeave={drag}
      onDrop={drag}
    >
      {slash ? <Finds ref={box} field={area} query={value.slice(1)} onDone={() => onChange("")} /> : null}
      {isHeld ? (
        <div className="writing-held" role="alert">
          <StateMark of="stuck" quiet />
          <span>{SAY.looksLikeKey}</span>
          {onVault ? <Button onPress={onVault}>{SAY.toVault}</Button> : null}
        </div>
      ) : null}
      {files.length ? (
        <ul className="writing-files" aria-label="Goes along">
          {files.map((file, i) => (
            <li key={`${file.name}-${i}`} className="chip">
              <Icon of={isPicture(file) ? IconPhoto : IconFile} size={14} />
              <span className="truncate">{file.name}</span>
              <IconButton icon={IconX} label={`${SAY.takeAway} ${file.name}`} onPress={() => onFiles?.(files.filter((_, j) => j !== i))} />
            </li>
          ))}
        </ul>
      ) : null}
      <textarea
        ref={area}
        rows={1}
        placeholder={asks}
        aria-label={asks}
        aria-describedby={`${id}-reader`}
        aria-autocomplete={mention ? "list" : undefined}
        aria-controls={found.length ? id : undefined}
        aria-activedescendant={found.length ? (at ?? `${id}-0`) : undefined}
        autoFocus={autoFocus}
        value={value}
        onChange={(event) => {
          setCaret(event.target.selectionStart)
          if (!event.target.value) setLetter(false)
          if (mentionAt(event.target.value, event.target.selectionStart) === null) setPlain(false)
          onChange(event.target.value)
        }}
        onSelect={(event) => setCaret(event.currentTarget.selectionStart)}
        onKeyDown={keys}
        onPaste={paste}
      />
      <div className="writing-foot">
        {onFiles ? (
          <>
            <IconButton icon={IconPlus} label={SAY.addFile} onPress={() => chooser.current?.click()} />
            <input ref={chooser} type="file" multiple hidden onChange={(event) => (add(event.target.files), (event.target.value = ""))} />
          </>
        ) : null}
        <span id={`${id}-reader`} className="writing-reader" role={off ? "status" : undefined}>
          {off ?? reader}
        </span>
        {act}
        <button type="submit" className="writing-send" aria-label={send} title={send} aria-disabled={empty || sending || !!off || undefined} aria-busy={sending || undefined}>
          <Icon of={IconArrowUp} />
        </button>
      </div>
      {found.length ? <Mentions ref={list} id={id} anchor={area} of={found} onPick={pick} onClose={() => setPlain(true)} onAt={setAt} /> : null}
    </form>
  )
}

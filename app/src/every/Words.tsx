// Words that are longer than a line, several of them, and names with a value each.

import { IconPlus, IconX } from "@tabler/icons-react"
import { useLayoutEffect, useRef, useState } from "react"
import { hasSecret } from "../ask/OwnWords"
import { Button, IconButton } from "../ui/Button"
import type { Option } from "./fields"

type Props = { label: string; value: string | undefined; onChange: (value: string | undefined) => void; wrong: boolean; says?: string; example?: string; rows?: number; mono?: boolean }

/** A field that grows with what stands in it. */
export function Long({ label, value = "", onChange, wrong, says, example, rows = 3, mono = false }: Props) {
  const area = useRef<HTMLTextAreaElement | null>(null)
  useLayoutEffect(() => {
    const element = area.current
    if (!element) return
    element.style.height = "auto"
    element.style.height = `${element.scrollHeight}px`
  }, [value])
  return (
    <>
      <textarea ref={area} className={mono ? "field every-long mono" : "field every-long"} rows={rows} value={value} placeholder={example} spellCheck={!mono} aria-label={label} aria-invalid={wrong || undefined} aria-describedby={says} onChange={(event) => onChange(event.target.value || undefined)} />
      {hasSecret(value) ? (
        <p className="field-wrong" role="alert">
          This looks like a key or a password. Others could read it here. It belongs into the vault.
        </p>
      ) : null}
    </>
  )
}

/** Several short ones, one on each line. What is typed stays as it is until somebody leaves the field. */
export function Lines({ value, onChange, ...rest }: Omit<Props, "value" | "onChange"> & { value: string[] | undefined; onChange: (value: string[] | undefined) => void }) {
  const [text, setText] = useState<string | null>(null)
  const read = (from: string): string[] => from.split("\n").map((line) => line.trim()).filter(Boolean)
  const shown = text !== null && read(text).join("\n") === (value ?? []).join("\n") ? text : (value ?? []).join("\n")
  return (
    <Long
      {...rest}
      rows={2}
      value={shown}
      onChange={(next = "") => {
        setText(next)
        const lines = read(next)
        onChange(lines.length ? lines : undefined)
      }}
    />
  )
}

type PairsProps = { label: string; of: readonly Option[] | null; value: Record<string, unknown> | undefined; onChange: (value: Record<string, unknown> | undefined) => void }

/** Names with a value each. An empty name is not sent. */
export function Pairs({ label, of, value, onChange }: PairsProps) {
  const [rows, setRows] = useState<{ name: string; is: string }[]>(() => {
    const given = Object.entries(value ?? {}).map(([name, is]) => ({ name, is: String(is) }))
    return given.length ? given : [{ name: "", is: "" }]
  })
  const change = (next: typeof rows) => {
    setRows(next)
    const full = next.filter(({ name, is }) => name.trim() && (is || !of))
    onChange(full.length ? Object.fromEntries(full.map(({ name, is }) => [name.trim(), is])) : undefined)
  }
  const set = (i: number, over: Partial<(typeof rows)[number]>) => change(rows.map((row, j) => (i === j ? { ...row, ...over } : row)))
  return (
    <div className="every-pairs">
      {rows.map((row, i) => (
        <div key={i} className="every-pair">
          <input className="field" type="text" autoComplete="off" spellCheck={false} aria-label={`${label}, name ${i + 1}`} placeholder="Name" value={row.name} onChange={(event) => set(i, { name: event.target.value })} />
          {of ? (
            <select className="field" aria-label={`${label}, for ${row.name || `name ${i + 1}`}`} value={row.is} onChange={(event) => set(i, { is: event.target.value })}>
              <option value="">Choose</option>
              {of.map(({ id, name }) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          ) : (
            <input className="field" type="text" autoComplete="off" spellCheck={false} aria-label={`${label}, value ${i + 1}`} placeholder="Value" value={row.is} onChange={(event) => set(i, { is: event.target.value })} />
          )}
          <IconButton icon={IconX} label={`Take away ${row.name || "this line"}`} onPress={() => change(rows.length > 1 ? rows.filter((_, j) => i !== j) : [{ name: "", is: "" }])} />
        </div>
      ))}
      <Button kind="bare" icon={IconPlus} onPress={() => setRows([...rows, { name: "", is: "" }])}>
        Add one more
      </Button>
    </div>
  )
}

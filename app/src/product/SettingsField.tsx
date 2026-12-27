import { useId } from "react"

type Props = { value: string; wrong: string | null; onChange: (text: string) => void }

/** Ordinary settings, one on each line. A key or a password never stands here: those are in the vault. */
export function SettingsField({ value, wrong, onChange }: Props) {
  const id = useId()
  return (
    <div className="field-line">
      <label htmlFor={id} className="field-name">
        Settings, one on each line
      </label>
      <textarea id={id} className="field product-settings" rows={Math.min(8, Math.max(3, value.split("\n").length + 1))} value={value} placeholder="SHOP_NAME = Garden" spellCheck={false} autoComplete="off" aria-invalid={wrong ? true : undefined} aria-describedby={`${id}-says`} onChange={(event) => onChange(event.target.value)} />
      <p id={`${id}-says`} className={wrong ? "field-wrong" : "field-says"} role={wrong ? "alert" : undefined}>
        {wrong ?? "No keys and no passwords. Those are in the vault, and the product gets them from there."}
      </p>
    </div>
  )
}

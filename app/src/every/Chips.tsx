// A few short words to press, of which one or more are chosen.

export type Chip = { id: string; name: string; /** The whole word, where the name is short. */ says?: string }

export function Chips({ label, of, chosen, onPress }: { label: string; of: readonly Chip[]; chosen: readonly string[]; onPress: (id: string) => void }) {
  return (
    <div className="every-chips" role="group" aria-label={label}>
      {of.map(({ id, name, says }) => (
        <button key={id} type="button" className="every-chip" aria-label={says} aria-pressed={chosen.includes(id)} onClick={() => onPress(id)}>
          <span className="truncate">{name}</span>
        </button>
      ))}
    </div>
  )
}

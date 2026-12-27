// Slips of the finger, in the names of commands and of options.

/** The name with the fewest different letters, when it is close enough to be a slip. */
export function closest(typed: string, names: string[]): string | null {
  // Two letters in the wrong order are one slip and not two.
  const distance = (a: string, b: string): number => {
    let before: number[] = [], row = [...Array(b.length + 1).keys()]
    for (let i = 1; i <= a.length; i++) {
      const next = [i]
      for (let j = 1; j <= b.length; j++) {
        const turned = i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1] ? before[j - 2]! + 1 : Infinity
        next.push(Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1), turned))
      }
      before = row; row = next
    }
    return row[b.length]!
  }
  const most = typed.length > 3 ? Math.max(2, Math.floor(typed.length / 4)) : 1
  const [best] = names.map(name => ({ name, off: distance(typed.toLowerCase(), name) })).sort((a, b) => a.off - b.off)
  return best && best.off <= most && best.off < typed.length ? best.name : null
}

// Says what is different between two readings of the same page. A model that has
// to compare two long texts from memory misses what else went with the thing it
// deleted, so the comparing is done here.

const mostLines = 10
const mostLength = 200

/** Without what changes even when a person would see no difference. */
export const plain = (reading: string): string => reading.replace(/ \[(ref=\w+|active|cursor=\w+)\]/g, "")

/** What the page says, line by line. A line that only names a kind of element says nothing. */
const linesOf = (reading: string): string[] =>
  plain(reading).split("\n").map((line) => line.trim().replace(/^- /, "")).filter((line) => line !== "" && !/^\/?[\w-]+:?$/.test(line))

export function changesBetween(before: string, after: string): string[] {
  const [old, now] = [linesOf(before), linesOf(after)]
  const gone = without(old, now)
  const came = without(now, old)
  if (gone.length + came.length > 0) return [...listed("Gone", gone), ...listed("New", came)]
  return [old.join("\n") === now.join("\n") ? "Nothing in its text is different." : "The same lines are there, in another order."]
}

/** The lines of `all` that `others` does not have, or not as often. */
function without(all: string[], others: string[]): string[] {
  const left = new Map<string, number>()
  for (const line of others) left.set(line, (left.get(line) ?? 0) + 1)
  return all.filter((line) => {
    const times = left.get(line) ?? 0
    left.set(line, times - 1)
    return times <= 0
  })
}

const listed = (what: string, lines: string[]): string[] => [
  ...lines.slice(0, mostLines).map((line) => `${what}: ${line.slice(0, mostLength)}`),
  ...(lines.length > mostLines ? [`${what}: ${lines.length - mostLines} more lines`] : []),
]

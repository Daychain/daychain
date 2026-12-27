/** Below zero when `a` is the older one. Both are written as "1.2.3". */
export function compare(a: string, b: string): number {
  const [x, y] = [a, b].map(text => text.split(".").map(Number)) as [number[], number[]]
  return x.map((part, index) => part - y[index]!).find(part => part !== 0) ?? 0
}

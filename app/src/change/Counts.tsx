/** Added and removed line counts, the only coloured text beside the name of a file. */
export function Counts({ added, removed }: { added: number; removed: number }) {
  return (
    <span className="review-counts">
      <span>+{added}</span>
      <span>−{removed}</span>
    </span>
  )
}

import type { Row } from "../connect/use"

/** Customers notice it. Only then it stands above everything else, and beside "Live" in the column. In a file of its own, because the first page needs it. */
export const isBroken = ({ kind, state }: Pick<Row<"places.list">, "kind" | "state">): boolean => kind === "live" && (state === "down" || state === "slow")

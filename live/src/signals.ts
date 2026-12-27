// A fault becomes work for the factory: facts and numbers, without anything about
// a customer and without a word that the product itself wrote.

import type { RawSignal } from "../../engine/src/loop/signals"
import type { Fault, FaultKind } from "../contract"

const TITLES: Record<FaultKind, string> = {
  down: "The product is down", errors: "Requests to the product fail", refused: "The product refuses many requests", slow: "The product is slow", crash: "The product keeps stopping", memory: "The product runs out of memory", disk: "The room for the data is running out",
  certificate: "The certificate could not be renewed", address: "The address no longer leads here", copy_failed: "The data could not be copied", change_failed: "The change of the data failed",
}
const SEVERITY: Record<FaultKind, 0 | 1 | 2 | 3> = { down: 0, errors: 1, refused: 1, slow: 2, crash: 1, memory: 1, disk: 1, certificate: 1, address: 1, copy_failed: 1, change_failed: 1 }

/** The same fault of the same release gives the same signal, so a hundred reports become one item. */
export const signalOf = (fault: Fault): RawSignal => ({
  source: "probe", kind: "regression", severity: SEVERITY[fault.kind], title: `${TITLES[fault.kind]} (version ${fault.release})`,
  body: [...fault.facts, ...(fault.path ? [`Address: ${fault.path}`] : []), ...fault.where.map(one => `In ${one.file}, line ${one.line}`), { nothing: "", started_again: "It was started again.", went_back: "The version before is live again.", called_a_person: "A person was told." }[fault.did]].filter(Boolean).join("\n"),
  fault: [fault.place, fault.kind, fault.release, fault.path ?? "", ...fault.where.map(one => `${one.file}:${one.line}`)], delivery: `${fault.key}:${fault.until ?? "open"}`,
})

/** Of an address only the words stay that stand in the source of the product. `/orders/mrs-smith` becomes `/orders/*`. */
export function pathShape(path: string, words: ReadonlySet<string>): string {
  const parts = path.split(/[?#]/)[0]!.split("/").filter(Boolean).slice(0, 8)
  return `/${parts.map(part => (words.has(part) ? part : "*")).join("/")}`
}

// One file of the factory, as it stands there.

import { useCan, useRead, type Got } from "../calls"
import type { Output } from "../../../api/operations"
import { isThere } from "../connect/use"
import { useAround } from "../settings/around"

export type Part = Output<"parts.get">
/** What stands in it. A part without a file has no text. */
export const textOf = (part: Part | null | undefined): string => part?.text ?? ""

/** Null: this factory does not show its files, or not to this person. */
export function usePart(kind: "worker" | "skill", name: string): Got<Part> | null {
  const { project } = useAround()
  const can = useCan("parts.get", project?.id)
  const got = useRead("parts.get", isThere(can) && project ? { project: project.id, kind, name } : null)
  return isThere(can) ? got : null
}

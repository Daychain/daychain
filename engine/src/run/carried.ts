// When only a part of what was agreed is tried again, the new run takes over the
// rest with its proof, so that one run always holds the whole picture.

import { constants } from "node:fs"
import { copyFile, mkdir } from "node:fs/promises"
import { dirname, join } from "node:path"
import type { Contract, Id, ValidationRun } from "../contract"

/** The new run with what the one before it proved. The files are copied, because each run has a folder of its own. */
export async function together(contract: Contract, run: ValidationRun, before: { run: ValidationRun; ids: Set<Id> }, evidence: string): Promise<ValidationRun> {
  const old = partOf(before.run, before.ids), name = (id: string): string => (id.includes(".") ? id : `${before.run.id}.${id}`)
  for (const { file } of old.evidence) {
    await mkdir(dirname(join(evidence, run.id, file)), { recursive: true, mode: 0o700 })
    await copyFile(join(evidence, before.run.id, file), join(evidence, run.id, file), constants.COPYFILE_EXCL)
  }
  const verdicts = [...old.verdicts.map(verdict => ({ ...verdict, evidence: verdict.evidence.map(name) })), ...run.verdicts], place = (id: Id): number => contract.assertions.findIndex(assertion => assertion.id === id)
  return { ...run, verdicts: verdicts.sort((a, b) => place(a.assertion) - place(b.assertion)), evidence: [...old.evidence.map(item => ({ ...item, id: name(item.id) })), ...run.evidence], discovered: [...new Set([...before.run.discovered, ...run.discovered])] }
}

/** One run with nothing in it but these. */
export const partOf = (run: ValidationRun, ids: ReadonlySet<Id>): ValidationRun => ({ ...run, verdicts: run.verdicts.filter(verdict => ids.has(verdict.assertion)), evidence: run.evidence.filter(item => item.assertion !== null && ids.has(item.assertion)) })

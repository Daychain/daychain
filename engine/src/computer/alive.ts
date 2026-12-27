// Whether a computer still does anything. What a product does and what becomes
// of the machine it runs on look the same from outside: nothing answers. So
// whoever is about to blame the product asks this first.

import type { Computer } from "./contract.ts"

const answerMs = 20_000

/** Runs the smallest command there is. Every computer has Perl, because the engine's own programs in it are written in that. */
export const alive = (computer: Pick<Computer, "exec">): Promise<boolean> =>
  computer.exec(["perl", "-e", "0"], { timeoutMs: answerMs }).then(({ exitCode }) => exitCode === 0, () => false)

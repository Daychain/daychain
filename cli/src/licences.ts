// `daychain licences`: whoever hands the program on has to hand this on with it, so it is inside. tools/licences.ts gathers it while the program is
// built, and from the sources it is gathered when the command is called.

import { licences } from "../../tools/licences" with { type: "macro" }
import type { Called, Outcome } from "./context"

const TEXT = licences()

export async function show({ terminal, flags }: Called): Promise<Outcome> {
  // As it is: a licence is not folded to the width of a window.
  if (!flags.json) terminal.stdout.write(TEXT)
  return { data: { text: TEXT } }
}

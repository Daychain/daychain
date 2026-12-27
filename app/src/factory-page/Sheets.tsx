// The sheet at the right: one thing of the factory, while the page stays in view. What was open stays drawn while it closes.

import { useState } from "react"
import { Side } from "../connect/Side"
import { useStore } from "../store"
import { closeSheet, sheet, type Sheet } from "./asked"
import { Colleague } from "./Colleague"
import { MadeOne } from "./MadeOne"
import { RuleOne } from "./RuleOne"
import { SkillOne } from "./SkillOne"
import { Versions } from "./Versions"

export function Sheets() {
  const open = useStore(sheet, (it) => it)
  const [last, setLast] = useState<Sheet | null>(open)
  if (open && open !== last) setLast(open)
  if (!open) return <Side open={false} onClose={closeSheet} title={last ? "A part of the factory" : ""}>{null}</Side>
  switch (open.is) {
    case "colleague":
      return <Colleague key={open.key} of={open.key} />
    case "skill":
      return <SkillOne key={open.key} of={open.key} />
    case "rule":
      return <RuleOne key={open.id} of={open.id} />
    case "made":
      return <MadeOne key={open.id} of={open.id} />
    case "versions":
      return <Versions key={open.about ?? ""} at={open.at} about={open.about} />
  }
}

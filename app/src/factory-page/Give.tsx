// Giving a step to somebody else, on the spot. What that changes is shown first.

import { useState } from "react"
import { say } from "../ui"
import { Icon } from "../ui/Icon"
import { MenuButton } from "../ui/Menu"
import { IconChevronDown } from "@tabler/icons-react"
import { useAround } from "../settings/around"
import { Differs } from "./Differs"
import type { Worker } from "./read"
import { useShape } from "./shape"
import { stageName } from "./way"

export function Give({ stage, now, workers }: { stage: string; now: Worker; workers: readonly Worker[] }) {
  const { project, told } = useAround()
  const shape = useShape("settings.set")
  const [to, setTo] = useState<Worker | null>(null)
  const key = `blueprint/${stage}/worker`
  // Fixed by an organization, or somebody who may only look.
  if (!shape.drawn || told.get(key)?.locked || workers.length < 2) return null
  const choose = (worker: Worker): void => {
    if (worker.key === now.key) return
    setTo(worker)
    void shape.look({ project: project?.id, key, value: worker.key })
  }
  return (
    <div className="how-under">
      {shape.is === "idle" && shape.now.is !== "asks" ? (
        <MenuButton
          label={`${stageName(stage)} is done by ${now.title}. Give it to somebody else`}
          title="Give this step to somebody else"
          className="button"
          placement="bottom-start"
          items={workers.map((worker) => ({ id: worker.key, label: worker.title, says: worker.does, checked: worker.key === now.key, onSelect: () => choose(worker) }))}
        >
          <span>Give it to somebody else</span>
          <Icon of={IconChevronDown} size={12} />
        </MenuButton>
      ) : null}
      <Differs of={shape} yes={`Give it to the ${(to?.title ?? "other one").toLowerCase()}`} says="the change of a step" onNever={shape.drop} onDone={() => say(`${to?.title} does this step from the next task on`)} />
    </div>
  )
}

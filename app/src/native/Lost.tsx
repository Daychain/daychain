// Somebody said that all your ways to say yes are lost, and gave a new one. If it was not you, you hear of it here while there is still time: the new
// one counts only after a day.

import { useState } from "react"
import { useEach, useChange } from "../calls"
import type { Factory } from "../factory"
import { FactoryContext, factories, useFactory } from "../here"
import { useStore } from "../store"
import { BrandMark } from "../ui/BrandMark"
import { Button } from "../ui/Button"
import { Sheet } from "../ui/Sheet"
import { When } from "../ui/When"
import { useAppKey, type Way } from "./key"
import "../styles/window.css"

const NOTHING = {} as const

export function Lost() {
  const all = useStore(factories, (list) => list)
  const lists = useEach(all, "proofs.list", NOTHING)
  const [seen, setSeen] = useState<readonly string[]>([])
  for (const { factory, got } of lists) {
    const way = got.data?.items.find(({ id, counts }) => counts && !seen.includes(id))
    if (way)
      return (
        <FactoryContext value={factory}>
          <Told key={way.id} way={way} factory={factory} onClose={() => setSeen((before) => [...before, way.id])} />
        </FactoryContext>
      )
  }
  return null
}

function Told({ way, factory, onClose }: { way: Way; factory: Factory; onClose: () => void }) {
  const app = useAppKey(useFactory())
  const no = useChange("proofs.remove")
  // Said in this app, a moment ago or since.
  if ("card" in app && app.card.id === way.id) return null
  return (
    <Sheet open onClose={onClose} side="center" label="Somebody wants to say yes in your name" className="system-window" urgent>
      <p className="system-from">
        <BrandMark />
        <span>{factory.seat.get().name}</span>
      </p>
      <div className="system-inside">
        <h2>Somebody wants to say yes in your name</h2>
        <p>
          It was said that all your ways to say yes are lost, and that {way.kind === "app" ? "the app on" : `a ${way.kind} named`} “{way.name}” takes their place. That counts from <When at={way.counts!} withTime />.
        </p>
        <div className="buttons buttons-apart">
          <Button first busy={no.busy} onPress={() => void no.send({ id: way.id }, { says: "taking it away" }).then(onClose)}>
            It was not me
          </Button>
          <Button kind="bare" onPress={onClose}>
            It was me
          </Button>
        </div>
      </div>
    </Sheet>
  )
}

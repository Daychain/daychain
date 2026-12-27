import { IconPlus } from "@tabler/icons-react"
import { lazy, Suspense, useState } from "react"
import { useApp } from "../here"
import { IconButton } from "../ui/Button"
import { useHasRooms } from "./list"

// The column is there from the start, and this window is not.
const NewRoom = lazy(() => import("./NewRoom").then((all) => ({ default: all.NewRoom })))

/** `+` beside "Messages": whom you want to write to, or a room of your own. */
export function NewMessage() {
  const [open, setOpen] = useState(false)
  const projects = useApp((state) => state.workstreams)
  const can = useHasRooms(projects[0]?.id)
  if (!projects.length || (can !== "yes" && can !== "away")) return null
  return (
    <>
      <IconButton icon={IconPlus} label="New message" onPress={() => setOpen(true)} />
      {open ? (
        <Suspense fallback={null}>
          <NewRoom onClose={() => setOpen(false)} />
        </Suspense>
      ) : null}
    </>
  )
}

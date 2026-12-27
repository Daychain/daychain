import { useSyncExternalStore } from "react"
import { lastHeard, useStatus } from "../calls"
import { useName } from "../ask/name"
import { useFactory } from "../here"
import { useStore } from "../store"
import { LastHeard, TroubleCard } from "../ui/Trouble"
import { useFix, type Ways } from "./useFix"
import { broken, type Break } from "./words"

const online = (tell: () => void): (() => void) => {
  window.addEventListener("online", tell)
  window.addEventListener("offline", tell)
  return () => {
    window.removeEventListener("online", tell)
    window.removeEventListener("offline", tell)
  }
}
const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])(:|\/|$)/

/** Whether this factory cannot be reached, and why, as far as the app can know. Null while it answers or was not asked yet. */
export function useBreak(): Break | null {
  const factory = useFactory()
  const { is } = useStatus()
  const inside = useStore(factory.login, ({ token }) => token !== null)
  const where = useStore(factory.seat, (seat) => seat.where)
  const connected = useSyncExternalStore(online, () => navigator.onLine)
  if (!inside) return "out"
  if (is !== "away") return null
  // A factory on this device does not need the internet, so that would be the wrong thing to say.
  return connected || LOCAL.test(where) ? "away" : "offline"
}

/** A page of a factory of which nothing is known here. When something is, the page stays and gets `OldNote`. */
export function Away({ ways, inside }: { ways?: Ways; inside?: boolean }) {
  const factory = useFactory()
  const name = useName()
  const is = useBreak() ?? "away"
  const { heard } = useStatus()
  const { title, works, we, you, fix, mark } = broken(is, name, "")
  const { button } = useFix(fix, ways)
  return <TroubleCard mark={mark} title={title} works={works} we={we} you={you} fix={button} details={is === "out" ? undefined : [title, `Address: ${factory.seat.get().where}`, heard ? `Last heard: ${new Date(heard).toISOString()}` : "Never heard", `Now: ${new Date().toISOString()}`].join("\n")} inside={inside} />
}

/** Above a page that shows what was last heard. Nothing while the factory answers. */
export function OldNote() {
  const { is, heard } = useStatus()
  return is === "away" && heard ? <LastHeard at={heard} /> : null
}

/** For the line under the top bar. */
export function useBroken(): ReturnType<typeof broken> | null {
  const name = useName()
  const is = useBreak()
  const { heard } = useStatus()
  return is === null ? null : broken(is, name, lastHeard(heard))
}

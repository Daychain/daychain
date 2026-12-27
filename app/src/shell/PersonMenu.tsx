import { IconDeviceMobile, IconFlag, IconHelp, IconInbox, IconKeyboard, IconLogout, IconMoon, IconPlayerPause, IconRoute, IconSparkles, IconWindow } from "@tabler/icons-react"
import { ACTIONS, can, contextOf, perform } from "../actions"
import { useApp, useFactory } from "../here"
import { hint } from "../keys"
import { useStore } from "../store"
import { PersonFace } from "../ui/Faces"
import { Icon, type TablerIcon } from "../ui/Icon"
import { MenuButton, type MenuItem } from "../ui/Menu"

/** What is about you and this device. Each is an action like any other, and only what can be done now stands here. */
const LINES: { action: string; name?: string; icon: TablerIcon; divided?: true }[] = [
  { action: "go.foryou", name: "What I said and answered", icon: IconInbox },
  { action: "tour", icon: IconRoute },
  { action: "news", icon: IconSparkles },
  { action: "go.help", icon: IconHelp },
  { action: "app.keys", icon: IconKeyboard },
  { action: "report", icon: IconFlag },
  { action: "people.phone", icon: IconDeviceMobile, divided: true },
  { action: "window.new", name: "A second window", icon: IconWindow },
  { action: "look.theme", icon: IconMoon },
  { action: "pause.all", icon: IconPlayerPause, divided: true },
  { action: "app.leave", icon: IconLogout, divided: true },
]

export function personItems(): MenuItem[] {
  const context = contextOf()
  return LINES.flatMap(({ action, name, icon, divided }): MenuItem[] => {
    const found = ACTIONS.find((each) => each.id === action)
    if (!found || !can(found, context)) return []
    return [{ id: action, label: name ?? found.name, hint: hint(action), lead: <Icon of={icon} />, ...(divided ? { divided } : {}), onSelect: () => void perform(found) }]
  })
}

export function PersonMenu() {
  const me = useApp((state) => state.me)
  const signedIn = useStore(useFactory().login, (login) => !!login.token)
  const name = me?.user.name ?? (signedIn ? "" : "Not signed in")
  return (
    <MenuButton label={name ? `${name}. More about you and this device` : "More about you and this device"} title={me ? `${me.user.name}, ${me.user.role}` : undefined} className="rail-row rail-person" placement="top-start" items={personItems}>
      {me ? <PersonFace name={me.user.name} quiet /> : null}
      <span className="rail-name truncate">{name}</span>
    </MenuButton>
  )
}

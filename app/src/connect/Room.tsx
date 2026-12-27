// What the three pages have in common: the room they scroll in, and which project they are about.

import { IconChevronDown } from "@tabler/icons-react"
import type { ReactNode } from "react"
import { useTabScroll } from "../remember"
import { Around, useAround } from "../settings/around"
import { Empty } from "../ui/Empty"
import { Icon } from "../ui/Icon"
import { Loading } from "../ui/Loading"
import { MenuButton } from "../ui/Menu"
import { Page, PageHead } from "../ui/Page"
import "../styles/start.css"
import "../styles/settings.css"
import "../styles/connect.css"

type Props = { tabId: string; title: string; says: string; children: ReactNode; /** Beside the page, not in it: its sheets and windows. */ over?: ReactNode }

export function Room(props: Props) {
  return (
    <Around>
      <Inside {...props} />
    </Around>
  )
}
function Inside({ tabId, title, says, children, over }: Props) {
  const scroll = useTabScroll<HTMLDivElement>(tabId)
  const { project, is } = useAround()
  return (
    <div className="connect" ref={scroll} tabIndex={-1}>
      <Page>
        <PageHead title={title} says={says} act={<ForProject />} />
        {/* Before the project is known nothing is asked: it would be asked again a moment later, for the project. */}
        {project || is !== "reading" ? children : <Loading shape="list" what={title.toLowerCase()} />}
      </Page>
      {over}
    </div>
  )
}

/** Each project has its own files, so what is connected in one is not connected in another. With one project there is nothing to say. */
function ForProject() {
  const { project, projects, choose } = useAround()
  if (!project || projects.length < 2) return null
  return (
    <MenuButton label={`For ${project.name}. Choose another project`} title="Choose another project" className="button connect-rule" placement="bottom-end" items={projects.map(({ id, name }) => ({ id, label: name, checked: id === project.id, onSelect: () => choose(id) }))}>
      <span className="truncate">For {project.name}</span>
      <Icon of={IconChevronDown} size={12} />
    </MenuButton>
  )
}

/** Said plainly, because the way here stands in the box and in the settings of every factory. */
export function NotYet({ what }: { what: string }) {
  return <Empty title="This factory cannot do that yet">{`It is a version that cannot ${what}. After its next update this page has it by itself.`}</Empty>
}

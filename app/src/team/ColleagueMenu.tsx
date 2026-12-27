import { IconDots } from "@tabler/icons-react"
import { useState } from "react"
import type { Id } from "@protocol"
import { Tell } from "../goal/Tell"
import { Say } from "../goal/acts"
import { useDoing } from "../goal/use"
import type { Agent } from "../goal/words"
import { useOpen } from "../place"
import { say } from "../ui"
import { Icon } from "../ui/Icon"
import { MenuButton, type MenuItem } from "../ui/Menu"
import { Window } from "../ui/Window"
import { Told } from "./Told"
import { useMaySee } from "./ways"

/** What can be done with a colleague, as a menu with the windows that follow from it. `here`: which page of it is open already. */
export function ColleagueMenu({ project, agent, here }: { project: Id; agent: Agent; here?: "work" | "about" }) {
  const open = useOpen()
  const stop = useDoing("agents.stop", project)
  const [asked, setAsked] = useState<"tell" | "stop" | "told" | null>(null)
  const { attempt } = agent
  const busy = agent.state === "working" && attempt !== null
  const told = useMaySee("attempts.brief", project)

  const items: MenuItem[] = []
  if (!here) items.push({ id: "open", label: `See ${agent.name}`, onSelect: () => open(`colleague:${agent.id}`, { ws: project, beside: true }) })
  if (agent.task) items.push({ id: "task", label: "See the piece of the plan", onSelect: () => open(`goal-task:${agent.task}`, { ws: project, beside: true }) })
  if (busy && !here) items.push({ id: "tell", label: `Say something to ${agent.name}…`, onSelect: () => setAsked("tell") })
  if (here !== "about") items.push({ id: "about", label: `About ${agent.name}`, says: "Skills, lessons, and the work so far", onSelect: () => open(`about:${agent.id}`, { ws: project, beside: true }) })
  if (attempt !== null && told) items.push({ id: "told", label: `What ${agent.name} was told`, onSelect: () => setAsked("told") })
  if (busy && stop.drawn) items.push({ id: "stop", label: `Stop ${agent.name}…`, divided: items.length > 0, disabled: !!stop.off, title: stop.off, onSelect: () => setAsked("stop") })
  if (!items.length) return null
  const close = () => setAsked(null)
  return (
    <>
      <MenuButton label={`What you can do with ${agent.name}`} items={items}>
        <Icon of={IconDots} />
      </MenuButton>
      {attempt !== null && told ? <Told project={project} attempt={attempt} who={agent.name} open={asked === "told"} onClose={close} /> : null}
      {busy ? (
        <>
          <Window open={asked === "tell"} onClose={close} title={`Say something to ${agent.name}`}>
            <Tell project={project} to={agent} attempt={attempt} keep={`${project}/goal-tell/${agent.id}`} onSent={close} />
          </Window>
          <Say
            open={asked === "stop"}
            title={`Stop ${agent.name}?`}
            asks="What should be different? You can leave it empty."
            reader="Whoever goes on reads it."
            yes={`Stop ${agent.name}`}
            doing={stop}
            send={(note) => stop.send({ project, attempt, ...note }, { says: "your wish to stop" })}
            done={() => say(`${agent.name} was stopped.`)}
            onClose={close}
          >
            <p>This try ends now, and what was not finished is lost. The task stays in the plan, and somebody begins with it again.</p>
          </Say>
        </>
      ) : null}
    </>
  )
}

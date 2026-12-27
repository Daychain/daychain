import { useEffect, useRef, useState, type RefObject } from "react"
import { actionOf, contextOf, factoryOf, menuOf, perform, readThing, type Context, type Thing } from "../actions"
import { findPane, paneOfTab } from "../bench/tree"
import { useRead } from "../calls"
import type { Factory } from "../factory"
import { markOf, type Work } from "../goals"
import { FactoryContext, useApp, useFactory } from "../here"
import { dataOf } from "../state"
import { plural } from "../format"
import { unfinished } from "../derive"
import { STATES, stateOfAgent, stateOfTask, stateOfWorkstream } from "../states"
import { Age } from "../ui/Age"
import { MenuList, type MenuItem } from "../ui/Menu"
import { Popover, type Anchor } from "../ui/Popover"
import { StateMark } from "../ui/StateMark"
import { SymbolTile } from "../ui/Tiles"
import { AgentFace } from "../ui/Faces"
import { doing, namesOf, workOf } from "../goal/words"
import { sayProven, saysOfGoal } from "../work/entries"
import { hasMod, isTyping } from "./shortcuts"

const WAIT = 550

/** A place on the screen as something a box can stand beside. The focus goes back to the element it was opened on. */
const spot = (x: number, y: number, from: HTMLElement | null): Anchor => ({ getBoundingClientRect: () => new DOMRect(x, y, 0, 0), contains: () => false, focus: () => from?.focus() })

/**
 * What the pointer does everywhere: the menu of the right mouse button, a click with the shortcut key that opens
 * beside, and the card that says more when the pointer or the keyboard rests on something.
 */
export function Pointing() {
  const factory = useFactory()
  const [menu, setMenu] = useState<{ items: MenuItem[]; label: string } | null>(null)
  const anchor = useRef<Anchor | null>(null)
  const [card, setCard] = useState<{ thing: Thing; factory: Factory } | null>(null)
  const over = useRef<HTMLElement | null>(null)

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const drop = () => {
      clearTimeout(timer)
      over.current?.removeAttribute("aria-describedby")
      over.current = null
      setCard(null)
    }
    const rest = (target: EventTarget | null) => {
      const element = (target as Element | null)?.closest?.<HTMLElement>("[data-thing]") ?? null
      // A hit in the box says what it is itself, and a card would lie over the ones below it.
      if (element?.closest(".found")) return drop()
      // Of a tab in front the content stands right below it. A card would lie over that.
      if (element?.closest(".tab[data-active]")) return drop()
      if (element === over.current) return
      drop()
      const thing = readThing(element)
      if (!element || !thing || thing.kind === "page") return
      over.current = element
      timer = setTimeout(() => {
        if (!element.isConnected || document.documentElement.dataset.dragging !== undefined) return
        element.setAttribute("aria-describedby", "hover-card")
        setCard({ thing, factory: factoryOf(element, factory) })
      }, WAIT)
    }
    const pointer = (event: PointerEvent) => event.pointerType !== "touch" && document.documentElement.dataset.view !== "phone" && rest(event.target)
    const focus = (event: FocusEvent) => ((event.target as Element).matches?.(":focus-visible") ? rest(event.target) : drop())
    const key = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || !document.getElementById("hover-card")) return drop()
      event.stopPropagation()
      drop()
    }

    const context = (event: MouseEvent) => {
      const target = event.target as HTMLElement
      // Text keeps the menu of the system: there it copies, looks up and corrects.
      if (isTyping(target) || target.closest("a[href]") || (getSelection()?.toString() && !target.closest(".tab"))) return
      const { root } = factory.bench.space()
      const uid = target.closest<HTMLElement>("[data-tab]")?.dataset.tab
      const pane = findPane(root, target.closest<HTMLElement>("[data-pane]")?.dataset.pane ?? null) ?? factory.bench.activePane()
      const thing = readThing(target)
      let found: { items: MenuItem[]; label: string } | null = null
      if (uid) {
        const own = paneOfTab(root, uid)!
        const now = contextOf(factory, { pane: own, tab: own.tabs.find((tab) => tab.uid === uid)! })
        found = { label: "Tab", items: [...menuOf(["tab"], now), ...apart(menuOf(["pane"], now, ["Panes"]))] }
      } else if (thing) {
        const of = factoryOf(target, factory)
        const now: Context = contextOf(of, of === factory ? { pane, thing } : { thing })
        found = { label: thing.kind === "goal" ? "This goal" : thing.arg || "This", items: thing.kind === "page" ? menuOf(["thing"], now) : menuOf(["thing", thing.kind], now) }
      } else if (target.closest(".column-header")) found = { label: "Pane", items: [...menuOf(["pane"], contextOf(factory, { pane })), ...apart(menuOf(["app"], contextOf(factory, { pane }), ["Layouts"]))] }
      if (!found?.items.length) return
      event.preventDefault()
      drop()
      // From the keyboard there is no place of the pointer: then it stands at the element.
      const at = target.getBoundingClientRect()
      const keyed = event.clientX === 0 && event.clientY === 0
      anchor.current = spot(keyed ? at.left + 12 : event.clientX, keyed ? at.bottom - 4 : event.clientY, document.activeElement as HTMLElement | null)
      setMenu(found)
    }
    const beside = (event: MouseEvent) => {
      if (event.button === 1 ? event.type !== "auxclick" : !hasMod(event)) return
      const target = event.target as Element
      if (target.closest(".tab, .found")) return
      const thing = readThing(target)
      if (!thing) return
      event.preventDefault()
      event.stopPropagation()
      perform(actionOf("thing.beside"), contextOf(factoryOf(target, factory), { thing }))
    }
    document.addEventListener("pointerover", pointer)
    document.addEventListener("pointerdown", drop, true)
    document.addEventListener("focusin", focus)
    document.addEventListener("scroll", drop, true)
    document.addEventListener("keydown", key, true)
    document.addEventListener("contextmenu", context)
    document.addEventListener("click", beside, true)
    document.addEventListener("auxclick", beside, true)
    return () => {
      drop()
      document.removeEventListener("pointerover", pointer)
      document.removeEventListener("pointerdown", drop, true)
      document.removeEventListener("focusin", focus)
      document.removeEventListener("scroll", drop, true)
      document.removeEventListener("keydown", key, true)
      document.removeEventListener("contextmenu", context)
      document.removeEventListener("click", beside, true)
      document.removeEventListener("auxclick", beside, true)
    }
  }, [factory])

  return (
    <>
      <Popover anchor={anchor} open={!!menu} onClose={() => setMenu(null)}>
        {menu ? (
          <MenuList
            label={menu.label}
            items={menu.items}
            onClose={() => {
              setMenu(null)
              anchor.current?.focus()
            }}
            onLeave={() => setMenu(null)}
          />
        ) : null}
      </Popover>
      {card ? (
        <FactoryContext.Provider value={card.factory}>
          {card.thing.kind === "goal" && card.thing.ws ? <GoalCard project={card.thing.ws} goal={card.thing.arg} anchor={over} onGone={() => setCard(null)} /> : <Card thing={card.thing} anchor={over} onGone={() => setCard(null)} />}
        </FactoryContext.Provider>
      ) : null}
    </>
  )
}

const apart = (items: MenuItem[]) => items.map((item, i) => (i ? item : { ...item, divided: true }))

/** A goal in short. It comes from the same answer as the goal itself, so opening it shows at once. */
function GoalCard({ project, goal, anchor, onGone }: { project: string; goal: string; anchor: RefObject<HTMLElement | null>; onGone: () => void }) {
  const factory = useFactory()
  const { data: picture } = useRead("goals.get", { project, goal })
  const { data: agents } = useRead("agents.list", { project, limit: 200 })
  if (!picture) return null
  const work: Work = { factory, project: { id: project, name: "" }, goal: picture.goal, tasks: picture.tasks, agents: agents?.items ?? [], picture }
  const state = markOf(work)
  return (
    <Popover anchor={anchor} open onClose={onGone} className="card-pop" role="tooltip" id="hover-card" quiet>
      <p className="hover-head">
        <StateMark of={state} quiet />
        <span>{STATES[state].word}</span>
      </p>
      <p className="hover-title">{picture.goal.title}</p>
      <p className="hover-text">{saysOfGoal(work)}</p>
      <p className="hover-meta">{sayProven(work)}</p>
    </Popover>
  )
}

/** More about a thing: its state in words, who is at it, and what holds it. */
function Card({ thing, anchor, onGone }: { thing: Thing; anchor: RefObject<HTMLElement | null>; onGone: () => void }) {
  const { ws, arg } = thing
  const workstream = useApp((state) => state.workstreams.find((each) => each.id === (ws ?? arg)) ?? null)
  const task = useApp((state) => (thing.kind === "task" || thing.kind === "change" ? (dataOf(state, ws)?.tasks.find((each) => each.id === arg) ?? null) : null))
  const agents = useApp((state) => dataOf(state, ws)?.agents)
  const tasks = useApp((state) => dataOf(state, ws)?.tasks) ?? []
  const agent = thing.kind === "agent" ? agents?.find((each) => each.id === arg) : null
  if (!task && !agent && !(thing.kind === "workstream" && workstream)) return null
  const names = task?.agents.flatMap((id) => agents?.find((each) => each.id === id)?.name ?? []) ?? []
  const waits = task?.blockedBy.flatMap((id) => tasks.find((each) => each.id === id && each.status !== "done")?.title ?? []) ?? []
  return (
    <Popover anchor={anchor} open onClose={onGone} className="card-pop" role="tooltip" id="hover-card" quiet>
      {task ? (
        <>
          <p className="hover-head">
            <StateMark of={stateOfTask(task)} quiet />
            <span>{STATES[stateOfTask(task)].word}</span>
            <Age at={task.updated} />
          </p>
          <p className="hover-title">{task.title}</p>
          {task.reason ? <p className="hover-text">{task.reason}</p> : null}
          <p className="hover-meta">
            {[names.join(", "), waits.length ? `waits for ${waits.map((title) => `“${title}”`).join(" and ")}` : ""].filter(Boolean).join(" · ")}
          </p>
        </>
      ) : agent ? (
        <>
          <p className="hover-head">
            <AgentFace id={agent.id} name={agent.name} size="s" quiet />
            <span className="hover-title">{agent.name}</span>
            <span>{workOf(agent.role)}</span>
          </p>
          <p className="hover-head">
            <StateMark of={stateOfAgent(agent)} quiet />
            <span>{STATES[stateOfAgent(agent)].word}</span>
            <Age at={agent.since} />
          </p>
          <p className="hover-text">{doing(agent, namesOf({ contract: null, tasks }))}</p>
        </>
      ) : workstream ? (
        <>
          <p className="hover-head">
            <SymbolTile name={workstream.name} />
            <span className="hover-title">{workstream.name}</span>
          </p>
          <p className="hover-head">
            <StateMark of={stateOfWorkstream(workstream)} quiet />
            <span>{STATES[stateOfWorkstream(workstream)].word}</span>
          </p>
          {workstream.reason ? <p className="hover-text">{workstream.reason}</p> : null}
          <p className="hover-meta">
            {[workstream.waiting ? `${workstream.waiting} ${workstream.waiting === 1 ? "waits" : "wait"} for you` : "", plural(workstream.working, "colleague works", "colleagues work"), `${unfinished(workstream)} to do`].filter(Boolean).join(" · ")}
          </p>
        </>
      ) : null}
    </Popover>
  )
}

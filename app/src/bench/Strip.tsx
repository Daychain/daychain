import { IconChevronDown, IconChevronRight, IconPlus, IconX } from "@tabler/icons-react"
import { Fragment, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react"
import { actionOf, contextOf, perform, thingMark, thingOf } from "../actions"
import { useApp, useFactory } from "../here"
import { hidden, isHideable, useHidden } from "../hidden"
import { hint } from "../keys"
import { useStore } from "../store"
import { splitTab, typeOf } from "../tabs"
import { setRenaming, useUi } from "../ui"
import { Icon } from "../ui/Icon"
import { MenuButton } from "../ui/Menu"
import { StateMark } from "../ui/StateMark"
import { dragTab } from "./drag"
import { inRow, type Pane, type Tab as TabModel, type TabGroup } from "./tree"

/** What a tab is called: the person's name for it, or what it shows. */
export function useTitle(tab: TabModel | null): string {
  const given = useApp((state) => {
    if (!tab) return ""
    if (tab.id === "new") return "New tab"
    return typeOf(tab.id)?.title({ workstream: tab.ws ?? "", arg: splitTab(tab.id).arg, state }) ?? tab.id
  })
  return tab?.name ?? tab?.title ?? given
}

const Title = ({ tab }: { tab: TabModel }) => useTitle(tab)

/** The name as a field, while it is changed. Enter keeps it, Escape leaves it, empty gives the first name back. */
export function NameField({ value, label, onDone }: { value: string; label: string; onDone: (name: string | null) => void }) {
  const [text, setText] = useState(value)
  const done = useRef(false)
  const finish = (name: string | null) => {
    if (done.current) return
    done.current = true
    onDone(name)
  }
  return (
    <input
      className="name-field"
      autoFocus
      aria-label={label}
      value={text}
      maxLength={60}
      size={Math.max(6, text.length)}
      onFocus={(event) => event.target.select()}
      onChange={(event) => setText(event.target.value)}
      onBlur={() => finish(text)}
      onKeyDown={(event) => {
        event.stopPropagation()
        if (event.key === "Enter" && !event.nativeEvent.isComposing) finish(text)
        else if (event.key === "Escape") finish(null)
      }}
    />
  )
}

function Tab({ pane, tab, foreign, still }: { pane: Pane; tab: TabModel; foreign: string | null; still: boolean }) {
  const factory = useFactory()
  const { bench } = factory
  const { arg } = splitTab(tab.id)
  const type = typeOf(tab.id)
  const title = useTitle(tab)
  const workstream = tab.ws ?? ""
  const count = useApp((state) => type?.count?.({ workstream, arg, state }) ?? null)
  const state = useApp((all) => type?.state?.({ workstream, arg, state: all }) ?? null)
  const renaming = useUi((all) => all.renaming === tab.uid)
  const active = pane.active === tab.uid
  const element = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (active) element.current?.scrollIntoView?.({ block: "nearest", inline: "nearest" })
  }, [active])

  const full = foreign ? `${title}, ${foreign}` : title
  return (
    <div
      ref={element}
      className="tab"
      role="presentation"
      data-active={active || undefined}
      data-tab={tab.uid}
      data-pinned={tab.pinned || undefined}
      data-grouped={tab.group || undefined}
      onPointerDown={(event) => !renaming && !still && dragTab(event, factory, tab.uid, title)}
      onAuxClick={(event) => {
        if (event.button === 1 && !tab.pinned) bench.close(tab.uid)
      }}
      onDoubleClick={() => setRenaming(tab.uid)}
    >
      {renaming ? (
        <NameField
          value={title}
          label="Name of the tab"
          onDone={(name) => {
            setRenaming(null)
            if (name !== null) bench.rename(tab.uid, name === title && !tab.name ? "" : name)
            requestAnimationFrame(() => document.getElementById(`tab-${tab.uid}`)?.focus())
          }}
        />
      ) : (
        <button
          type="button"
          className="tab-main"
          role="tab"
          id={`tab-${tab.uid}`}
          aria-selected={active}
          aria-controls={`panel-${pane.id}`}
          aria-keyshortcuts="Delete"
          tabIndex={active ? 0 : -1}
          {...(thingOf(tab.ws, tab.id).kind === "page" ? {} : thingMark(tab.ws, tab.id))}
          onClick={() => bench.select(pane.id, tab.uid)}
        >
          {/* A page is known by its name. A sign here is a face or a channel. */}
          {type?.Lead && !type.page ? <type.Lead workstream={workstream} arg={arg} /> : null}
          <span className="tab-title">{title}</span>
          {tab.pinned ? <span className="sr-only">, pinned</span> : null}
          {foreign ? <span className="tab-where">{foreign}</span> : null}
          {count ? <span className="tab-count">{count}</span> : null}
          {state && !active ? <StateMark of={state} /> : null}
        </button>
      )}
      {tab.pinned ? null : (
        // For the pointer only: a list of tabs holds tabs and nothing else. With the keyboard Delete closes one.
        <button type="button" className="tab-action" tabIndex={-1} aria-hidden="true" aria-label={`Close ${full}`} title={["Close", active ? hint("tab.close") : null].filter(Boolean).join("  ")} onPointerDown={(event) => event.stopPropagation()} onClick={() => bench.close(tab.uid)}>
          <Icon of={IconX} size={14} />
        </button>
      )}
    </div>
  )
}

/** The name of a group before its first tab. It folds the group. With the keyboard the actions of the tab do that. */
function GroupHead({ pane, id, group, count }: { pane: string; id: string; group: TabGroup; count: number }) {
  const { bench } = useFactory()
  const renaming = useUi((all) => all.renaming === id)
  if (renaming) {
    return (
      <NameField
        value={group.name}
        label="Name of the group"
        onDone={(name) => {
          setRenaming(null)
          if (name !== null) bench.nameGroup(pane, id, name)
        }}
      />
    )
  }
  return (
    <button type="button" className="tab-group" tabIndex={-1} aria-hidden="true" data-folded={group.folded || undefined} title={group.folded ? `${group.name}: ${count} tabs. Show them` : `${group.name}: fold the group`} onClick={() => bench.fold(pane, id)} onDoubleClick={() => setRenaming(id)}>
      <Icon of={group.folded ? IconChevronRight : IconChevronDown} size={14} />
      <span className="truncate">{group.name}</span>
      {group.folded ? <span className="tab-count">{count}</span> : null}
    </button>
  )
}

/** The tabs of a pane that show: without a folded group, and without the pages that the person hid. The one in front always does. */
export function useShown(pane: Pane): TabModel[] {
  const away = useStore(hidden, (all) => all)
  return inRow(pane).filter((tab) => {
    const page = `page.${tab.id}`
    return tab.uid === pane.active || !tab.pinned || !!tab.name || !isHideable(page) || !away.has(page)
  })
}

function Choice({ tab }: { tab: TabModel }) {
  const title = useTitle(tab)
  const type = typeOf(tab.id)
  return (
    <>
      {type?.Lead ? <type.Lead workstream={tab.ws ?? ""} arg={splitTab(tab.id).arg} /> : null}
      <span className="truncate">{title}</span>
    </>
  )
}

/** On a phone there is room for one name: it says where you are, and holds every tab of every pane. */
export function TabChoice({ pane, all }: { pane: Pane; all: Pane[] }) {
  const { bench } = useFactory()
  const tab = pane.tabs.find((each) => each.uid === pane.active)
  const title = useTitle(tab ?? null) || "Empty"
  return (
    <MenuButton
      label={`${title}. Choose another tab`}
      className="tab-choice"
      placement="bottom-start"
      items={all.flatMap((each, at) =>
        each.tabs.map((one, i) => ({ id: one.uid, label: "", lead: <span className="menu-label tab-choice-line"><Choice tab={one} /></span>, checked: one === tab, divided: at > 0 && i === 0, onSelect: () => bench.select(each.id, one.uid) })),
      )}
    >
      {tab ? <Choice tab={tab} /> : title}
      <Icon of={IconChevronDown} size={14} />
    </MenuButton>
  )
}

/**
 * The tabs of a pane. Left and right arrows move between them, Delete closes one. When they do not all fit, a menu holds
 * every one of them. `still`: they are the parts of a page, which cannot be moved and get no neighbours from here.
 */
export function Strip({ pane, label, ws, still = false }: { pane: Pane; label: string; ws: string | null; still?: boolean }) {
  const factory = useFactory()
  const { bench } = factory
  const names = useApp((state) => state.workstreams)
  const list = useRef<HTMLDivElement | null>(null)
  const [over, setOver] = useState(false)
  const shown = useShown(pane)
  const noNew = useHidden("new-tab")

  useLayoutEffect(() => {
    const element = list.current
    if (!element) return
    // The row fades out only on the side where more tabs are.
    const edges = () => {
      element.toggleAttribute("data-before", element.scrollLeft > 1)
      element.toggleAttribute("data-after", element.scrollLeft + element.clientWidth < element.scrollWidth - 1)
    }
    const read = () => {
      setOver(element.scrollWidth > element.clientWidth + 1)
      // A tab that you are in stays in view when its name comes or the pane gets smaller.
      element.querySelector(".tab[data-active]")?.scrollIntoView?.({ block: "nearest", inline: "nearest" })
      edges()
    }
    read()
    element.addEventListener("scroll", edges, { passive: true })
    const watch = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(read)
    for (const each of [element, ...element.children]) watch?.observe(each)
    return () => {
      element.removeEventListener("scroll", edges)
      watch?.disconnect()
    }
  }, [shown.map((tab) => tab.uid).join()])

  const keys = (event: KeyboardEvent<HTMLDivElement>) => {
    const uid = (event.target as HTMLElement).closest<HTMLElement>('[role="tab"]')?.id.slice(4)
    if (!uid || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return
    const at = shown.findIndex((tab) => tab.uid === uid)
    const goTo = (next: TabModel | undefined) => {
      event.preventDefault()
      if (!next) return
      bench.select(pane.id, next.uid)
      requestAnimationFrame(() => document.getElementById(`tab-${next.uid}`)?.focus())
    }
    const count = shown.length
    if (event.key === "ArrowLeft") goTo(shown[(at - 1 + count) % count])
    else if (event.key === "ArrowRight") goTo(shown[(at + 1) % count])
    else if (event.key === "Home") goTo(shown[0])
    else if (event.key === "End") goTo(shown[count - 1])
    else if ((event.key === "Delete" || event.key === "Backspace") && !shown[at]?.pinned) {
      event.preventDefault()
      const next = shown[at + 1] ?? shown[at - 1]
      bench.close(uid)
      requestAnimationFrame(() => (document.getElementById(`tab-${next?.uid}`) ?? document.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]'))?.focus())
    }
  }

  const foreignOf = (tab: TabModel) => (tab.ws && tab.ws !== ws ? (names.find((each) => each.id === tab.ws)?.name ?? tab.ws) : null)
  return (
    <>
      <div ref={list} className="tabs" role="tablist" aria-label={label} onKeyDown={keys}>
        {pane.tabs.map((tab, i) => {
          const group = tab.group ? pane.groups?.[tab.group] : undefined
          return (
            <Fragment key={tab.uid}>
              {group && pane.tabs[i - 1]?.group !== tab.group ? <GroupHead pane={pane.id} id={tab.group!} group={group} count={pane.tabs.filter((each) => each.group === tab.group).length} /> : null}
              {shown.includes(tab) ? <Tab pane={pane} tab={tab} foreign={foreignOf(tab)} still={still} /> : null}
            </Fragment>
          )
        })}
      </div>
      {over ? (
        <MenuButton
          label={`All ${pane.tabs.length} tabs of this pane`}
          placement="bottom-end"
          items={pane.tabs.map((tab) => ({ id: tab.uid, label: "", lead: <span className="menu-label"><Title tab={tab} /></span>, checked: tab.uid === pane.active, onSelect: () => bench.select(pane.id, tab.uid) }))}
        >
          <Icon of={IconChevronDown} />
        </MenuButton>
      ) : null}
      {noNew || still ? null : <button type="button" className="icon-button tab-new" aria-label="New tab" title={["Open something here", hint("tab.new")].filter(Boolean).join("  ")} onClick={() => perform(actionOf("tab.new"), contextOf(factory, { pane }))}>
        <Icon of={IconPlus} />
      </button>}
    </>
  )
}

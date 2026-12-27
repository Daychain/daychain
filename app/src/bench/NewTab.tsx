import { useMemo } from "react"
import { Finder } from "../find/box"
import { openFound } from "../find/open"
import { useApp, useFactory } from "../here"
import { age, useNow } from "../format"
import { useStore } from "../store"
import { allTypes, splitTab, typeOf } from "../tabs"
import { useViewport } from "../ui"
import { Icon } from "../ui/Icon"
import { IconMessagePlus } from "@tabler/icons-react"
import { READY } from "./layouts"

/** The page of a new tab: the box for everything, the pages of the project, what was closed, and the ready arrangements. */
export function NewTab({ pane, note }: { pane: string; note?: string }) {
  const factory = useFactory()
  const { bench } = factory
  const closed = useStore(bench.store, (state) => state.closed)
  const state = useApp((all) => all)
  const now = useNow()
  const phone = useViewport() === "phone"
  const pages = useMemo(() => allTypes().filter((type) => type.project || type.addLabel || (type.whole && !type.page?.phone)), [])
  const nameOf = (ws: string | null, id: string) => typeOf(id)?.title({ workstream: ws ?? "", arg: splitTab(id).arg, state }) ?? id
  return (
    <div className="new-tab">
      <Finder inTab onDone={() => {}} onOpen={(open, beside) => (open.factory === factory && open.id && !beside ? bench.open(open.id, { ws: open.ws, from: pane }) : openFound(open, beside))}>
        {note ? <p className="new-note">{note}</p> : null}
        <p className="finder-group">Open here</p>
        <div className="new-pages">
          <button type="button" className="new-page" onClick={() => bench.open("foreman:new", { from: pane })}>
            <Icon of={IconMessagePlus} />
            New talk with Quin
          </button>
          {pages.map((type) => (
            <button key={type.kind} type="button" className="new-page" onClick={() => bench.open(type.kind, { from: pane })}>
              {type.Lead ? <type.Lead workstream="" arg="" /> : null}
              {type.addLabel ?? type.title({ workstream: "", arg: "", state })}
            </button>
          ))}
        </div>
        {phone ? null : (
          <>
            <p className="finder-group">Arrange</p>
            <div className="new-pages">
              {READY.map((layout) => (
                <button key={layout.id} type="button" className="new-page" title={layout.does} onClick={() => bench.apply(layout)}>
                  {layout.name}
                </button>
              ))}
            </div>
          </>
        )}
        {closed.length ? <p className="finder-group">Closed tabs</p> : null}
        <ul>
          {closed.slice(0, 12).map((each, i) => (
            <li key={`${each.at}/${each.id}`}>
              <button type="button" className="row" data-row onClick={() => bench.reopen(i)}>
                <span className="truncate">{each.name ?? nameOf(each.ws, each.id)}</span>
                <span className="row-end">
                  <span className="age">{age(each.at, now)}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </Finder>
    </div>
  )
}

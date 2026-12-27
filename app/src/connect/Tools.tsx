// What a service offers, thing by thing: whether agents may use it, whether you are asked, and which colleagues.

import { IconChevronDown, IconSearch } from "@tabler/icons-react"
import { useState } from "react"
import { Button } from "../ui/Button"
import { Segments } from "../ui/Choices"
import { Field } from "../ui/Field"
import { Icon } from "../ui/Icon"
import { MenuButton, type MenuItem } from "../ui/Menu"
import { Row, RowList } from "../ui/Row"
import { RULES, ruleOf, sayWho, toolTitle, type Rule, type Tool } from "./say"
import { Who } from "./Who"

/** From here on something is looked for, and no longer seen at once. */
const MANY = 8
/** So many stand there at first. A service can offer hundreds. */
const FEW = 12

type Props = {
  tools: readonly Tool[]
  /** Null: this person can only read it. */
  onRule: ((tool: Tool, rule: Rule) => void) | null
  onWho?: (tool: Tool, roles: string[]) => void
  /** Why nothing can be changed right now. */
  off?: string
  busy?: boolean
  /** Said while it has not told what it can do. */
  none?: string
}

/** The colleagues who may use most of it. They are said once, and a line only says it when it is about others. */
function usualOf(tools: readonly Tool[]): string {
  const count = new Map<string, number>()
  for (const { roles } of tools) count.set(sayWho(roles), (count.get(sayWho(roles)) ?? 0) + 1)
  return [...count].sort((a, b) => b[1] - a[1])[0]?.[0] ?? ""
}

type Which = "all" | "on" | "off"

export function Tools({ tools, onRule, onWho, off, busy = false, none = "It has not said yet what it can do." }: Props) {
  const [find, setFind] = useState("")
  const [which, setWhich] = useState<Which>("all")
  const [whole, setWhole] = useState(false)
  const [who, setWho] = useState<string | null>(null)
  const many = tools.length > MANY
  const usual = usualOf(tools.filter(({ rule }) => rule !== "off"))
  const words = find.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const on = tools.filter(({ rule }) => rule !== "off")
  const from = which === "on" ? on : which === "off" ? tools.filter(({ rule }) => rule === "off") : [...on, ...tools.filter(({ rule }) => rule === "off")]
  const all = from.filter((tool) => words.every((word) => `${tool.name} ${toolTitle(tool)}`.toLowerCase().includes(word)))
  const shown = whole || words.length ? all : all.slice(0, FEW)
  const chosen = tools.find(({ name }) => name === who) ?? null
  if (!tools.length) return <p className="connect-says">{none}</p>
  return (
    <div className="connect-listing">
      {usual ? <p className="connect-says">For {usual.charAt(0).toLowerCase() + usual.slice(1)}{tools.some(({ rule, roles }) => rule !== "off" && sayWho(roles) !== usual) ? ", where nothing else stands" : ""}.</p> : null}
      {many ? (
        <div className="connect-field">
          <Field label="Find something it can do" bare icon={IconSearch} type="search" value={find} onChange={setFind} example="Find something it can do" />
          <Segments label="Which to show" of={[{ id: "all", name: "All", count: tools.length }, { id: "on", name: "Allowed", count: on.length }, { id: "off", name: "Off", count: tools.length - on.length }]} value={which} onChoose={setWhich} />
        </div>
      ) : null}
      {shown.length ? (
        <RowList label="What it can do">
          {shown.map((tool) => (
            <One key={tool.name} tool={tool} usual={usual} onRule={onRule} onWho={onWho ? () => setWho(tool.name) : undefined} off={off} busy={busy} />
          ))}
        </RowList>
      ) : (
        <p className="connect-says">{words.length ? `Nothing it can do fits “${find.trim()}”.` : which === "on" ? "Nothing is allowed yet." : "Everything is allowed in some way."}</p>
      )}
      {shown.length < all.length ? (
        <div className="connect-more">
          <Button onPress={() => setWhole(true)}>{`Show all ${all.length}`}</Button>
        </div>
      ) : null}
      {chosen && onWho ? <Who title={toolTitle(chosen)} roles={chosen.roles} busy={busy} onClose={() => setWho(null)} onKeep={(roles) => (setWho(null), onWho(chosen, roles))} /> : null}
    </div>
  )
}

function One({ tool, usual, onRule, onWho, off, busy }: { tool: Tool; usual: string; onRule: Props["onRule"]; onWho?: () => void; off?: string; busy: boolean }) {
  const title = toolTitle(tool)
  const rule = ruleOf(tool.rule)
  const who = sayWho(tool.roles)
  const items: MenuItem[] = RULES.map(({ id, name, says }) => ({ id, label: name, says, checked: id === tool.rule, disabled: busy, onSelect: () => id !== tool.rule && onRule?.(tool, id) }))
  if (onWho && tool.rule !== "off") items.push({ id: "who", label: "Who may use it…", says: who, divided: true, disabled: busy, onSelect: onWho })
  return (
    <Row
      title={title}
      says={tool.rule !== "off" && who !== usual ? `Only ${who.charAt(0).toLowerCase() + who.slice(1)}` : undefined}
      end={onRule && off === undefined ? undefined : <span title={off}>{rule.name}</span>}
      act={
        onRule && off === undefined ? (
          <MenuButton label={`${title}: ${rule.name}`} title={rule.says} className="button connect-rule" items={items}>
            <span>{rule.name}</span>
            <Icon of={IconChevronDown} size={12} />
          </MenuButton>
        ) : undefined
      }
    />
  )
}

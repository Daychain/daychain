// What a change did to the kept data, worked out by code from two looks at it. The
// question is only this: can the version before still work with it, so that going
// back keeps everything? What cannot be compared counts as "no".

import type { DataChange, DataForm, DataLook, Moved } from "../../../contract"
import { count, named } from "../../words"

const by = <T>(items: T[], key: (item: T) => string) => new Map(items.map(item => [key(item), item]))
const WORDS = 12

export function compareForms(before: DataForm[], after: DataForm[]): DataChange {
  const adds: string[] = [], breaks: string[] = []
  const stores = by(after, form => form.store)
  for (const old of before) {
    const now = stores.get(old.store)
    if (!now) { breaks.push(`The store ${named(old.store)} goes away.`); continue }
    const columns = by(now.columns, item => `${item.table}\n${item.column}`), had = by(old.columns, item => `${item.table}\n${item.column}`)
    const tables = new Set(now.columns.map(item => item.table)), tablesBefore = new Set(old.columns.map(item => item.table))
    for (const table of tablesBefore) if (!tables.has(table)) breaks.push(`The table ${named(table)} goes away.`)
    for (const table of tables) if (!tablesBefore.has(table)) adds.push(`A new table ${named(table)}.`)
    for (const [key, column] of had) {
      if (!tables.has(column.table)) continue
      const next = columns.get(key), where = `${named(column.column)} in ${named(column.table)}`
      if (!next) breaks.push(`The field ${where} goes away.`)
      else if (next.type !== column.type) breaks.push(`The field ${where} becomes another kind.`)
      else if (next.required && !column.required) breaks.push(`The field ${where} may no longer be empty.`)
      else if (column.hasDefault && !next.hasDefault && next.required) breaks.push(`The field ${where} has to be filled in from now on.`)
    }
    for (const [key, column] of columns) {
      if (had.has(key) || !tablesBefore.has(column.table)) continue
      const where = `${named(column.column)} in ${named(column.table)}`
      if (column.required && !column.hasDefault) breaks.push(`The new field ${where} has to be filled in, and the version before does not know it.`)
      else adds.push(`A new field ${where}.`)
    }
    const rules = by(now.rules, rule => `${rule.table}\n${rule.name}`), hadRules = by(old.rules, rule => `${rule.table}\n${rule.name}`)
    for (const [key, rule] of rules) {
      if (hadRules.get(key)?.text === rule.text || !tablesBefore.has(rule.table)) continue
      if (rule.plain) adds.push(`A new or changed index on ${named(rule.table)}.`)
      else breaks.push(`A stricter or changed rule on ${named(rule.table)}.`)
    }
    for (const [key, rule] of hadRules) if (!rules.has(key) && !rule.plain && tables.has(rule.table)) breaks.push(`A rule on ${named(rule.table)} goes away, so the version before could meet data that it does not expect.`)
  }
  for (const form of after) if (!before.some(old => old.store === form.store)) adds.push(`A new store ${named(form.store)}.`)
  const lines = [...new Set([...breaks, ...adds])]
  return { kind: breaks.length ? "breaks" : adds.length ? "adds" : "none", says: lines.length > WORDS ? [...lines.slice(0, WORDS), `And ${lines.length - WORDS} more.`] : lines, loses: [] }
}

/**
 * The form alone does not show that the values changed, for example from euros to cents. The sums do. And what customers entered and is
 * gone afterwards is said by itself, with numbers: that is the one thing that no copy on a card may hide.
 */
export function compareLooks(before: DataLook, after: DataLook): DataChange {
  const change = compareForms(before.form, after.form), breaks: string[] = [], loses: string[] = [], renamed: Moved[] = []
  const rows = by(after.rows, row => `${row.store}\n${row.table}`), sums = by(after.sums, sum => `${sum.store}\n${sum.table}\n${sum.column}`), stores = new Set(after.form.map(form => form.store))
  const sumsOf = (look: DataLook, store: string, table: string) => look.sums.filter(sum => sum.store === store && sum.table === table), entries = (n: number) => count(n, "entry", "entries"), keeps = (n: number) => `unless the new version keeps ${n === 1 ? "it" : "them"} somewhere else`
  const hadTables = new Set(before.rows.map(row => `${row.store}\n${row.table}`))
  for (const row of before.rows) {
    const now = rows.get(`${row.store}\n${row.table}`), plain = !before.form.find(form => form.store === row.store)?.columns.length
    if (!row.count) continue
    if (plain) {
      if (!now) loses.push(`All ${count(row.count, "file")} in ${named(row.store)} are gone after this, ${keeps(row.count)}.`)
      else if (now.count < row.count) loses.push(`${named(row.store)} has ${count(row.count, "file")} now and ${now.count.toLocaleString("en")} after this.`)
    } else if (!now) {
      // The same number of entries with the same values, under another name.
      const mine = sumsOf(before, row.store, row.table).map(sum => sum.sum).sort().join(), moved = after.rows.find(other => other.count === row.count && !hadTables.has(`${other.store}\n${other.table}`) && sumsOf(after, other.store, other.table).map(sum => sum.sum).sort().join() === mine)
      if (moved) {
        breaks.push(`Everything in ${named(row.table)} is in ${named(moved.table)} from then on.`)
        renamed.push({ store: row.store, table: row.table, column: null, to: moved.table })
        const then = sumsOf(before, row.store, row.table), next = sumsOf(after, moved.store, moved.table)
        for (const one of then) { const other = next.some(sum => sum.column === one.column) ? undefined : next.find(sum => sum.sum === one.sum && !then.some(sum2 => sum2.column === sum.column)); if (one.filled && other) renamed.push({ store: row.store, table: moved.table, column: one.column, to: other.column }) }
      }
      else loses.push(stores.has(row.store) ? `All ${entries(row.count)} of ${named(row.table)} are gone after this, ${keeps(row.count)}.` : `All ${entries(row.count)} of ${named(row.table)} are gone after this, because ${named(row.store)} goes away.`)
    } else if (now.count < row.count) loses.push(`${named(row.table)} has ${entries(row.count)} now and ${now.count.toLocaleString("en")} after this. ${(row.count - now.count).toLocaleString("en")} ${row.count - now.count === 1 ? "is" : "are"} gone.`)
    if (now && now.count !== row.count) breaks.push(plain ? `${named(row.store)} had ${count(row.count, "file")} and then ${now.count.toLocaleString("en")}.` : `${named(row.table)} had ${entries(row.count)} and then ${now.count.toLocaleString("en")}.`)
  }
  for (const sum of before.sums) {
    const now = sums.get(`${sum.store}\n${sum.table}\n${sum.column}`), table = rows.get(`${sum.store}\n${sum.table}`), same = table?.count === before.rows.find(row => row.store === sum.store && row.table === sum.table)?.count, where = `the field ${named(sum.column)} of ${named(sum.table)}`
    if (!table || !before.form.find(form => form.store === sum.store)?.columns.length) { if (table && now && now.sum !== sum.sum && same) breaks.push(`Files that are already in ${named(sum.store)} change.`); continue }
    if (!now) {
      const moved = same ? sumsOf(after, sum.store, sum.table).find(other => other.sum === sum.sum && !before.sums.some(old => old.store === other.store && old.table === other.table && old.column === other.column)) : undefined
      if (sum.filled && moved) { breaks.push(`Everything in ${where} is in the field ${named(moved.column)} from then on.`); renamed.push({ store: sum.store, table: sum.table, column: sum.column, to: moved.column }) }
      else if (sum.filled) loses.push(`What ${entries(sum.filled)} ${sum.filled === 1 ? "has" : "have"} in ${where} is gone after this, unless the new version keeps it somewhere else.`)
    } else if (now.sum !== sum.sum && same) {
      breaks.push(`Values that are already in ${named(sum.column)} of ${named(sum.table)} change.`)
      if (now.filled < sum.filled) loses.push(`In ${where}, ${entries(sum.filled - now.filled)} ${sum.filled - now.filled === 1 ? "has" : "have"} something now and nothing after this.`)
    }
  }
  const short = (lines: string[]) => (lines.length > WORDS ? [...lines.slice(0, WORDS), `And ${lines.length - WORDS} more like this.`] : lines)
  return breaks.length || loses.length ? { kind: "breaks", says: [...short(breaks), ...change.says], loses: short(loses), ...(renamed.length ? { moved: renamed } : {}) } : change
}

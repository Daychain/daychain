// The command without the terminal: words in, an exit code and a text out.

import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs"

const HELP = `Usage:
  todo                 shows the list
  todo add <text>      adds something
  todo done <number>   ticks it off
  todo clear           removes what is done`

const good = text => ({ code: 0, text }), bad = text => ({ code: 1, text })

export function run([command = "list", ...words], file) {
  let items
  try { items = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : [] } catch { return bad(`${file} cannot be read. Correct it or move it away.`) }
  const save = next => { writeFileSync(`${file}.new`, `${JSON.stringify(next, null, 2)}\n`); renameSync(`${file}.new`, file) }

  switch (command) {
    case "list":
      return good(items.length ? items.map((item, index) => `${String(index + 1).padStart(3)} ${item.done ? "[x]" : "[ ]"} ${item.text}`).join("\n") : 'Nothing to do. Add something with: todo add "Water the plants"')
    case "add": {
      const text = words.join(" ").trim()
      if (!text) return bad('Say what, for example: todo add "Water the plants"')
      save([...items, { text, done: false }])
      return good(`Added: ${text}`)
    }
    case "done": {
      const item = items[Number(words[0]) - 1]
      if (!item) return bad(items.length ? `Give a number from 1 to ${items.length}.` : "The list is empty.")
      save(items.map(other => (other === item ? { ...item, done: true } : other)))
      return good(`Done: ${item.text}`)
    }
    case "clear": {
      const left = items.filter(item => !item.done)
      save(left)
      return good(`Removed ${items.length - left.length}, ${left.length} left.`)
    }
    case "help": case "--help": case "-h":
      return good(HELP)
    default:
      return bad(`There is no "${command}".\n${HELP}`)
  }
}

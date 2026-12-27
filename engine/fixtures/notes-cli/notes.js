// Notes on the command line: notes add <text>, notes list, notes remove <number>.
const fs = require("node:fs")

const file = "notes.json"
const notes = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : []
const save = () => fs.writeFileSync(file, JSON.stringify(notes))
const refuse = (text) => {
  console.error(text)
  process.exit(1)
}

const [action, ...words] = process.argv.slice(2)
if (action === "add" && words.length > 0) {
  notes.push(words.join(" "))
  save()
  console.log(`Added note ${notes.length}.`)
} else if (action === "list") {
  console.log(notes.length > 0 ? notes.map((note, index) => `${index + 1}. ${note}`).join("\n") : "There are no notes.")
} else if (action === "remove") {
  const index = Number(words[0]) - 1
  if (notes[index] === undefined) refuse(`There is no note ${words[0]}.`)
  notes.splice(index, 1)
  save()
  console.log(`Removed note ${words[0]}.`)
} else {
  refuse("Usage: notes add <text> | notes list | notes remove <number>")
}

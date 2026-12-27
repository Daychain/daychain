// The shell passes its words in the address fragment (src-tauri/src/trouble.rs). They are shown as plain text, never as markup.
const at = (id) => document.getElementById(id)

const PRESSES = {
  again: "Try again",
  privacy: "Open the privacy settings",
  storage: "Show what fills the disk",
  "other-port": "Take another port",
  log: "Show the log",
  "go-on": "Go on",
  quit: "Quit",
}

function button(press, main, waits) {
  const made = document.createElement("button")
  made.type = "button"
  made.textContent = press === "again" && waits ? "Start it again" : PRESSES[press]
  if (main) made.className = "main"
  made.addEventListener("click", () => {
    if (press === "again" || press === "other-port") {
      for (const other of at("presses").children) other.disabled = other !== at("presses").lastChild
      made.textContent = "Trying…"
    }
    // The shell watches for this address, does what it says, and keeps this page in place.
    location.href = `/do/${press}`
  })
  return made
}

function show() {
  const given = new URLSearchParams(location.hash.slice(1))
  let word = {}
  try {
    word = JSON.parse(given.get("word") || "{}")
  } catch {
    // Then the words below stand for it.
  }
  const { waits = false, title = "Daychain could not start", what = "The reason is not known.", todo = [], presses = ["again", "quit"], said = "" } = word
  document.body.classList.toggle("waits", waits)
  at("title").textContent = title
  at("what").textContent = what
  at("todo").hidden = !todo.length
  at("todo").classList.toggle("one", todo.length === 1)
  at("todo").replaceChildren(...todo.map((step) => Object.assign(document.createElement("li"), { textContent: step })))
  const known = presses.filter((press) => press in PRESSES)
  // While it goes on by itself, nothing has to be pressed, so nothing asks for it.
  at("presses").replaceChildren(...known.map((press, i) => button(press, i === 0 && !waits, waits)))
  if (!waits) at("presses").firstChild?.focus()
  at("more").hidden = waits && !said
  at("said").textContent = said
  at("said").hidden = !said
  at("log").textContent = given.get("log") ? `The log is at ${given.get("log")}` : ""
}

// The next words come in the same page: the shell changes only the fragment.
addEventListener("hashchange", show)
show()

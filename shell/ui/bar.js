// The bar at the top of a window is a part of the page. Tauri moves the window by it, and makes the window large after a double click,
// always in the same way. Every other window on a Mac does what the person chose in the system settings, so the double click goes to the
// app instead (src-tauri/src/mac/title_bar.rs). It is caught before Tauri's own script hears of it.
//
// What belongs to the bar is said by the page, in Tauri's words: data-tauri-drag-region, "deep" for everything inside. A thing that can
// be pressed is never a part of it.
;(() => {
  const PRESSED = "a, button, input, select, textarea, label, summary, [tabindex]:not([tabindex='-1']), [contenteditable]:not([contenteditable='false'])"
  const ROLES = new Set(["button", "link", "menuitem", "tab", "checkbox", "radio", "switch", "option"])

  function isBar(path) {
    for (const el of path) {
      if (!(el instanceof HTMLElement)) continue
      const mark = el.getAttribute("data-tauri-drag-region")
      if (mark === null && (el.matches(PRESSED) || ROLES.has(el.getAttribute("role")))) return false
      if (mark === null) continue
      return mark === "deep" || (mark !== "false" && el === path[0])
    }
    return false
  }

  let at = null
  const second = (event) => event.button === 0 && event.detail === 2 && isBar(event.composedPath())

  addEventListener(
    "mousedown",
    (event) => {
      at = second(event) ? [event.clientX, event.clientY] : null
      // Without this the word under the pointer would be marked.
      if (at) event.preventDefault()
    },
    true,
  )
  addEventListener(
    "mouseup",
    (event) => {
      if (!at || !second(event)) return
      event.stopImmediatePropagation()
      // Whoever moved in between took the window with them.
      if (at[0] === event.clientX && at[1] === event.clientY) void window.__TAURI_INTERNALS__.invoke("bar_twice", {}).catch(() => {})
      at = null
    },
    true,
  )
})()

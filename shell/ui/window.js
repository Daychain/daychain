// Which window this is. Each one has its own arrangement, and it has to find it again after the app was quit: what a page keeps for
// one window ends with the window. So the app gives each window a name, and the page keeps a copy under it (app/src/prefs.ts).
//
// The app puts the two values in: the name, and whether this window was open the last time. A new window that gets the name of an old
// one begins like any new one, and does not find what the other left there.
;((name, back) => {
  if (window !== top) return
  window.__DAYCHAIN_WINDOW__ = name
  try {
    const old = sessionStorage.getItem("daychain.window") === name
    sessionStorage.setItem("daychain.window", name)
    if (back || old) return
    for (const key of Object.keys(localStorage)) if (/^daychain\.f\/[^/]*\/w\/([^/]*)\//.exec(key)?.[1] === name) localStorage.removeItem(key)
  } catch {
    // Without a store there is nothing to find again.
  }
})

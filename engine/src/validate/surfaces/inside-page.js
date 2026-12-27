// Runs in the page. Compares what a screen reader is told, which is the text the
// tester reads, with what is drawn. It finds common differences, not all: a page
// can also draw words as pictures. So the picture has the last word.
(() => {
  const mostTexts = 5000
  const mostFound = 12
  const tidy = (text) => text.replace(/\s+/g, " ").trim()
  const hasWords = (text) => /[\p{L}\p{N}]/u.test(text)
  const quoted = (text) => JSON.stringify(text.length > 80 ? text.slice(0, 80) + "…" : text)
  const rgba = (color) => {
    const [red = 0, green = 0, blue = 0, alpha = 1] = (color.match(/[\d.]+/g) ?? []).map(Number)
    return { red, green, blue, alpha }
  }

  /** Null when it cannot be told, for example over a picture. */
  function background(element) {
    for (let at = element; at !== null; at = at.parentElement) {
      const style = getComputedStyle(at)
      if (style.backgroundImage !== "none") return null
      const color = rgba(style.backgroundColor)
      if (color.alpha === 1) return color
      if (color.alpha > 0) return null
    }
    return { red: 255, green: 255, blue: 255, alpha: 1 }
  }

  /** Why a person cannot see the text of an element, or null. */
  function whyUnseen(element, box) {
    if (!element.checkVisibility({ visibilityProperty: true })) return "hidden"
    let opacity = 1
    for (let at = element; at !== null; at = at.parentElement) {
      const style = getComputedStyle(at)
      opacity *= Number(style.opacity)
      if (opacity < 0.1) return "transparent"
      if (/^inset\((50|100)%/.test(style.clipPath) || /^rect\((0|1)px, (0|1)px, (0|1)px, (0|1)px\)$/.test(style.clip)) return "cut off"
      const outer = at.getBoundingClientRect()
      if (style.overflow !== "visible" && (outer.width <= 1 || outer.height <= 1)) return "cut off"
    }
    if (box.width < 2 || box.height < 2) return "too small"
    if (box.right + scrollX <= 0 || box.bottom + scrollY <= 0) return "outside the page"
    const color = rgba(getComputedStyle(element).color)
    if (color.alpha < 0.1) return "transparent"
    const behind = background(element)
    if (behind !== null && ["red", "green", "blue"].every((part) => Math.abs(color[part] - behind[part]) < 8)) return "in the colour of its background"
    const top = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)
    if (top !== null && !top.contains(element) && !element.contains(top)) {
      const style = getComputedStyle(top)
      if (rgba(style.backgroundColor).alpha === 1 && Number(style.opacity) === 1) return "covered"
    }
    return null
  }

  const isDrawn = (element) => {
    const range = document.createRange()
    range.selectNodeContents(element)
    return whyUnseen(element, range.getBoundingClientRect()) === null
  }

  function differences() {
    const found = new Set()
    const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    for (let count = 0; count < mostTexts && found.size < mostFound && texts.nextNode(); count++) {
      const text = tidy(texts.currentNode.data)
      const element = texts.currentNode.parentElement
      if (!hasWords(text) || element === null || element.closest("script, style, noscript, template, select, title") || !element.checkVisibility({ visibilityProperty: true })) continue
      const range = document.createRange()
      range.selectNodeContents(texts.currentNode)
      const why = whyUnseen(element, range.getBoundingClientRect())
      const unread = element.closest("[aria-hidden=true]") !== null
      // The usual way to name a button that only has a picture on it.
      const names = element.closest("button, a, [role=button], [role=link]") !== null ? ", and names a button or link" : ""
      if (why !== null && !unread) found.add(`${quoted(text)} is not visible to a person (${why})${names}.`)
      // Icon fonts draw one word as a small picture.
      if (why === null && unread && !/icon|symbol/i.test(getComputedStyle(element).fontFamily)) found.add(`A person also sees ${quoted(text)}.`)
    }
    for (const element of document.querySelectorAll("[aria-label]")) {
      if (found.size >= mostFound) break
      const name = tidy(element.getAttribute("aria-label"))
      const drawn = tidy(element.innerText ?? "")
      if (name === "" || !hasWords(drawn) || drawn.length > 200 || element.querySelector("a, button, input, select, textarea, [aria-label]")) continue
      const words = name.toLowerCase()
      if (!drawn.toLowerCase().split(" ").every((word) => words.includes(word))) found.add(`${quoted(name)} is drawn as ${quoted(drawn)}.`)
    }
    return [...found]
  }

  return { isDrawn, differences }
})()

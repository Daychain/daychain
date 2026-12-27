// What somebody pasted: a code, a token, a link to this factory, or a link to another one. Nothing else is taken, and the
// parts of a link are never shown, because one of them lets people in.

export type Typed =
  /** Goes to this factory, as it was typed. `old`: a code of an older app, which is only known when it is used. */
  | { is: "code"; code: string; old: boolean }
  /** What `daychaind token new` prints: 32 bytes as letters and digits. */
  | { is: "token"; token: string }
  /** The link that this factory showed when it started. Opening it is all that has to happen. */
  | { is: "own"; url: string }
  | { is: "elsewhere"; host: string; url: string }

const NEAR = /^(?:localhost|127\.0\.0\.1|\[::1\])$/

export function readTyped(typed: string, origin: string): Typed | null {
  const words = typed.trim()
  if (/^https?:\/\//i.test(words)) {
    if (words.length > 2_000 || !URL.canParse(words)) return null
    const url = new URL(words)
    // A name in front of the address is there to look like another one.
    if (url.username || url.password) return null
    if (url.origin === origin) return url.pathname === "/join" && url.hash.length > 1 ? { is: "code", code: words, old: false } : /[#&]token=/.test(url.hash) ? { is: "own", url: url.href } : null
    // Without a certificate anybody in between could read what stands in it.
    return url.protocol === "https:" || NEAR.test(url.hostname) ? { is: "elsewhere", host: url.host, url: url.href } : null
  }
  if (/^[A-Za-z0-9_-]{43}$/.test(words)) return { is: "token", token: words }
  const letters = words.replace(/[\s-]/g, "")
  return /^[A-Za-z0-9]{8}$|^[A-Za-z0-9]{12}$/.test(letters) ? { is: "code", code: letters.toUpperCase(), old: letters.length === 8 } : null
}

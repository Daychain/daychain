// The product of a goal is a stranger to these pages, whoever wrote it. It is only shown at an address of its own: a page at
// the address of the app could read the sign-in, and one at the address of a factory could ask it for things.

const LOCAL = /^(localhost|127(\.\d{1,3}){3}|\[::1\])$/
/** "127.0.0.1" and "localhost" are one computer, so the same port is the same service. */
const doorOf = (url: URL): string => `${LOCAL.test(url.hostname) ? "here" : url.hostname}:${url.port || (url.protocol === "https:" ? 443 : 80)}`

export type Address = { url: string } | { no: "bad" | "ours" | "far" }

/** `app` is where these pages are, `factories` where the factories answer: "127.0.0.1:4180", "example.com/studio". */
export function addressOf(value: unknown, app: string, factories: readonly string[]): Address {
  if (typeof value !== "string" || !URL.canParse(value)) return { no: "bad" }
  const url = new URL(value)
  if (!/^https?:$/.test(url.protocol) || url.username || url.password) return { no: "bad" }
  const page = new URL(app)
  const ours = [page, ...factories.flatMap((where) => (URL.canParse(`${page.protocol}//${where}`) ? [new URL(`${page.protocol}//${where}`)] : []))]
  if (ours.some((each) => doorOf(each) === doorOf(url))) return { no: "ours" }
  // An address of the computer itself leads nowhere from another one.
  if (LOCAL.test(url.hostname) && /^https?:$/.test(page.protocol) && !LOCAL.test(page.hostname)) return { no: "far" }
  return { url: url.href }
}

/** What the page in the frame may do. No windows, no questions of the browser, no leaving the frame, no downloads. */
export const RIGHTS = "allow-scripts allow-forms allow-same-origin"

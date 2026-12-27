// The lists in which connections, skills and plugins are looked for. The factory knows them by an id and says which are on. What
// each of them is stands here, because a person should read it before switching one on.

export type PublicList = {
  id: string
  title: string
  /** Who fills it, and what nobody checks. */
  says: string
  /** Whether the words that somebody looks for leave the factory's computer. */
  leaves: boolean
}

/** Daychain's own. It is always on. */
export const OWN: PublicList = { id: "daychain", title: "Daychain's own list", says: "The people who make Daychain tried each service in it, or described it from its own pages.", leaves: false }

/** The others, each off until somebody switches it on. The last one goes last: the least of it can be used. */
export const LISTS: readonly PublicList[] = [
  { id: "collections", title: "Collections of skills", says: "Skills that other people publish. Daychain looked at the form and the licence of each, and not at whether it helps.", leaves: false },
  { id: "mcp-registry", title: "The public list of services", says: "Anybody can publish in it. It checks who a name belongs to, and not what the service does.", leaves: true },
  { id: "deepseek-harness", title: "Plugins for DeepSeek Harness", says: "The list of dsh-plugin.org. Anybody can be in it, and it calls every entry verified. Skills and services out of it can be used, the programs in it never.", leaves: false },
]
export const keyOf = (id: string): string => `lists.${id}`

/** Where something was found, for the line under it. */
export const sayList = (id: string): string => [OWN, ...LISTS].find((list) => list.id === id)?.title ?? "Another list"

/** Whether what stands in the field is an address and no words to look for. */
export function addressIn(words: string): string | null {
  const text = words.trim()
  if (!text || /\s/.test(text)) return null
  if (/^https?:\/\/[^/]+\.[^/]+/i.test(text)) return text
  // "github.com/owner/plugin", "github.com:owner/plugin", "mcp.example.com".
  return /^[\w-]+(\.[\w-]+)+([:/].*)?$/.test(text) ? (/^(github|gitlab)\.com[:/]/i.test(text) ? text : `https://${text}`) : null
}
/** Places that hold files. There a plugin is looked for first, and a service anywhere else. */
export const holdsFiles = (address: string): boolean => /^(https?:\/\/)?(www\.)?(github\.com|gitlab\.com|codeberg\.org|npmjs\.com)(?=[:/]|$)/i.test(address)

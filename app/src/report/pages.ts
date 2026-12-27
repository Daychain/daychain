// The pages of docs/ that help somebody who uses Daychain. The others are for whoever builds it. Each is a file beside the
// app, and is fetched when the help is opened, from where the app itself came from.

const FILES = import.meta.glob<string>("../../../docs/{the-daychain-way,product,messages,live,extend,github,desktop-client,control-plane,api,framework}.md", { query: "?url", import: "default", eager: true })

export type PageId = keyof typeof PAGES
export const PAGES = {
  "the-daychain-way": { title: "The Daychain way", says: "Sixteen rules: when something is done, who judges it, and what stays yours to decide." },
  product: { title: "Every screen of the app", says: "What stands where, what it means, and why." },
  messages: { title: "Talking with the team", says: "Channels, colleagues, what your words can do and what they never do." },
  live: { title: "Going live", says: "What you see before you say yes, how it is watched, and the way back." },
  extend: { title: "Keys, connections and plugins", says: "How your factory gets new abilities, and how a key is kept." },
  github: { title: "GitHub", says: "How a repository is connected, and what is written there." },
  "desktop-client": { title: "Several factories, and your phone", says: "Factories on other computers, and what you see when one does not answer." },
  "control-plane": { title: "What runs behind the app", says: "The service, who may decide what, and what is written down." },
  api: { title: "The same from outside", says: "The command line, the API, and agents of somebody else." },
  framework: { title: "What can be changed", says: "A factory as files: what you can make different, and what stays." },
} as const

/** Written for whoever uses it. The others also say how it is made. */
export const PLAIN: readonly PageId[] = ["the-daychain-way", "product", "messages", "live", "github"]

export const isPage = (id: string): id is PageId => Object.hasOwn(PAGES, id)
export const PAGE_IDS = Object.keys(PAGES) as PageId[]
export const addressOf = (id: PageId): string | undefined => FILES[`../../../docs/${id}.md`]

/** Parts for whoever builds Daychain: what is still to do, where it was read, how it was measured. */
const BUILDING = /^(\d+(\.\d+)*\.? )?(sources?\b|layout$|the order$|the parts$|the packages$|order of work|technology$|how (sure|the parts fit)|what (the )?others|what was|what is (proven|not there)|what nobody|where (other|pages|this)|questions for|for the owner|data and interfaces|the earlier|acceptance drill)/i

/** What helps somebody who uses it. What stands inside a part for builders goes with it. */
export function forReading<P extends { title: string; level: number }>(parts: readonly P[]): P[] {
  let building = false
  return parts.filter(({ title, level }) => {
    if (level <= 2) building = BUILDING.test(title)
    return !building && !BUILDING.test(title) && !title.includes("/")
  })
}

let kept: Promise<Record<PageId, string>> | null = null
/** The words of all of them. What fails is fetched again the next time. */
export function readPages(): Promise<Record<PageId, string>> {
  kept ??= Promise.all(
    PAGE_IDS.map(async (id) => {
      const answer = await fetch(addressOf(id)!).catch(() => {
        throw new Error("Look whether this computer is online, and try again.")
      })
      // A server answers with the app itself where it has no such file.
      if (!answer.ok || answer.headers.get("content-type")?.includes("text/html")) throw new Error(`The page “${PAGES[id].title}” is not there. Tell whoever looks after this factory.`)
      return [id, await answer.text()] as const
    }),
  ).then((all) => Object.fromEntries(all) as Record<PageId, string>)
  kept.catch(() => void (kept = null))
  return kept
}

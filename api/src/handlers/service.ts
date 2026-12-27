// What the service answers itself, and what is looked at before a program gets to it. Its handlers know the person behind a program and not what the
// program was given. So the projects of a program are held against a conversation, a proposal and a list here, in one place.

import type { Id } from "../../contract"
import type { Name, Output } from "../../operations"
import type { At, Kit, MakeOwns, Own, Owns } from "../kit"
import { isRefusal, refuse } from "../refuse"
import { onlySome } from "../rights"
import { foreign, paged } from "./shared"

type Chat = Output<"chats.list">["items"][number]
type Proposal = Output<"proposals.list">["items"][number]
const EVERY = 200

/** Every page of a list of one project. One that is not here any more has none. */
export async function whole<T>(kit: Kit, name: "chats.list" | "proposals.list", project: Id | null, at: At): Promise<T[]> {
  const found: T[] = []
  for (let after: string | undefined; ;) {
    const part = await kit.own(name, { ...(project === null ? {} : { project }), limit: EVERY, ...(after ? { after } : {}) }, at).catch(error => { if (isRefusal(error) && error.code === "not-found") return null; throw error })
    if (!part) return found
    found.push(...part.items as T[])
    // A list that names the same place again would never end.
    if (!part.next || part.next === after) return found
    after = part.next
  }
}

export const serviceOwns: MakeOwns = kit => {
  /** A conversation never moves to another project. */
  const home = new Map<Id, Id>(), begun = (chat: Id): string => `chat/${chat}`
  /** One that lies elsewhere is not there for this program, in the same words as one that nobody has. */
  async function chatWithin(chat: Id, at: At): Promise<void> {
    const some = onlySome(at.caller)
    if (some === null) return
    if (!home.has(chat)) for (const project of some) for (const { id } of await whole<Chat>(kit, "chats.list", project, at)) home.set(id, project)
    if (!some.includes(home.get(chat) ?? "")) refuse("not-found", "There is no chat with that id.", { at: "chat" })
  }
  async function proposalWithin(proposal: Id, at: At): Promise<void> {
    const some = onlySome(at.caller)
    if (some === null) return
    for (const project of some) if ((await whole<Proposal>(kit, "proposals.list", project, at)).some(({ id }) => id === proposal)) return
    refuse("not-found", "There is no proposal with that id.", { at: "proposal" })
  }
  const owns: Owns = {}
  /** What the service brought, with something of ours around it. Where it brought nothing there is nothing. */
  const around = <N extends Name>(name: N, more: (brought: Own<N>) => Partial<Own<N>>): void => { const brought = kit.brought(name); if (brought) Object.assign(owns, { [name]: { ...brought, ...more(brought) } }) }
  /** A program ends or changes on its own only what it began. */
  const notIts = async ({ chat }: { chat: Id }, at: At): Promise<string | null> => (at.caller.kind === "program" && kit.store.get(begun(chat)) !== at.caller.program.id ? "Somebody else began this conversation." : null)

  for (const name of ["chats.get", "chats.stop", "chats.branch", "chats.export", "chats.queue", "chats.send"] as const) around<Name>(name, () => ({ within: (input, at) => chatWithin((input as { chat: Id }).chat, at) }))
  for (const name of ["chats.change", "chats.remove"] as const) around<Name>(name, () => ({ within: (input, at) => chatWithin((input as { chat: Id }).chat, at), decides: (input, at) => notIts(input as { chat: Id }, at) }))
  for (const name of ["proposals.confirm", "proposals.dismiss"] as const) around<Name>(name, () => ({ within: (input, at) => proposalWithin((input as { proposal: Id }).proposal, at) }))
  around("chats.create", ({ run }) => ({
    async run(input, at) {
      const chat = await run(input, at)
      if (at.caller.kind === "program") kit.store.set(begun((chat as Chat).id), at.caller.program.id)
      return chat
    },
  }))
  // An address on the network is reached with what the factory has there. A folder of its computer is anybody's who works on it.
  around("projects.create", () => ({ decides: async (input, at) => (at.caller.kind === "program" && input.repository !== undefined && !/^(?:(?:https?|ssh|git):\/\/(?!localhost\b|127\.|\[::1\])|[\w.-]+@[\w.-]+:)/i.test(input.repository.trim()) ? "It names a folder on the factory's own computer." : null) }))
  // Whoever is signed out everywhere cannot shut the program out any more. So no program does it alone, not even to its own person.
  around("devices.sign_out", given => ({ decides: async (input, at) => (at.caller.kind === "program" ? "Somebody loses the way in." : await given.decides?.(input, at) ?? null) }))
  around("projects.place", () => ({ decides: async (_, at) => (at.caller.kind === "program" ? "It names a folder on the factory's own computer." : null) }))
  around("chats.list", ({ run }) => ({
    async run(input, at) {
      const { find, ...rest } = input, some = input.project !== undefined ? [input.project] : onlySome(at.caller), words = find?.toLowerCase().split(/\s+/).filter(Boolean) ?? []
      if (!words.length && (some === null || input.project !== undefined)) return run(rest, at)
      const all = (await Promise.all((some ?? [null]).map(project => whole<Chat>(kit, "chats.list", project, at)))).flat().sort((a, b) => b.updated - a.updated)
      return paged(all.filter(chat => words.every(word => chat.title.toLowerCase().includes(word))), input, chat => chat.id)
    },
  }))
  around("proposals.list", ({ run }) => ({
    async run(input, at) {
      const some = onlySome(at.caller)
      if (some === null || input.project !== undefined) return run(input, at)
      return paged((await Promise.all(some.map(project => whole<Proposal>(kit, "proposals.list", project, at)))).flat(), input, proposal => proposal.id)
    },
  }))
  // Neither can be asked for one project. What is about another one is left out, also when it is only named in a sentence.
  around("notices.list", ({ run }) => ({
    async run(input, at) {
      if (onlySome(at.caller) === null) return run(input, at)
      const other = await foreign(kit, at), found: Output<"notices.list">["items"] = []
      for (let after: string | undefined; ;) {
        const part = await kit.own("notices.list", { unread: input.unread, limit: EVERY, ...(after ? { after } : {}) }, at)
        found.push(...part!.items.filter(notice => (notice.project === null || kit.sees(at.caller, notice.project)) && !other(notice)))
        if (!part!.next || part!.next === after) return paged(found, input, notice => notice.id)
        after = part!.next
      }
    },
  }))
  around("trouble.list", ({ run }) => ({ async run(input, at) { const other = await foreign(kit, at), part = await run(input, at) as Output<"trouble.list">; return { ...part, items: part.items.filter(item => !other(item)) } } }))
  return owns
}

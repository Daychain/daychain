// What is wrong with a factory, for a person who does not know the machine: always what still works, what we do, what you
// can do, and one button. The service tells each trouble in the words of its parts, which name programs and folders. Those
// are only for "Copy the details". A trouble that this list does not know says what the service says of it.

import type { Item } from "../calls"
import type { State } from "../states"

export type Trouble = Item<"trouble.list">

/** The pages that can take a trouble away. Whoever draws them says how they are opened. */
export type Page = "vault" | "models" | "computer" | "project" | "signIn"

export type Fix =
  /** A page where it is put right. */
  | { is: "page"; page: Page; name: string }
  /** The factory starts one of its parts again. `part` is its name there. */
  | { is: "restart"; part: string; name: string }
  /** There is nothing to press but asking again. */
  | { is: "again" }

export type Told = {
  /** What is the matter, in a few words, without a point. */
  title: string
  /** What it means, in one or two sentences, for the one line under the top bar. */
  line: string
  works: string
  we: string
  you: string
  fix: Fix
  mark: State
  /** How far it reaches: the whole window, or one project. */
  reach: "window" | "project"
}

const AGAIN: Fix = { is: "again" }
const NOTHING = "Nothing. Or ask again now."
const KEPT = "Everything that was made is kept, and you can read it here."

type Make = (trouble: Trouble, project: string) => Told
const told = (over: Partial<Told> & Pick<Told, "title" | "line" | "we">): Told => ({ works: KEPT, you: NOTHING, fix: AGAIN, mark: "stuck", reach: "project", ...over })
const idOf = ({ id }: Trouble): string => id.slice(id.indexOf(":") + 1)

/** A disk that is full and a computer without memory come from different parts and in different words, and mean the same. */
const isDisk = (text: string): boolean => /\b(disk|space|ENOSPC|SQLITE_FULL)\b/i.test(text) && /\b(full|room|space|ENOSPC|SQLITE_FULL|left|free)\b/i.test(text)
const isMemory = (text: string): boolean => /\bmemory\b/i.test(text)

const diskFull = (over: Partial<Told> = {}): Told =>
  told({
    title: "The computer of the factory has no room left on its disk",
    line: "New work waits, and goes on by itself when there is room again.",
    we: "We try again by ourselves, and go on as soon as there is room.",
    you: "Make room on that computer. Large downloads and old copies are a good place to begin.",
    fix: { is: "page", page: "computer", name: "What uses the room" },
    reach: "window",
    ...over,
  })

/** By the first word of the id: the service gives each kind its own. */
const KINDS: Record<string, Make> = {
  engine: (trouble, project) => {
    const again: Fix = { is: "restart", part: `engine ${idOf(trouble)}`, name: "Start it again" }
    if (/answers slowly/.test(trouble.what)) return told({ title: `${project} answers slowly`, line: "The work goes on. What you see of it can be some seconds old.", works: "The work goes on.", we: "We go on asking. What you see can be some seconds old.", mark: "away" })
    // Silent is not stopped: it may be at work, and nobody can see it.
    if (/does not answer/.test(trouble.what))
      return told({
        title: `The work on ${project} cannot be seen`,
        line: "The part that does the work does not answer. We go on asking it.",
        we: /started again/.test(trouble.next) ? "We go on asking, and start it again if it stays silent. What was cut off is taken up again." : "We go on asking every few seconds. It goes on where it was when it answers again.",
        you: "Nothing. Or start it again now.",
        fix: again,
        mark: "away",
      })
    if (trouble.fixes === "factory")
      return told({ title: `Work on ${project} stands still for a moment`, line: "The part that does the work has stopped. We start it again by ourselves.", we: "We start it again by ourselves. What was cut off is taken up again.", you: "Nothing. Or start it now.", fix: again })
    return told({
      title: `Work on ${project} stands still`,
      line: "The part that does the work does not start. Somebody has to look at it.",
      we: "We tried to start it, and leave it alone until something changes.",
      you: "Start it again. If it stops once more, copy the details for whoever looks after the factory.",
      fix: again,
    })
  },
  credentials: (_, project) =>
    told({
      title: `The model that works on ${project} is signed out`,
      line: "Its work waits, and goes on by itself after you sign in again.",
      we: "The work waits, and goes on by itself after that.",
      you: "Sign in again. It takes a minute.",
      fix: { is: "page", page: "models", name: "Sign in again" },
      reach: "window",
    }),
  // One model of several. The others go on, so this never holds up the whole window.
  model: (trouble, project) =>
    trouble.fixes === "person"
      ? told({
          title: `One of the models that work on ${project} is signed out`,
          line: "Work that needs it waits. The rest goes on.",
          works: "Work that other models do goes on.",
          we: "What needs it waits, and goes on by itself after that.",
          you: "Sign in again. It takes a minute.",
          fix: { is: "page", page: "models", name: "Sign in again" },
        })
      : told({
          title: `One of the models that work on ${project} fails again and again`,
          line: "We leave it alone for a while. Other models go on.",
          works: "Work that other models do goes on.",
          we: "We leave it alone for a while and then try it again.",
          you: "Nothing. If it stays like this, look at your models.",
          fix: { is: "page", page: "models", name: "Look at your models" },
        }),
  key: (_, project) =>
    told({
      title: `A key is missing for ${project}`,
      line: "Work that needs it waits. The rest goes on.",
      works: "Work that does not need the key goes on.",
      we: "What needs it waits, and goes on by itself once it is there.",
      you: "Put the key in the vault. Nobody can read it there, and no colleague sees it.",
      fix: { is: "page", page: "vault", name: "Open the vault" },
    }),
  vault: () =>
    told({
      title: "The vault with the keys does not open",
      line: "Work that needs a key from it waits. The rest goes on.",
      works: "Work that needs no key goes on.",
      we: "We take keys from where they were kept before, as far as they are there.",
      you: "Look at the vault. The details say what is wrong with it.",
      fix: { is: "page", page: "vault", name: "Open the vault" },
      reach: "window",
    }),
  environment: (trouble, project) => {
    if (isDisk(trouble.what)) return diskFull()
    if (isMemory(trouble.what))
      return told({
        title: "The computer of the factory has too little memory left",
        line: "Some work waits, and goes on by itself when there is room.",
        we: "Work waits, and goes on by itself when there is room.",
        you: "Close what you do not need on that computer.",
        fix: { is: "page", page: "computer", name: "What uses it" },
        reach: "window",
      })
    return told({
      title: `Nothing can be built or tried in ${project}`,
      line: "The sealed computers that the team works in cannot be made. We try again by ourselves.",
      we: "We try again by ourselves, and the work goes on where it was.",
      you: "Look whether Docker runs on the computer of the factory. The team works inside it, so that it cannot touch anything else.",
      reach: "window",
    })
  },
  image: (trouble, project) =>
    trouble.fixes === "factory"
      ? told({ title: `${project} is being made ready`, line: "What its team works with is being fetched. Work starts after that.", we: "We fetch what its team works with. Work starts after that.", mark: "working" })
      : told({ title: `${project} cannot be made ready`, line: "What its team works with could not be fetched.", we: "We try it again by ourselves.", you: "Look whether the computer of the factory is on the internet." }),
  integrity: (_, project) =>
    told({
      title: `Work on ${project} is stopped, to be safe`,
      line: "Something in its record does not fit. Nothing new starts until an owner has looked at it.",
      we: "Nothing new starts, so that nothing is lost.",
      you: "Let somebody look at the record who knows the factory. After that an owner lets the work go on.",
      fix: { is: "page", page: "project", name: "Look at the project" },
      mark: "wrong",
    }),
  record: (trouble) =>
    isDisk(trouble.what)
      ? diskFull({ line: "The team works on. What you see here is old until there is room again.", works: "The team works on, and keeps records of its own.", we: "We try every few seconds to write again. What you see here is old until then." })
      : told({
          title: "The factory cannot write its record",
          line: "The team works on. What you see here is old until it can be written again.",
          works: "The team works on, and keeps records of its own.",
          we: "We try every few seconds to write again. What you see here is old until then.",
          you: "Look whether the disk of that computer is well, and copy the details for whoever looks after it.",
          reach: "window",
          mark: "wrong",
        }),
  sync: (_, project) => told({ title: `What happens in ${project} cannot be read`, line: "Its work goes on. What you see of it is old.", works: "Its work goes on. This does not touch it.", we: "We try again every few seconds.", mark: "away" }),
  folder: (trouble, project) =>
    told({ title: `The folder of ${project} is not there`, line: "Its work is stopped, and starts again by itself when the folder is back.", works: "Everything else in this factory.", we: "The work starts again by itself as soon as the folder is back.", you: `Put the folder back, or connect the disk that it is on.${folderIn(trouble)}` }),
  files: (_, project) => told({ title: `The settings of ${project} cannot be read`, line: "It goes on with what it had. We read them again every few seconds.", works: "It goes on with what it had, if it was running.", we: "We read them again every few seconds.", you: "If you changed a file of the factory just now, look at it again. The details say where." }),
  answer: () => told({ title: "An answer waits to be taken over", line: "It is written down. We bring it to the work again every few seconds.", works: "Your answer is written down. It is not lost.", we: "We bring it to the work again every few seconds.", you: "Nothing. Nobody has to answer a second time.", mark: "away" }),
  api: () => told({ title: "Other programs cannot reach this factory", line: "The app and the work go on as usual.", works: "The app, and all the work.", we: "We go on without them.", you: "Start the factory again. If that does not help, copy the details for whoever looks after it.", reach: "window" }),
  door: () => told({ title: "The app cannot use its own way to this factory", line: "It goes on by the ordinary way.", works: "Everything, by the ordinary way.", we: "We go on by the ordinary way.", you: "Start the factory again when it suits you." }),
}

/** The folder that is missing is the one thing in the words of the service that a person has to know. */
const folderIn = ({ what }: Trouble): string => {
  const found = /: (\/[^\n]{1,300})$/.exec(what)?.[1]
  return found ? ` It was at ${found}` : ""
}

const kindOf = ({ id }: Trouble): string => id.split(":", 1)[0]!
/** The project that a trouble is about, or null for the factory as a whole. */
export const projectOf = (trouble: Trouble): string | null => (trouble.id.includes(":") && kindOf(trouble) !== "answer" ? idOf(trouble) : null)

/** `names`: what the projects are called. One that nobody knows is "one project". */
export function tell(trouble: Trouble, names: ReadonlyMap<string, string>): Told {
  const kind = kindOf(trouble)
  const id = projectOf(trouble)
  const make = Object.hasOwn(KINDS, kind) ? KINDS[kind] : undefined
  if (make) {
    const said = make(trouble, (id !== null && names.get(id)) || "one project")
    return { ...said, title: said.title.charAt(0).toUpperCase() + said.title.slice(1) }
  }
  return {
    title: trouble.what.replace(/\.$/, ""),
    line: trouble.next,
    works: "What you see here can be used. This app does not know yet how far such a trouble reaches.",
    we: trouble.next || "The factory has said nothing about it.",
    you: trouble.fix ?? (trouble.fixes === "factory" ? "Nothing. The factory deals with it." : "Copy the details for whoever looks after the factory."),
    fix: AGAIN,
    mark: "stuck",
    reach: id === null ? "window" : "project",
  }
}

/**
 * What concerns most comes first, and it is the only one that stands in the line under the top bar. One that this list
 * does not know can be anything, so it comes after what stops all work and before the rest.
 */
const RANK = ["record", "vault", "credentials", "environment", "integrity", "model", "key", "engine", "folder", "files", "sync", "answer", "image", "api", "door"]
const UNKNOWN = RANK.indexOf("integrity") + 0.5
const rankOf = (trouble: Trouble): number => (RANK.includes(kindOf(trouble)) ? RANK.indexOf(kindOf(trouble)) : UNKNOWN)
export const worstFirst = (all: readonly Trouble[]): Trouble[] => [...all].sort((a, b) => rankOf(a) - rankOf(b) || a.since - b.since || a.id.localeCompare(b.id))

/** Everything that somebody needs who has to put it right. It is copied and never shown. */
export const detailsOf = ({ id, what, next, fix, since }: Trouble): string => [what, next, fix, `Trouble: ${id}`, `Since: ${new Date(since).toISOString()}`].filter(Boolean).join("\n")

// ── The line to the factory ──────────────────────────────────────────────────

export type Break = "away" | "offline" | "out" | "older"

/** What is so when the factory cannot be reached. `heard` says since when what is on screen is old, or "". */
export function broken(is: Break, factory: string, heard: string): Told {
  const old = heard ? `${heard} What you write stays in its field.` : "What you write stays in its field."
  if (is === "offline")
    return { title: "This device is not on the internet", line: `${old} It goes on by itself when the line is back.`, works: old, we: "We ask again as soon as this device is on the internet.", you: "Look at the network of this device. Or ask again now.", fix: AGAIN, mark: "away", reach: "window" }
  if (is === "out")
    return { title: `You are not signed in at ${factory}`, line: "Nothing of it can be shown before you sign in.", works: "Your other factories. The work in this one goes on without you.", we: "We ask it nothing until you sign in.", you: "Sign in again. You need a code from an owner, or from the computer of the factory.", fix: { is: "page", page: "signIn", name: "Sign in" }, mark: "out", reach: "window" }
  if (is === "older")
    return { title: `${factory} is older than this app`, line: "It does not know everything that this app shows. Update the factory.", works: "Your other factories, and the work in this one.", we: "We look again by ourselves now and then.", you: "Update the factory, or ask its owner to.", fix: AGAIN, mark: "away", reach: "window" }
  return {
    title: `${factory} does not answer`,
    line: `${old} You can answer and send when it is back.`,
    works: `${heard || "Your other factories."} What you write stays in its field.`,
    we: "We ask it again every few seconds. Nothing is sent by itself when it is back.",
    you: "Look whether the computer of the factory is on. Or ask again now.",
    fix: AGAIN,
    mark: "away",
    reach: "window",
  }
}

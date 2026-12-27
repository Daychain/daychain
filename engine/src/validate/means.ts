// What can be tried here and what cannot. Whoever writes a promise, whoever
// checks it before it is agreed and whoever tries it go by this one list, so
// that nothing is promised to be tried that nobody can try.

import type { Assertion, EvidenceKind } from "../computer/contract.ts"

type Surface = Assertion["surface"]

/** What can be recorded on each surface: what shows that a promise is kept, the first of them for every look, and what may go with it. Only a product that runs by itself keeps a log. */
export const proofs: Record<Surface, { proves: EvidenceKind[]; also: EvidenceKind[] }> = {
  web: { proves: ["screenshot", "video", "trace", "mail"], also: ["network", "log"] },
  http: { proves: ["http", "mail"], also: ["network", "log"] },
  cli: { proves: ["command"], also: ["log"] },
  desktop: { proves: ["screenshot", "video"], also: ["log"] },
  check: { proves: ["command"], also: [] },
}

/** What somebody has on each surface to try the product with. Whoever adds a tool there says so here. */
export const means: Record<Surface, string> = {
  web: "a browser. Open an address of the product, load it again, read the page, click, type into a field, choose from a list, press keys, wait for a text, take a picture, restart the product, begin again in a browser that remembers nothing and where nobody is signed in. Visitors named under \"given\" each have a browser of their own, at a computer or on a phone (390 by 844), can take turns, and can click at the same moment. A visitor can close the browser and come back later in the same one. Read the mail that the product sent to any address, and open a link in it. With a \"now\" under \"given\", let minutes, hours or days go by. There is no second tab or window.",
  http: "requests to the product. Choose the method, path, headers and body of each, and read the status, headers and body of its answer. Send two to five requests at the same moment. Read the mail that the product sent to any address. With a \"now\" under \"given\", let minutes, hours or days go by. Restart the product.",
  cli: "a terminal and an empty folder of one's own, outside every project. Write files there, take them away or the right to read or write them, make it a Git repository with commits, run the product's commands in any folder of it with chosen arguments, input and environment settings, either from a script, where nothing is a terminal, or in a terminal window of a chosen size, where answers are typed one line at a time. What a command leaves running in the background goes on while the next ones run, and until all is over. Press Ctrl-C after some seconds, join the output to head, tail, cat, wc, grep, sort or another command of the product, send it to a file, a full disk or a reader that is slow, gone or cannot be written to. There is no shell, and nothing beside what is named here. Read what was printed and the exit code of each program, however long it is, read the files and folders that came out, and have a program compare two of them or look into JSON.",
  desktop: "nothing yet.",
  check: "nobody uses the product for it. The project's own tests show it, which somebody else writes before the code.",
}

/** What nobody can do on any surface, or on the ones that are named. `needs` finishes the sentence "It needs ...". */
const lacking = {
  clock: { needs: "a moment in the past, or more than a minute to go by where no day and time is given to begin with" },
  outside: { needs: "another machine, the internet, a message other than mail, or a service of somebody else" },
  system: { needs: "another operating system, other hardware, another user or the rights of an administrator" },
  together: { needs: "a stop at an exact moment, such as while something is being saved" },
  measure: { needs: "a measurement of speed, memory or load" },
  start: { needs: "a starting situation that the product refuses on purpose, saying why" },
  unseen: { needs: "something that shows in no page, answer, output or file" },
  fault: { needs: "a fault inside the product that nobody who uses it can bring about" },
  screen: { needs: "a program that draws on the whole terminal, or that takes single keys", on: ["cli"] },
  programs: { needs: "another program beside the product, such as an editor", on: ["cli"] },
  beside: { needs: "a command that stays in front until it is stopped to go on while another one is used", on: ["cli"] },
  looks: { needs: "eyes for how something looks", on: ["cli", "http"] },
  window: { needs: "a second tab or window of the same visitor, a file from the person's own disk, or dragging", on: ["web"] },
} satisfies Record<string, { needs: string; on?: Surface[] }>

export type Lack = keyof typeof lacking
export const lacks = Object.keys(lacking) as Lack[]
const all: Record<Lack, { needs: string; on?: Surface[] }> = lacking

export const lacksOn = (surface: Surface): Lack[] => lacks.filter((lack) => all[lack].on?.includes(surface) ?? true)

export const why = (lack: Lack): string => `It needs ${all[lack].needs}.`

/** One line for each, for a prompt. */
export const lackLines = (names: Lack[]): string => names.map((name) => `- ${name}: ${all[name].needs}${all[name].on === undefined ? "" : ` (${all[name].on.join(", ")})`}`).join("\n")

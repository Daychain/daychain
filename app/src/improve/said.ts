// What the service says about an improvement, made fit for a screen. Its sentences are also for programs and for the command
// line: they name an improvement by its number, a goal by its sign, and say which command to type. None of that is for a
// person here. The words of people stand between quotation marks in them, and those are never touched.

const COMMAND = /\bdaychain [a-z]+(?::[a-z_]+)?\b/
/** A sentence that only leads to a command: "See them with", "When they are right, say so". */
const LEADS = /(?:\bwith|\bso|^\S+(?: \S+)?)$/

/** What things cost stands with the limits, and nowhere else. */
const COSTS = /An improvement that begins by itself may cost at most \$[\d.]+\./g

type TitleOf = (id: string) => string | undefined
const NOBODY: TitleOf = () => undefined

/** `titleOf` gives the title of an improvement by its id, as far as this screen knows it. */
export function plain(text: string, titleOf: TitleOf = NOBODY): string {
  // What somebody wrote is set aside, so that nothing in it is taken for the service's own words.
  const quotes: string[] = []
  const bare = text.replace(COSTS, "It would cost more than what begins by itself may.").replace(/"[^"]*"/g, (quote) => `\u0001${quotes.push(`“${quote.slice(1, -1)}”`) - 1}\u0002`)
  const named = (id: string): string => {
    const title = titleOf(id)
    return title ? `“${title}”` : "another improvement"
  }
  const upper = (words: string): string => words.charAt(0).toUpperCase() + words.slice(1)
  return bare
    .split(/(?<=[.?!])\s+/)
    .map((sentence) => {
      if (!COMMAND.test(sentence)) return sentence
      const lead = sentence.slice(0, sentence.search(COMMAND)).replace(/[\s:]+$/, "")
      return !lead || LEADS.test(lead) ? "" : `${lead}.`
    })
    .map((sentence) =>
      sentence
        // The goal of an improvement stands on its page, with a way to it.
        .replace(/^Goal G\d+ is on it\.$/, "")
        .replace(/^Goal G\d+ is on (im_\d+)/, (_, id: string) => `Your team is at ${named(id)}`)
        .replace(/^Goal G\d+ for (im_\d+)/, (_, id: string) => `The work on ${named(id)}`)
        // The engine is asked for the time it has, and then answers with a goal of somebody else.
        .replace(/^Goal G\d+ is not finished yet/, "Another goal is not finished yet")
        .replace(/^Goal G\d+ stands still:/, "Another goal stands still:")
        .replace(/^Goal G\d+/, "The work")
        .replace(/\bgoal G\d+/g, "that goal")
        .replace(/\b[Nn]umber \d+, (?=\u0001)/g, "")
        .replace(/\b([Nn])umber (\d+)/g, (_, letter: string, number: string) => (letter === "N" ? upper(named(`im_${number}`)) : named(`im_${number}`)))
        .replace(/\bim_\d+, (?=\u0001)/g, "")
        .replace(/\bim_\d+/g, named)
        .replace(/\u0002, (?=is\b)/g, "\u0002 ")
        // What a change goes into is called the project here, as on every other screen.
        .replace("The repair waits to be merged.", "The repair is not in the project yet.")
        .replace(/\bon the main branch\b/g, "in the project")
        .replace(/\b([Tt])he engine\b/g, "$1he factory"),
    )
    .filter(Boolean)
    .join(" ")
    .replace(/\u0001(\d+)\u0002/g, (_, at: string) => quotes[Number(at)]!)
}

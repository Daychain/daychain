// What can be told from the words of a wish without asking anybody: a title for it, whether it is a question, and whether
// it is about something that is on its way already. A guess is never final: the foreman reads every word and answers either way.

/** So many letters fit a line. The service takes 200. */
const TITLE = 90
const POLITE = [
  /^(?:please|hi|hello|hey|hallo|hoi|dear \w+|good (?:morning|afternoon|evening))[\s,!.:]+/iu,
  /^(?:can|could|would|will) you (?:please )?(?:make it so (?:that )?|make sure (?:that )?)?/iu,
  /^(?:i|we)(?:['’]d| would)? (?:want|like|need|wish)(?: for| to have| to)?\s+/iu,
  /^make it so (?:that )?/iu,
]

/** A line for the lists. The words themselves stay as they are, in the goal. */
export function titleOf(words: string): string {
  const lines = words.split(/\n+/).map((line) => line.replace(/\s+/g, " ").trim()).filter(Boolean)
  // A greeting on a line of its own says nothing.
  const line = lines.find((each) => /\S+\s+\S+/.test(POLITE.reduce((rest, polite) => rest.replace(polite, ""), each))) ?? lines[0] ?? ""
  const short = POLITE.reduce((rest, polite) => rest.replace(polite, "") || rest, line)
  // "I want the search to show pictures" is no sentence any more without its beginning.
  const bare = /^(?:\S+\s+){1,5}to\s/iu.test(short) ? line.replace(POLITE[0]!, "") : short
  const ends = [...bare.matchAll(/[.!?](?=\s+[^\p{Ll}\s])|[。！？]/gu)].map(({ index }) => bare.slice(0, index))
  // "Dr." and "Hi!" are no sentence yet.
  const first = ends.find((each) => /\S\s+\S/.test(each) || each.length >= 8) ?? bare
  const letters = [...first.replace(/[\s.!?。！？,;:]+$/u, "")]
  const cut = letters.length > TITLE ? `${letters.slice(0, TITLE).join("").replace(/\s+\S*$/u, "")}…` : letters.join("")
  const title = cut || [...line].slice(0, TITLE).join("")
  return title.charAt(0).toUpperCase() + title.slice(1)
}

// What asks for something, though it ends like a question: "Can you make the letters larger?"
const REQUEST = /^(?:(?:can|could|would|will|shall|should) (?:you|we|i)|why (?:not|don['’]t we)|how about|what (?:about|if)|(?:kun|kan|kunnen|kunt|zou|wil|zullen) (?:je|jij|u|we|wij)|(?:kannst|könntest|können|könnten|wollen) (?:du|sie|wir)|(?:peux|pourrais)-tu|(?:pouvez|pourriez)-vous|(?:peut|pourrait)-on|(?:puedes|podrías|podemos|podéis))(?![\p{L}])/iu
const ASKS = /^(?:why|who|where|how (?:many|much|long)) (?:is|are|does|did|do|has|have|was|were|can)\b/iu
const CHAT = /^(?:hi|hello|hey|hallo|hoi|salut|hola|thanks|thank you|bedankt|danke|merci|gracias|ok|okay|test)[\s.!]*$/iu
/** Longer than this, somebody tells a story that happens to end with a question. */
const LONG = 300

/** A question gets an answer. Everything else becomes a goal. */
export function isQuestion(words: string): boolean {
  const text = words.trim()
  const bare = text.replace(POLITE[0]!, "")
  if (CHAT.test(text)) return true
  if (text.length > LONG || REQUEST.test(bare)) return false
  return /[?？؟]["'”’)\s]*$/u.test(text) || ASKS.test(bare)
}

const SMALL = new Set("all and any are but for get had has her his how its let may new not now one our out own see the too two use was way who why you about after also because been before being between both can could does doing down each every from have having here into just like make makes making more most must need needs only other over please should some such than that the their them then there these they this those through want wants wanted what when where which while will with without would your customers people page aan als bij dat die een het hun met niet nog ook van voor wat zijn kan kunnen klanten mensen pagina".split(" "))
/** The words that say what something is about, cut to their stem: "searches" and "search" are one. */
const about = (text: string): Set<string> =>
  new Set((text.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []).filter((word) => !SMALL.has(word)).map((word) => word.replace(/(?:ies|es|ed|ing|s|en)$/u, "")).filter((word) => word.length > 2))

/** The goal that these words are most likely about. Only when most of its title is in them: a wrong hint costs more than none. */
export function alreadyIn<G extends { title: string }>(words: string, goals: readonly G[]): G | null {
  const said = about(words)
  const near = goals
    .map((goal) => {
      const title = [...about(goal.title)]
      const same = title.filter((word) => said.has(word)).length
      return { goal, same, share: title.length ? same / title.length : 0 }
    })
    .filter(({ same, share }) => same >= 2 && share >= 0.6)
    .sort((a, b) => b.share - a.share || b.same - a.same)
  return near[0]?.goal ?? null
}

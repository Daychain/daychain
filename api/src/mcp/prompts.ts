// Requests that a person can pick from a menu. They only say in good words what the tools do anyway.

import { CODE, RpcFault, type Thing } from "./protocol"

type Blank = { name: string; description: string; required: boolean }
type Prompt = { name: string; title: string; description: string; blanks: Blank[]; words(given: Record<string, string>): string }

const prompts: Prompt[] = [
  { name: "start_goal", title: "Start a goal", description: "Give the factory something to do.", blanks: [{ name: "what", description: "What should be true when it is done.", required: true }, { name: "budget", description: "The most it may cost, in dollars.", required: false }],
    words: ({ what, budget }) => `I want the factory to do this: ${what}\n\nCall status first, so that nothing is started twice. If the wish is not clear, ask me one question. Then call start_goal with what should be true, in my words and without how to build it${budget ? `, and a budget of $${budget}` : ""}. Tell me its id.` },
  { name: "waiting", title: "What waits for me", description: "Go through everything that only you can decide.", blanks: [],
    words: () => "Show me what waits for me in the factory. Call status, then show for each question. Take them one at a time: say in two sentences what it is about, give me the choices and the factory's advice, and ask me. Pass on what I say with answer. Where I have to confirm it myself, tell me how." },
  { name: "review_change", title: "Look at a change", description: "Understand a change before you say yes or no.", blanks: [{ name: "change", description: "The change: the id of its task.", required: true }],
    words: ({ change }) => `Help me judge change ${change}. Call show with what: "change", then with what: "diff", and look at the proof if there is any. Tell me in a few sentences what it does, what could go wrong and what is not tested. Then ask me whether to approve it or send it back, and do that with review.` },
]

export const listPrompts = (): Thing[] => prompts.map(({ name, title, description, blanks }) => ({ name, title, description, ...(blanks.length ? { arguments: blanks } : {}) }))
export function getPrompt(name: unknown, given: unknown): Thing {
  const prompt = prompts.find(it => it.name === name)
  if (!prompt) throw new RpcFault(CODE.params, `There is no prompt named ${JSON.stringify(String(name).slice(0, 60))}.`)
  const filled: Record<string, string> = {}
  for (const { name: blank, required } of prompt.blanks) {
    const value = (given as Thing | undefined)?.[blank]
    if (typeof value === "string" && value.trim()) filled[blank] = value.trim().slice(0, 20_000)
    else if (required) throw new RpcFault(CODE.params, `"${blank}" is missing.`)
  }
  return { description: prompt.description, messages: [{ role: "user", content: { type: "text", text: prompt.words(filled) } }] }
}

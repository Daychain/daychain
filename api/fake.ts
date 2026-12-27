// A client without a factory: it checks what it is given and answers with made-up things that fit the schemas. The builders of the commands
// and of the agents' door work against it until the service is there, and their tests go on using it.

import type { Answer, Client, Options } from "./contract"
import { CallError, NeedsPerson, problem } from "./ends"
import { fault, isBuilt, isName, operation, sample, type Name, type Output } from "./operations"

export type Asked = { name: string; input: unknown; options: Options }
export type FakeOptions = {
  /** Answers of your own, by name: the data, or a whole Answer in the function `answer`. */
  data?: { [N in Name]?: Output<N> | ((input: unknown) => Output<N>) }
  answer?: (asked: Asked) => Answer | null
  /** Also answer operations that are not built. */
  all?: boolean
}
export function fakeClient(o: FakeOptions = {}): Client & { asked: Asked[] } {
  const asked: Asked[] = [], empty = (): ReadableStream<Uint8Array> => new Blob([]).stream()
  const any = async (name: string, input: unknown, options: Options = {}): Promise<Answer> => {
    asked.push({ name, input, options })
    if (!isName(name)) return { got: "problem", problem: problem("not-found", `There is no operation named "${name}".`) }
    const it = operation(name), own = o.answer?.({ name, input, options })
    if (own) return own
    if (!o.all && !isBuilt(it)) return { got: "problem", problem: problem("not-built", `${name} is not built yet.`) }
    const wrong = fault(it.in, input)
    if (wrong) return { got: "problem", problem: problem("wrong", wrong.says, { at: wrong.at }) }
    if (options.try) return { got: "try", trial: { would: [it.does], possible: true, checked: false, problem: null, asks: Boolean(it.person), costs: null, files: [] } }
    const given = o.data?.[name]
    let data: unknown
    // A refusal is an answer, as it is over every way.
    try { data = typeof given === "function" ? (given as (input: unknown) => unknown)(input) : given ?? sample(it.out) } catch (error) { if (error instanceof CallError) return { got: "problem", problem: error.problem }; throw error }
    if (it.takes === "long") return { got: "job", job: data as Output<"jobs.get"> }
    if (it.gives === "file") return { got: "file", type: "application/octet-stream", bytes: 0, sha256: "", fields: data, body: empty() }
    return { got: "data", data, version: "v1", mark: "ev_1" }
  }
  const ask = <N extends Name>(name: N, input: unknown, options?: Options) => any(name, input, options) as Promise<Answer<Output<N>>>
  return {
    asked, any, ask, where: "fake", close() {},
    async call(name, input, options) {
      const answer = await ask(name, input, options)
      if (answer.got === "problem") throw new CallError(answer.problem)
      if (answer.got === "ask") throw new NeedsPerson(answer.ask)
      if (answer.got === "job") return answer.job as never
      if (answer.got !== "data") throw new Error(`${name} gives a ${answer.got}.`)
      return answer.data
    },
    async file(name, input, options) {
      const answer = await any(name, input, options)
      if (answer.got === "problem") throw new CallError(answer.problem)
      if (answer.got !== "file") throw new Error(`${name} gives no file.`)
      return answer
    },
    async send(input) { asked.push({ name: "files.send", input, options: {} }); return sample(operation("files.send").out) as Output<"files.send"> },
    async *follow(input) { asked.push({ name: "events.stream", input, options: {} }); yield { id: "ev_1", data: sample(operation("events.stream").out) } },
  }
}

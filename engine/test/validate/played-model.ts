// A model endpoint for the real programs in which a script decides the next
// tool call from the answer to the last one. It speaks the three formats they
// use, needs no sign-in and costs nothing.

import { toolNames } from "../../src/harness/lock.ts"
import { readingCodes, type Script, type Seen } from "./support.ts"

type Turn = { tool: string; args: object } | { say: string }
type Asked = { brief: string | undefined; answer: Seen | null }

export function playedModel(script: Script) {
  const offered = new Set<string>()
  let pictures = 0
  /** One running script per conversation, found by its first message. */
  const talks = new Map<string, { next: Promise<Turn>; answer(seen: Seen): Promise<Turn> }>()

  function begin(brief: string) {
    let give: (turn: Turn) => void = () => {}
    let take: (seen: Seen) => void = () => {}
    const next = new Promise<Turn>((resolve) => (give = resolve))
    const use = readingCodes((tool, args = {}) => {
      const answer = new Promise<Seen>((resolve) => (take = resolve))
      give({ tool, args })
      return answer
    })
    script(use, brief).then(() => give({ say: "done" }), (error: Error) => give({ say: `The script failed. ${error.message}` }))
    return {
      next,
      answer(seen: Seen) {
        const turn = new Promise<Turn>((resolve) => (give = resolve))
        take(seen)
        return turn
      },
    }
  }

  const http = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    idleTimeout: 60,
    async fetch(request) {
      const format = formats.find(({ path }) => new URL(request.url).pathname.endsWith(path))
      if (request.method !== "POST" || format === undefined) return new Response("{}", { status: 404 })
      const body: any = await request.json()
      const write = (turn: Turn) => new Response(format.write(turn), { headers: { "content-type": "text/event-stream" } })
      const { brief, answer } = format.read(body)
      if (brief === undefined) return write({ say: "ok" })
      toolNames(body, "", offered)
      const talk = talks.get(brief)
      if (talk === undefined || answer === null) {
        const started = begin(brief)
        talks.set(brief, started)
        return write(await started.next)
      }
      pictures += answer.pictures.length
      return write(await talk.answer(answer))
    },
  })
  return {
    url: `http://127.0.0.1:${http.port}`,
    /** The tools of the engine that the model was offered, and any others. */
    offered: () => [...offered].map((name) => name.replace(/^mcp__daychain(__|\/)/, "")).sort(),
    /** How many pictures reached the model. */
    pictures: () => pictures,
    stop: () => void http.stop(true),
  }
}

const isBrief = (text: unknown): text is string => typeof text === "string" && /^(Check this behaviour|Read the letters)/.test(text)
const textOf = (parts: any[]): string => parts.map((part) => part.text ?? "").join("\n")
const fromUrl = (url: string): Uint8Array => Buffer.from(url.slice(url.indexOf(",") + 1), "base64")
const partsOf = (content: any): any[] => (typeof content === "string" ? [{ type: "text", text: content }] : (content ?? []))

let made = 0
const usage = { input_tokens: 100, output_tokens: 10 }
const events = (list: [string, object][]) => list.map(([name, data]) => `event: ${name}\ndata: ${JSON.stringify({ type: name, ...data })}\n\n`).join("")

const formats: { path: string; read(body: any): Asked; write(turn: Turn): string }[] = [
  {
    path: "/messages",
    read({ messages }) {
      const blocks: any[] = messages.flatMap((message: any) => partsOf(message.content))
      const last = blocks.findLast((block) => block.type === "tool_result")
      const parts = partsOf(last?.content)
      return {
        brief: blocks.map((block) => block.text).find(isBrief),
        answer: last === undefined ? null : { ok: last.is_error !== true, text: textOf(parts), pictures: parts.filter((part) => part.type === "image").map((part) => Buffer.from(part.source.data, "base64")) },
      }
    },
    write(turn) {
      const id = ++made
      const [block, delta, reason] =
        "tool" in turn
          ? [{ type: "tool_use", id: `toolu_${id}`, name: `mcp__daychain__${turn.tool}`, input: {} }, { type: "input_json_delta", partial_json: JSON.stringify(turn.args) }, "tool_use"]
          : [{ type: "text", text: "" }, { type: "text_delta", text: turn.say }, "end_turn"]
      return events([
        ["message_start", { message: { id: `m${id}`, type: "message", role: "assistant", model: "played", content: [], stop_reason: null, usage } }],
        ["content_block_start", { index: 0, content_block: block }],
        ["content_block_delta", { index: 0, delta }],
        ["content_block_stop", { index: 0 }],
        ["message_delta", { delta: { stop_reason: reason }, usage: { output_tokens: 10 } }],
        ["message_stop", {}],
      ])
    },
  },
  {
    path: "/responses",
    read({ input }) {
      const last = input.findLast((item: any) => item.type === "function_call_output")
      const parts = partsOf(last?.output)
      return {
        brief: input.flatMap((item: any) => partsOf(item.content)).map((part: any) => part.text).find(isBrief),
        answer: last === undefined ? null : { ok: true, text: textOf(parts), pictures: parts.filter((part) => part.type === "input_image").map((part) => fromUrl(part.image_url)) },
      }
    },
    write(turn) {
      const id = ++made
      const item =
        "tool" in turn
          ? { type: "function_call", id: `f${id}`, call_id: `c${id}`, namespace: "mcp__daychain", name: turn.tool, arguments: JSON.stringify(turn.args) }
          : { type: "message", role: "assistant", id: `i${id}`, content: [{ type: "output_text", text: turn.say }] }
      return events([
        ["response.created", { response: { id: `r${id}` } }],
        ["response.output_item.done", { output_index: 0, item }],
        ["response.completed", { response: { id: `r${id}`, usage: { ...usage, total_tokens: 110 } } }],
      ])
    },
  },
  {
    path: "/chat/completions",
    read({ messages }) {
      const at = messages.findLastIndex((message: any) => message.role === "tool")
      // This format has no pictures in the answer of a tool, so a program sends them in a message after it.
      const parts = messages.slice(at).flatMap((message: any) => partsOf(message.content))
      return {
        brief: messages.flatMap((message: any) => partsOf(message.content)).map((part: any) => part.text).find(isBrief),
        answer: at < 0 ? null : { ok: true, text: textOf(partsOf(messages[at].content)), pictures: parts.filter((part: any) => part.type === "image_url").map((part: any) => fromUrl(part.image_url.url)) },
      }
    },
    write(turn) {
      const id = ++made
      const chunk = (delta: object, finish: string | null) => `data: ${JSON.stringify({ id: `c${id}`, object: "chat.completion.chunk", choices: [{ index: 0, delta, finish_reason: finish }], usage: { prompt_tokens: 100, completion_tokens: 10, total_tokens: 110 } })}\n\n`
      const said = "tool" in turn ? { tool_calls: [{ index: 0, id: `t${id}`, type: "function", function: { name: `mcp__daychain__${turn.tool}`, arguments: JSON.stringify(turn.args) } }] } : { content: turn.say }
      return `${chunk({ role: "assistant", ...said }, null)}${chunk({}, "tool" in turn ? "tool_calls" : "stop")}data: [DONE]\n\n`
    },
  },
]

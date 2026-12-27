// A client that opens its line at the first call, and again after the factory was away. Programs that live for hours need that: the factory can
// be started after them, or come back on another port.

import type { Answer, Client } from "../../api/contract"
import { NoAnswer } from "../../api/src/client"

export function lazyClient(where: string, open: () => Promise<Client>): Client {
  let opening: Promise<Client> | null = null, closed = false
  const now = (): Promise<Client> => {
    if (closed) return Promise.reject(new NoAnswer(where, "no", null, "The line was closed."))
    opening ??= open().catch(error => { opening = null; throw error })
    return opening
  }
  const forget = (error: unknown): never => {
    if (error instanceof NoAnswer) { void opening?.then(client => client.close(), () => {}); opening = null }
    throw error
  }
  const pass = async <T>(work: (client: Client) => Promise<T>): Promise<T> => { const client = await now(); try { return await work(client) } catch (error) { return forget(error) } }
  return {
    where,
    call: (name, input, options) => pass(client => client.call(name, input, options)),
    ask: (name, input, options) => pass(client => client.ask(name, input, options)),
    any: (name, input, options) => pass<Answer>(client => client.any(name, input, options)),
    file: (name, input, options) => pass(client => client.file(name, input, options)),
    send: (input, body) => pass(client => client.send(input, body)),
    async *follow(input, options) { const client = await now(); try { yield* client.follow(input, options) } catch (error) { forget(error) } },
    close() { closed = true; void opening?.then(client => client.close(), () => {}) },
  }
}

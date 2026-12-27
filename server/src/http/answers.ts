// What goes back: JSON, plain text, and the ways to say no.

/** An answer that is not the one asked for. Thrown anywhere under fetch and turned into `{ error }`. */
export class Refusal extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly headers: Record<string, string> = {},
  ) {
    super(message)
  }
}

export const refuse = (status: number, message: string, headers?: Record<string, string>): never => {
  throw new Refusal(status, message, headers)
}

const always = { "cache-control": "no-store", "x-content-type-options": "nosniff" }

export const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8", ...always, ...headers } })

export const plain = (status: number, body: string, headers: Record<string, string> = {}) =>
  new Response(body, { status, headers: { "content-type": "text/plain; charset=utf-8", ...always, ...headers } })

export const waitSeconds = (no: { readonly retry?: number }): Record<string, string> => (no.retry === undefined ? {} : { "retry-after": String(Math.max(1, Math.ceil(no.retry))) })

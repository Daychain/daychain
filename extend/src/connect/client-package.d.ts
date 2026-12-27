// The part of @modelcontextprotocol/client 2.6.0 that client.ts uses, so that the
// types can be checked where the package is not installed. When the package gets
// another version, compare it with the package's own types first.

declare module "@modelcontextprotocol/client" {
  type Anything = { readonly "~standard": { readonly version: 1; readonly vendor: string; readonly validate: (value: unknown) => { value: unknown } } }
  type Options = { signal?: AbortSignal; timeout?: number }
  export class Client {
    constructor(info: { name: string; version: string }, options?: {
      capabilities?: {}
      versionNegotiation?: { mode: "auto" | "legacy"; probe?: { timeoutMs?: number } }
      inputRequired?: { autoFulfill?: boolean }
      jsonSchemaValidator?: { getValidator(schema: unknown): (input: unknown) => { valid: true; data: any; errorMessage: undefined } }
    })
    onerror?: ((error: Error) => void) | undefined
    connect(transport: any, options?: Options): Promise<void>
    request(request: { method: string; params?: Record<string, unknown> }, schema: Anything, options?: Options): Promise<unknown>
    callTool(params: { name: string; arguments?: Record<string, unknown> }, options?: Options & { toolDefinition?: { name: string; inputSchema: any } }): Promise<{ content: unknown; structuredContent?: unknown; isError?: boolean | undefined }>
    getServerVersion(): { name: string; version: string; title?: string | undefined } | undefined
    getNegotiatedProtocolVersion(): string | undefined
    close(): Promise<void>
  }
  export class StreamableHTTPClientTransport {
    constructor(url: URL, options?: { fetch?: (input: string | URL, init?: RequestInit) => Promise<Response> })
  }
  export class ProtocolError extends Error { readonly code: number }
  export class SdkError extends Error { readonly code: string }
}

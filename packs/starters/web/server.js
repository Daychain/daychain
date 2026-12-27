// Serves the files in public/. Nothing outside that folder can be reached.

import { createServer } from "node:http"
import { readFile } from "node:fs/promises"
import { extname, join, normalize, sep } from "node:path"
import { fileURLToPath } from "node:url"

const folder = fileURLToPath(new URL("public", import.meta.url))
const types = { ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".ico": "image/x-icon" }

export const server = createServer(async (request, response) => {
  const answer = (status, type, body) => {
    response.writeHead(status, { "content-type": type, "x-content-type-options": "nosniff", "content-security-policy": "default-src 'self'" })
    response.end(request.method === "HEAD" ? undefined : body)
  }
  const plain = (status, text) => answer(status, "text/plain; charset=utf-8", text)
  if (request.method !== "GET" && request.method !== "HEAD") return plain(405, "This page can only be read.")

  let path
  try { path = decodeURIComponent(new URL(request.url, "http://localhost").pathname) } catch { return plain(400, "This address cannot be read.") }
  const file = normalize(join(folder, path.endsWith("/") ? `${path}index.html` : path))
  if (!file.startsWith(folder + sep) || file.includes("\0")) return plain(404, "There is nothing here.")
  try { answer(200, types[extname(file)] ?? "application/octet-stream", await readFile(file)) } catch { plain(404, "There is nothing here.") }
})

if (import.meta.main) {
  const port = Number(process.env.PORT ?? 3000)
  server.listen(port, () => console.log(`Open http://localhost:${port}`))
}

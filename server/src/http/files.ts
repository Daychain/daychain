// The files of the built app. Only what lies inside its folder, and never a hidden name.

import { realpathSync, statSync } from "node:fs"
import { extname, join, sep } from "node:path"
import { plain, refuse } from "./answers"
import { CONTENT_SECURITY_POLICY } from "./policy"

const CONTENT_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".wasm": "application/wasm",
}

/** The real path of a file of the app, or null when there is none that may be served. */
function appFile(root: string, parts: string[]): string | null {
  try {
    const real = realpathSync(join(root, ...parts))
    // A link inside the app that points outside it is not followed.
    return real.startsWith(root + sep) && statSync(real).isFile() ? real : null
  } catch {
    return null
  }
}

export function files(appDir: string, req: Request, url: URL): Response {
  if (req.method !== "GET" && req.method !== "HEAD") return refuse(405, "This address only takes GET.", { allow: "GET, HEAD" })
  let root: string
  let path: string
  try {
    root = realpathSync(appDir)
    path = decodeURIComponent(url.pathname)
  } catch (e) {
    return e instanceof URIError ? plain(400, "The address is not valid.") : plain(404, "The app has not been built yet. The API is under /api.")
  }
  const parts = path.split("/").slice(1)
  if (parts.at(-1) === "") parts.pop()
  // No empty or hidden names, no way up, no other separators.
  if (parts.some(p => p === "" || p.startsWith(".") || /[\\\0]/.test(p))) return plain(404, "Not found.")

  const asked = parts.length ? appFile(root, parts) : null
  // An address that is not a file belongs to the app's own navigation, also when it holds a dot, as task ids do.
  // An address that ends like a file is a missing file.
  if (!asked && extname(parts.at(-1) ?? "").toLowerCase() in CONTENT_TYPES) return plain(404, "Not found.")
  const file = asked ?? appFile(root, ["index.html"])
  if (!file) return plain(404, "The app has not been built yet. The API is under /api.")

  const info = statSync(file)
  const type = CONTENT_TYPES[extname(file).toLowerCase()] ?? "application/octet-stream"
  // Built assets carry a hash of their content in the name, so they never change under that name.
  const hashed = parts[0] === "assets" && /-[A-Za-z0-9_-]{8,}\.[a-z0-9]+$/.test(parts.at(-1)!)
  const headers: Record<string, string> = {
    "content-type": type,
    "cache-control": asked && hashed ? "public, max-age=31536000, immutable" : "no-cache",
    etag: `W/"${info.size.toString(36)}-${Math.trunc(info.mtimeMs).toString(36)}"`,
    "x-content-type-options": "nosniff",
  }
  if (type.startsWith("text/html")) {
    headers["content-security-policy"] = CONTENT_SECURITY_POLICY
    headers["referrer-policy"] = "no-referrer"
  }
  if (req.headers.get("if-none-match") === headers.etag) return new Response(null, { status: 304, headers })
  if (req.method === "HEAD") return new Response(null, { headers: { ...headers, "content-length": String(info.size) } })
  return new Response(Bun.file(file), { headers })
}

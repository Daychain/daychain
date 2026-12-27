import { fileURLToPath } from "node:url"
import react from "@vitejs/plugin-react"
import { defineConfig, loadEnv } from "vite"
import { CONTENT_SECURITY_POLICY } from "../server/src/http/policy.ts"

// The wire contract lives with the service. The app imports its types directly.
const protocol = fileURLToPath(new URL("../server/src/protocol.ts", import.meta.url))

// The page may do here what it may do in the real thing, and two things more that Vite needs: a script in the page, and a line to other ports.
const DEVELOPING = CONTENT_SECURITY_POLICY.replace("script-src 'self'", "script-src 'self' 'unsafe-inline'").replace("connect-src 'self'", "connect-src 'self' http: https: ws:")

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "VITE_")
  const daychaind = process.env.VITE_DAYCHAIND ?? env.VITE_DAYCHAIND ?? "http://127.0.0.1:4180"
  // More factories beside the first, for work on the app with several of them: "Garden=http://127.0.0.1:4411,Studio=…".
  // Each gets a path of its own here, which the app is told about under the same name. One without "http:" in front, as in
  // "Garden=//127.0.0.1:4411", is asked by the page itself, which it has to allow, as dev/mock.ts does. A browser opens no
  // more than six lines to one address, and each factory holds two of them for its events.
  const more = (process.env.DAYCHAIN_FACTORIES ?? "").split(",").filter(Boolean).map((each) => each.split("=") as [string, string])
  const direct = (target: string) => ({ target, changeOrigin: true, headers: { origin: target } })
  const proxy = {
    "/api": direct(daychaind),
    ...Object.fromEntries(more.filter(([, target]) => !target.startsWith("//")).map(([name, target]) => [`/f/${name.toLowerCase()}/api`, { ...direct(target), rewrite: (path: string) => path.replace(/^\/f\/[^/]+/, "") }])),
  }
  return {
    define: { "import.meta.env.VITE_FACTORIES": JSON.stringify(more.map(([name, target]) => `${name}=${target.startsWith("//") ? target : `/f/${name.toLowerCase()}`}`).join(",")) },
    plugins: [react()],
    resolve: { alias: { "@protocol": protocol } },
    // Every asset is a file: the service allows fonts from itself only, not from data: addresses.
    build: { outDir: "dist", emptyOutDir: true, assetsInlineLimit: 0 },
    server: {
      host: "127.0.0.1",
      headers: { "content-security-policy": DEVELOPING },
      // The service refuses writes that come from another site. The dev server is another site to it,
      // so the proxy hands requests on under the service's own name.
      proxy,
    },
    preview: { host: "127.0.0.1", proxy, headers: { "content-security-policy": CONTENT_SECURITY_POLICY } },
    // The test of the style files reads them. Without this they come in empty.
    test: { environment: "jsdom", css: { include: [/styles\//] }, include: ["{src,dev}/**/*.test.{ts,tsx}"], restoreMocks: true },
  }
})

// What the scripts share that look at pages in a real browser: the page of samples, built and served, and the browser itself.
// Playwright is no part of the app, so it is not installed with it. PLAYWRIGHT names the folder of an installed one.

import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { build } from "vite"

const from = process.env.PLAYWRIGHT
if (!from) throw new Error("Set PLAYWRIGHT to the folder of an installed playwright.")

export async function openBrowser(): Promise<any> {
  const { chromium } = (await import(join(resolve(from!), "index.mjs"))) as { chromium: { launch: () => Promise<any> } }
  return chromium.launch()
}

/** Builds the page of samples into a folder of its own and serves it until `stop`. PORT sets the port. */
export async function serveSamples(): Promise<{ address: string; stop: () => void }> {
  const made = mkdtempSync(join(tmpdir(), "daychain-samples-"))
  const clean = () => rmSync(made, { recursive: true, force: true })
  try {
    await build({ root: join(import.meta.dir, ".."), logLevel: "warn", build: { outDir: made, emptyOutDir: true, assetsInlineLimit: 0, chunkSizeWarningLimit: 2000, rollupOptions: { input: join(import.meta.dir, "samples/index.html") } } })
    const pages = Bun.serve({ hostname: "127.0.0.1", port: Number(process.env.PORT ?? 0), fetch: ({ url }) => new Response(Bun.file(join(made, new URL(url).pathname))), error: () => new Response(null, { status: 404 }) })
    return { address: `${pages.url.href}dev/samples/index.html`, stop: () => (void pages.stop(true), clean()) }
  } catch (error) {
    clean()
    throw error
  }
}

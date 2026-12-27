import type { Machine } from "./machine"

/** Of the disk that holds `path`. Null when the server does not say. */
export async function diskOf(server: Machine, path: string): Promise<{ freeMb: number; totalMb: number } | null> {
  const { code, out } = await server.look(["df", "-Pk", path])
  const [, total, , free] = (out.split("\n")[1] ?? "").trim().split(/\s+/).map(Number)
  return code === 0 && total && free !== undefined && !Number.isNaN(free) ? { freeMb: Math.floor(free / 1024), totalMb: Math.floor(total / 1024) } : null
}

export const gigabytes = (mb: number): string => `${mb < 10 * 1024 ? (mb / 1024).toFixed(1).replace(/\.0$/, "") : Math.round(mb / 1024)} GB`

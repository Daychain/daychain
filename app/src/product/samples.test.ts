import { describe, expect, it } from "vitest"
import { all } from "../../../api/operations"
import { SOON } from "./samples"

/** As dev/operations.ts writes a row of the table. */
const rowOf = (name: string): string => {
  const it = new Map(all).get(name as never)! as { http: { method: string; path: string }; effect: string; repeat?: string; role: string }
  const reads = it.effect === "reads"
  const way = reads ? (it.http.method === "GET" ? "get" : "ask") : it.repeat === "safe" ? "safe" : "once"
  return `${way} ${it.http.path.replace("/projects/{project}", "~")}${it.role === (reads ? "viewer" : "member") ? "" : ` ${it.role}`}`
}

describe("the rows that these pages wait for", () => {
  it("are those that the catalogue would give", () => {
    for (const [name, row] of Object.entries(SOON)) expect(rowOf(name), name).toBe(row)
  })
  it("are all of them", () => {
    const wanted = all.map(([name]) => name as string).filter((name) => /^(releases|places|domains|copies)\./.test(name))
    expect(wanted.filter((name) => !(name in SOON))).toEqual([])
  })
})

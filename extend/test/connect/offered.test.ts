import { expect, test } from "bun:test"
import { connectList } from "../../src/commands/connect"

test("a factory with nothing connected is offered what needs no key and changes nothing, and has none of it on", () => {
  const { says, data } = connectList({ state: () => [], resolution: () => ({ asked: null }) } as never)
  expect(data).toEqual({ connectors: [] })
  const offered = says[1]!.split(": ")[1]!.replace(/\.$/, "")
  expect(offered.split(", ")).toEqual(expect.arrayContaining(["context7", "npm", "osv"]))
  // Nothing that needs a key or a sign-in, or that can change something there.
  for (const not of ["github", "linear", "terraform"]) expect(offered.split(", ")).not.toContain(not)
})

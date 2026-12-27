// What others import from this module, in one place.

import { afterEach, expect, test } from "bun:test"
import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import type { ExtendModule } from "../contract"
import { resolve } from "../../factory/src/index"
import * as extend from "../src/index"
import { clean, factory, folder } from "./plugins/help"

afterEach(clean)

const all: ExtendModule = extend

test("each function that the contract names is there", () => {
  for (const name of ["lists", "tryConnector", "signInFor", "addConnector", "removeConnector", "differences", "allowed", "uses", "openConnectors", "look", "add", "updates", "removePart", "openGrow", "findSettings", "explain", "page", "changeSetting", "card", "openExtend"] as const) expect([name, typeof all[name]]).toEqual([name, "function"])
  expect(all.catalogue.length).toBeGreaterThan(0)
  expect(extend.BOX).toHaveLength(8)
})

test("a list that asks the outside world is there only when somebody turned it on", () => {
  const names = (on: Parameters<ExtendModule["lists"]>[0]["on"]): string[] => all.lists({ folder: folder(), on }).map(list => list.id)
  expect(names([])).toEqual(["daychain", "collections"])
  expect(names(["mcp-registry", "deepseek-harness"])).toEqual(["daychain", "collections", "mcp-registry", "deepseek-harness"])
})

test("the card of what the resolver asks says what is different and what can go wrong", async () => {
  const { where } = await factory(), path = join(where.tree, "factory.yaml")
  writeFileSync(path, readFileSync(path, "utf8").replace("  judges: same-model\n", "  judges: same-model\n  budgets: { dayUsd: 500 }\n"))
  const { asks } = await resolve(where), card = all.card({ asks })
  expect(asks).toHaveLength(1)
  expect(card).toMatchObject({ title: "Change this? What it may spend in a day", mind: ["More money can be gone before you look again."], answers: [{ key: "yes", label: "Change it" }, { key: "no" }], needs: "owner" })
  expect(card.shows[0]!.text).toContain("500")
  expect(all.card({ asks: [] }).answers.map(answer => answer.key)).toEqual(["no"])
})

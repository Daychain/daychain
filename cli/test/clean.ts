import { afterAll } from "bun:test"
import { rmSync } from "node:fs"
import { all } from "./help"

afterAll(() => rmSync(all, { recursive: true, force: true }))

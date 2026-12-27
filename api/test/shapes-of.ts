// The catalogue, and a schema without its name and without its null, for tests that go through every shape.

import { target, type JsonSchema } from "../operations"

export * from "../operations"
export const bareSchema = (schema: JsonSchema): JsonSchema => { const s = target(schema), parts = s.anyOf?.filter(part => part.type !== "null"); return parts?.length === 1 ? target(parts[0]!) : s }

import { expect, test } from "bun:test"
import { looksSecretSetting } from "../../src/computer/secrets"

test("a setting that is named like a key is one, whether it is written as a variable or as a header", () => {
  for (const name of ["API_KEY", "x-api-key", "X-Auth-Token", "SECRET_KEY_BASE", "secret-key-base", "service-password"]) expect([name, looksSecretSetting(name, "short")]).toEqual([name, true])
  for (const name of ["KEYBOARD", "x-request-id", "api-keyboard", "TOKENS_PER_MINUTE", "content-type"]) expect([name, looksSecretSetting(name, "short")]).toEqual([name, false])
})

// What looks like a key, in texts that strangers choose. The one service reads them for everybody, so a rule that takes minutes stops the factory.

import { expect, test } from "bun:test"
import { looksSecret, namedSecrets } from "../src/computer/secrets"
import { redactOutside } from "../src/loop/redact"
import { redact, secretsIn } from "../src/secrets"

/** Put together here, so that no file of this repository has something in it that looks like a real key. */
const token = ["eyJhbGciOiJIUzI1NiJ9", "eyJzdWIiOiIxMjM0NTY3ODkwIn0", "dozjgNryP4J3jVmNHl0w5N"].join("."), long = "a1B2c3D4".repeat(5)

test("300 KB of what a rule could begin with takes no longer than any other text", () => {
  const slow: string[] = []
  for (const one of ["a-", "a.", "a+", "a:", "a://", "a://b:", "sk-", "sk-a", "xoxb-", "xoxb-a", "eyJ", "eyJ.", "-eyJaaaaaaaa", "eyJaaaaaaaa.", "-----BEGIN ", "-----BEGIN A ", "token", "token=", "token=\"", "token: ", "token\t", "name: a ", "name:a\n", "<a", "<token>", "hooks.slack.com/services/T", "glpat-", "gh", "github_pat_", "pypi-", "\\", "get(\"token\",", "token: |\n  a\n"]) {
    const text = one.repeat(Math.ceil(300_000 / one.length))
    for (const [name, work] of Object.entries({ secretsIn: () => secretsIn(text, true), redactOutside: () => redactOutside(text), looksSecret: () => looksSecret(text), named: () => namedSecrets(text, true), "named in code": () => namedSecrets(text, false) })) {
      // This Mac may be busy, so what took long is tried again before it counts.
      let took = Infinity
      for (let tries = 0; tries < 3 && took >= 250; tries++) { const begun = performance.now(); work(); took = performance.now() - begun }
      if (took >= 250) slow.push(`${name} of ${JSON.stringify(one)}: ${took.toFixed(0)} ms`)
    }
  }
  expect(slow).toEqual([])
}, 120_000)

test("there is one list: whatever is refused in a setting goes from a text that is shown, and a made-up one in a test refuses no change", () => {
  for (const key of [token, `pypi-${long}`, `sk_${"test"}_${long}`, `sk_${"live"}_${long}`, `npm_${"aB3d".repeat(9)}`, `ghp_${"aB3d".repeat(9)}`]) {
    expect({ key, setting: looksSecret(key), shown: redact(`a ${key} b`) }).toEqual({ key, setting: true, shown: expect.stringMatching(/^a \[secret removed: [a-z-]+\] b$/) })
  }
  expect([token, `pypi-${long}`, `sk_${"test"}_${long}`].flatMap(key => secretsIn(key))).toEqual([])
  expect(secretsIn("postgres://shop:aX9-kq2Lm3@db.example/shop")).toMatchObject([{ rule: "password-in-url", at: 0 }])
})

const taken = (text: string, settings: boolean): string[] => namedSecrets(text, settings).map(({ at, length }) => text.slice(at, at + length))

test("what stands behind the name of a secret is found, in each way that settings are written", () => {
  const cases: [string, string[]][] = [
    ["POSTGRES_PASSWORD: hunter2\nPOSTGRES_USER: shop", ["hunter2"]], ["  - JWT_SECRET=two words # why", ["two words"]], ['{"clientSecret": "abc", "name": "x", "apiKey":"d,e"}', ["abc", "d,e"]], ["db.password = 'it''s'", ["it"]], ["spring.datasource.password=hunter2\r", ["hunter2"]],
    ["env:\n  - name: DB_PASSWORD\n    value: hunter2\n  - name: MODE\n    value: fast", ["hunter2"]], ["<password>hunter2</password><user>shop</user>", ["hunter2"]], ["ENV API_KEY hunter2\nENV MODE fast", ["hunter2"]], ["PGPASSWORD=a\nDB_PASS=b\nPWD=/home", ["a", "b"]],
    ["token: |\n    one\n    two\nname: shop", ["    one\n    two"]], ["a:\n  - secret: >-\n      one\n\n  - b", ["      one\n"]], ["PASSWORD: ${DB_PASSWORD:-hunter2}", ["${DB_PASSWORD:-hunter2}"]],
    // These say where it comes from, or how much of something there may be.
    ["PASSWORD: ${DB_PASSWORD}\nTOKEN: $TOKEN\nSECRET: ${S:?missing}\nAPI_KEY: {{ .Values.key }}\nx_token: <your token>\nmax_token: 4096\nsecret: true\npassword: ''\ntoken:\n  from: env", []],
    ["tokens: 5\ntokenizer: fast\ncompass: north\npassword_file: /run/secrets/db", []],
  ]
  for (const [text, found] of cases) expect({ text, found: taken(text, true) }).toEqual({ text, found })
})

test("in code only what stands in quotes is a value, and labels and fields stay", () => {
  const cases: [string, string[]][] = [
    ['DB_PASSWORD = "hunter2"', ["hunter2"]], ["SECRET_KEY: str = 'django-x'", ["django-x"]], ['os.environ.get("DB_PASSWORD", "hunter2")', ["hunter2"]], ["const config = { apiKey: `abc`, dbPassword: 'x-1' }", ["abc", "x-1"]], ["run DB_PASSWORD=hunter2 ./start", ["hunter2"]], ["echo ${DB_PASSWORD:-hunter2} ${TOKEN}", ["hunter2"]], ['passphrase: "correct horse"', ["correct horse"]],
    ["const token = await read(password)\nthis.secret = secret\ntoken: string", []], ['{ password: "Enter your password", token: "token", field: "password" }', []], ['TOKEN="$TOKEN" PASSWORD=$(cat x)', []], ["if (token === other) secret => x", []],
  ]
  for (const [text, found] of cases) expect({ text, found: taken(text, false) }).toEqual({ text, found })
})

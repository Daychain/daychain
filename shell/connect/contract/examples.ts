// The examples in vectors.json. What each one has to give is written here by hand and not worked out by the contract's own
// functions, so a mistake in those shows up in the check as well as in Rust. Every key, code and signature here is made up.
import { createHash, createPrivateKey, createPublicKey, sign } from "node:crypto"
import * as c from "./client-contract"
import type * as T from "./client-contract"

const hash = (text: string) => createHash("sha256").update(text).digest()

// ── What a person types or pastes ────────────────────────────────────────────

const to = (typed: string, user: string | null, host: string, port: number | null = null) => ({ typed, gives: { user, host, port } })
const targets = {
  good: [
    to("build-01", null, "build-01"),
    to("anna@build-01.example.com", "anna", "build-01.example.com"),
    to("anna@10.0.0.2", "anna", "10.0.0.2"),
    to("anna@build-01:2222", "anna", "build-01", 2222),
    to("Anna.B_1@Build-01:65535", "Anna.B_1", "Build-01", 65535),
    to("my_alias", null, "my_alias"),
    to("[::1]", null, "::1"),
    to("anna@[fe80::1]:22", "anna", "fe80::1", 22),
  ],
  bad: [
    "", " build-01", "build-01 ", "build-01\n", "host\n-o", "a b", "a;b", "$(x)", "%h", "a\\b", "caf\u00e9",
    "-oProxyCommand=touch /tmp/x", "-Fevil", "anna@-oProxyCommand=x", "-l@host", "anna@-host",
    "ssh://host", "https://build-01", "a@b@c", "a@", "@b", "[::1", "::1", "[fe80::1%en0]", "..", ".host",
    "host:", "host:0", "host:022", "host:65536", "host:100000", "a".repeat(254), `${"a".repeat(65)}@host`,
  ],
}

const code = (typed: string) => ({ typed, gives: { invite: "AB3D", secret: "K7QM2XWP" } })
const codes = {
  good: [code("AB3D-K7QM-2XWP"), code("ab3d k7qm 2xwp"), code("AB3DK7QM2XWP"), code(" aB3d-K7qm\t2xwp\r\n")],
  bad: [
    "", "AB3D-K7QM", "AB3D-K7QM-2XWPP", "AB3D_K7QM_2XWP",
    // I, O, 0 and 1 are not letters of a code.
    "AB3D-K7QM-2XW0", "AB3D-K7QM-2XW1", "AB3D-K7QM-2XWI", "AB3D-K7QM-2XWO",
    // Capitals of these are "SS", "FF" and "S". Then a space that some languages count as one and others do not, and a dash that is none.
    "AB3D-K7QM-2X\u00df", "\ufb00B3-K7QM-2XWP", "AB3D-K7QM-2XW\u017f", "AB3D\ufeffK7QM2XWP", "AB3D\u00a0K7QM\u00a02XWP", "AB3D\u2013K7QM\u20132XWP",
  ],
}

const key = `${"A".repeat(42)}E`, secret = "abcdefghijklmnopqrstug"
const link = `https://factory.example.com/join#v=1&f=${key}&i=AB3D&s=${secret}`
const invite = (pasted: string, host = "factory.example.com", port = 443) => ({ pasted, gives: { host, port, factory: key, invite: "AB3D", secret } })
const at = (host: string) => link.replace("factory.example.com", host)
const invites = {
  good: [
    invite(link),
    invite(at("factory.example.com:8443"), "factory.example.com", 8443),
    invite(at("203.0.113.7"), "203.0.113.7"),
    invite(at("[2001:db8::7]:8443"), "2001:db8::7", 8443),
    invite(` \t${link}\r\n`),
    invite(link.padEnd(512)),
  ],
  bad: [
    "", link.padEnd(513), `\u00a0${link}`, `see ${link}`, `${link}&role=owner`, `${link}&s=${secret}`,
    link.replace("https", "http"), link.replace("https", "daychain"), link.replace("https", "HTTPS"),
    at("anna:pw@factory.example.com"), at("Factory.example.com"), at("-x.example.com"), at("x.example.com."), at("f\u0430ctory.example.com"), at("factory.example.com:70000"), at("factory.example.com:0"), at(""),
    link.replace("/join", "/join/"), link.replace("/join", "/join/x"), link.replace("/join", "/join?x=1"), link.replace("#", "?"), link.replace("v=1", "v=2"),
    link.replace("AB3D", "AB1D"), link.replace("AB3D", "ab3d"), link.replace(secret, secret.slice(1)), link.replace(secret, `${secret}a`),
    // One letter short, and a second spelling of the same key.
    link.replace(key, key.slice(1)), link.replace(key, `${key.slice(0, -1)}F`),
  ],
}

const factoryNames = { good: ["a", "acme", "acme-2", "a".repeat(21)], bad: ["", "Acme", "2acme", "-acme", "a_b", "a b", "a/b", "..", "a;b", "$(x)", "acme\n", "a".repeat(22)] }

// ── Versions and identity ────────────────────────────────────────────────────

const range = ([from, to]: [number, number]) => ({ from, to })
const versions = ([
  [[2, 2], [2, 2], 2],
  [[2, 3], [2, 2], 2],
  [[2, 2], [2, 3], 2],
  [[2, 3], [3, 4], 3],
  [[1, 9], [4, 6], 6],
  [[2, 2], [3, 4], "app-too-old"],
  [[2, 3], [5, 5], "app-too-old"],
  [[3, 4], [2, 2], "factory-too-old"],
  [[4, 5], [2, 3], "factory-too-old"],
] as [[number, number], [number, number], number | "app-too-old" | "factory-too-old"][]).map(([app, factory, gives]) => ({ app: range(app), factory: range(factory), gives }))

const privateKey = createPrivateKey({ key: Buffer.concat([Buffer.from("302e020100300506032b657004220420", "hex"), hash("daychain example, not a real key")]), format: "der", type: "pkcs8" })
const mine = (createPublicKey(privateKey).export({ format: "jwk" }) as { x: string }).x
const nonce = hash("nonce").toString("base64url")
type Said = Omit<T.Identity, "signature">
const signed = (text: string) => sign(null, Buffer.from(text), privateKey).toString("base64url")
const proof = (said: Said, text: string) => ({ nonce, answer: { ...said, signature: signed(text) }, text })
const here: Said = { key: mine, protocol: { from: 2, to: 2 }, tls: null, moved: false }
const certificate = hash("certificate").toString("base64url")
const first = proof(here, `daychain-identity-1\n${mine}\n${nonce}\n-\n2\n2\nhere`)
const second = proof({ key: mine, protocol: { from: 2, to: 13 }, tls: certificate, moved: true }, `daychain-identity-1\n${mine}\n${nonce}\n${certificate}\n2\n13\nmoved`)
// The same 32 bytes, written with another last character. Signed as it stands, so only the spelling is wrong.
const spelled = { ...here, key: `${mine.slice(0, -1)}d` }
const wrong = (what: string, change: Partial<T.Identity>, asked = nonce) => ({ what, nonce: asked, answer: { ...first.answer, ...change } })
const identity = {
  good: [first, second],
  bad: [
    wrong("an answer to another question", {}, hash("other").toString("base64url")),
    wrong("another key", { key }),
    wrong("a certificate that was not signed", { tls: certificate }),
    wrong("a version that was not signed", { protocol: { from: 1, to: 2 } }),
    wrong("a move that was not signed", { moved: true }),
    wrong("a signature of something else", { signature: second.answer.signature }),
    wrong("no signature", { signature: "" }),
    wrong("a second spelling of the key", { key: spelled.key, signature: signed(c.identityText(nonce, spelled)) }),
  ],
}

// ── What the screens may ask ─────────────────────────────────────────────────

const ask = (call: string) => ({ method: call.slice(0, call.indexOf(" ")), path: call.slice(call.indexOf(" ") + 1) })
const may = (call: string, gives: T.ScreenCall) => ({ ...ask(call), gives })
const screenCalls = {
  good: [
    may("GET /api/me", "GET /api/me"),
    may("GET /api/me?", "GET /api/me"),
    may("GET /api/workstreams/shop/messages?limit=50&channel=all", "GET /api/workstreams/*/messages"),
    may("GET /api/workstreams/shop/messages?thread=a%2Fb&q=%22../..%22?/@", "GET /api/workstreams/*/messages"),
    may("GET /api/workstreams/shop/tasks/T1-05.1", "GET /api/workstreams/*/tasks/*"),
    may("GET /api/workstreams/shop/tasks/a..b/patch", "GET /api/workstreams/*/tasks/*/patch"),
    may("GET /api/workstreams/...", "GET /api/workstreams/*"),
    may("GET /api/workstreams/caf%C3%A9", "GET /api/workstreams/*"),
    // Read once, as the service does, this is the odd name "%2E%2E" and no way up.
    may("GET /api/workstreams/%252E%252E", "GET /api/workstreams/*"),
    may("POST /api/attention/demo%3Aq%3A12%3Aab/resolve", "POST /api/attention/*/resolve"),
    may("POST /api/attention/demo:q:12:ab/resolve", "POST /api/attention/*/resolve"),
    may("POST /api/workstreams/shop/continue", "POST /api/workstreams/*/continue"),
    may("DELETE /api/devices/dev_12", "DELETE /api/devices/*"),
    may("DELETE /api/devices/me2", "DELETE /api/devices/*"),
    may(`GET /api/me?${"a".repeat(4096 - "/api/me?".length)}`, "GET /api/me"),
  ],
  bad: [
    // Only for the native layer: they give a sign-in, a file or a stream, or sign this device out.
    "DELETE /api/devices/me", "DELETE /api/devices/me?x=1", "DELETE /api/devices/%6De", "DELETE /api/devices/m%65",
    "GET /api/events", "GET /api/events?scope=full", "GET /api/workstreams/shop/result", "POST /api/identity", "POST /api/join", "POST /api/join/look", "PUT /api/uploads/x",
    // A way up to another call.
    "GET /api/workstreams/.", "GET /api/workstreams/..", "GET /api/workstreams/../events", "GET /api/workstreams/%2E%2E", "GET /api/workstreams/%2e%2e/tasks/%2e%2e/patch", "GET /api/workstreams/.%2E", "GET /api/workstreams/%2E",
    "GET /api/workstreams/..\\events", "GET /api/workstreams/a\\b", "GET /api/workstreams/a%5C..%5C..%5Cevents", "GET /api/workstreams/a%2Fb/tasks", "GET /api/workstreams/a%2fb/tasks",
    // An encoding that is not needed, not whole, or hides a line end.
    "GET /api/workstreams/%73hop", "GET /api/workstreams/a%2", "GET /api/workstreams/a%zz", "GET /api/workstreams/a%0D%0AX", "GET /api/workstreams/a%00", "GET /api/workstreams/a%7F",
    // Not one of the paths.
    "", "GET ", "GET api/me", "GET /", "GET /api", "GET /api/", "GET /api/me/", "GET /api//me", "GET //api/me", "GET /api/workstreams//tasks", "GET /api/workstreams/", "GET //x/api/me", "GET http://x/api/me", "GET /API/me", "GET /api/none", "GET /api/me;x",
    // Not a clean line.
    "GET /api/me#x", "GET /api/me?a#x", "GET /api/me?a b", "GET /api/me?a\nb", "GET /api/me\n", "GET /api/me ", "GET /api/me?a\\b", "GET /api/me?a=\"b\"", "GET /api/me?a=<b>", "GET /api/me?a=%", "GET /api/workstreams/a b", "GET /api/workstreams/caf\u00e9", "GET /api/me?caf\u00e9",
    `GET /api/me?${"a".repeat(4097 - "/api/me?".length)}`,
    // Another method.
    "PUT /api/me", "POST /api/me", "HEAD /api/me", "OPTIONS /api/me", "PATCH /api/choices", "DELETE /api/me", "GET /api/choices", "get /api/me", " /api/me",
  ].map(ask),
}

// ── The road to a server ─────────────────────────────────────────────────────

const known = "/Users/anna/Library/Application Support/Daychain 100%/servers"
const ssh = [
  { known, to: { user: "anna", host: "build-01", port: 2222 }, short: "acme", ends: ["-l", "anna", "-p", "2222", "--", "build-01", "/opt/daychain/bin/daychain bridge --factory acme"] },
  { known, to: { user: null, host: "::1", port: null }, short: null, ends: ["--", "::1", "/opt/daychain/bin/daychain bridge --list"] },
].map(({ ends, ...asked }) => ({ ...asked, words: [...c.sshWords(known), ...ends] }))

/** The public half of a made-up server key, as in a .pub file. Its form: length and name, length and 32 bytes. The fingerprint is what ssh-keygen says. */
const blob = Buffer.concat([Buffer.from([0, 0, 0, 11]), Buffer.from("ssh-ed25519"), Buffer.from([0, 0, 0, 32]), hash("server key")])
const serverKey = { line: `ssh-ed25519 ${blob.toString("base64")}`, gives: { type: "ssh-ed25519", fingerprint: "SHA256:xHGX/m1LywacnQzJ/9ZgdWO7LXgQvHIySDujLVkk9Gk" } satisfies T.ServerKey }

const open: T.BridgeHello = { v: 1, short: "acme", can: "open" }
const list: T.BridgeHello = { v: 1, factories: [{ short: "acme", name: "Acme \u201cshop\u201d", can: "open" }, { short: "beta", name: "Beta", can: "not-allowed" }] }
const greeting = [
  { printed: `\nDAYCHAIN-BRIDGE ${JSON.stringify(open)}\n`, gives: open },
  { printed: `Welcome!\r\nMac password: \nDAYCHAIN-BRIDGE ${JSON.stringify(list)}\n`, gives: list },
]

/** All bytes in hexadecimal. The good ones are to be read whole, and again cut in two at every place. */
const frames = {
  good: {
    bytes: "01 00000001 00000000  02 00000001 00000003 474554  02 01020304 00000001 ff  02 00000001 00000000  04 01020304 00000000  03 00000001 00000000".replaceAll(" ", ""),
    gives: [
      { kind: "open", channel: 1, bytes: "" },
      { kind: "data", channel: 1, bytes: "474554" },
      { kind: "data", channel: 0x01020304, bytes: "ff" },
      { kind: "data", channel: 1, bytes: "" },
      { kind: "gone", channel: 0x01020304, bytes: "" },
      { kind: "end", channel: 1, bytes: "" },
    ],
  },
  /** Refused as soon as these nine bytes are there. 65536 bytes is the most, and only `data` has any. */
  bad: ["000000000100000000", "050000000100000000", "020000000100010001", "0200000001ffffffff", "010000000100000001", "030000000100000001", "040000000100000001", "010000000000000000"],
}

export const vectors = {
  about: "Written by client-contract.check.ts from examples.ts. Do not change this file by hand.",
  targets,
  codes,
  invites,
  factoryNames,
  versions,
  identity,
  screenCalls,
  bridge: { ssh, serverKey, greeting, frames },
  fixed: {
    protocols: c.PROTOCOLS,
    limits: c.LIMITS,
    headers: c.HEADERS,
    resultHeader: c.RESULT_HEADER,
    doorHost: c.DOOR_HOST,
    bridgeMark: c.BRIDGE_MARK,
    bridgeFrame: c.BRIDGE_FRAME,
    reasons: Object.keys(c.WORDS),
  },
}

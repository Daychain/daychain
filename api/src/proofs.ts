// How the service knows that a person is there, and not a program that uses the person's sign-in. Three ways, and each covers a digest of exactly
// what the person saw:
//
//   passkey   the browser signs a challenge of 48 bytes: the 32 of the digest and 16 random ones. Used once, for ten minutes
//   word      typed into the terminal itself. Kept with argon2id
//   app       the desktop app signs the digest with a key in the Secure Enclave of one Mac, after macOS found out who sits there
//
// What a page sends as `answer` for a passkey is JSON, everything in base64url:
//   to add one    { "id": rawId, "key": getPublicKey(), "client": clientDataJSON }
//   to use one    { "id": rawId, "data": authenticatorData, "client": clientDataJSON, "signature": signature }

import { APP_SIGNS, LIMITS, type Id, type Millis, type PersonProof, type Proofs } from "../contract"
import { operation, type Output } from "../operations"
import { refuse } from "./refuse"
import { newId, sha, type ApiStore, type Row } from "./store"
import { quote, span } from "./words"

type Shown = Output<"proofs.list">["items"][number]
export type Watch = Proofs & {
  /** Whether a way of theirs counts now. */
  has(person: Id): boolean
  /** The way that they used last since the service began. */
  last(person: Id): Id | null
  /** Whether this sign-in has shown with a passkey or the app, a moment ago, that a person is there. After a restart nobody has. */
  fresh(signIn: Id): boolean
  shown(signIn: Id, kind: PersonProof["kind"]): void
  /** `answer`: what the browser made for the passkey, the word, or the public key of the app. `counts`: from when, for one that takes the place of lost ones. */
  add(person: Id, o: { kind: PersonProof["kind"]; name: string; answer: string; counts?: Millis }): Promise<Shown>
  remove(person: Id, id: Id): boolean
  /** What a proof has to cover when a way is added or taken away. */
  ownDigest(person: Id): string
  /** The way that this answer belongs to: a passkey's is JSON with an id in it. */
  read(answer: string): PersonProof
  sweep(): void
}

const bytes = (text: string): Uint8Array<ArrayBuffer> => new Uint8Array(Buffer.from(text, "base64url"))
const same = (a: Uint8Array, b: Uint8Array): boolean => a.length === b.length && crypto.timingSafeEqual(a, b)
const parse = (text: string): Record<string, string> | null => { try { const value = JSON.parse(text); return typeof value === "object" && value !== null && Object.values(value).every(field => typeof field === "string") ? value : null } catch { return null } }

/** The signature as passkeys write it, as the 64 bytes that WebCrypto takes. Null when it is no such thing. */
export function rawSignature(der: Uint8Array): Uint8Array<ArrayBuffer> | null {
  const part = (at: number): [Uint8Array, number] | null => {
    const length = der[at + 1]
    if (der[at] !== 2 || length === undefined || length === 0 || length > 33 || at + 2 + length > der.length) return null
    let value = der.slice(at + 2, at + 2 + length)
    while (value.length > 32 && value[0] === 0) value = value.slice(1)
    return value.length > 32 ? null : [value, at + 2 + length]
  }
  if (der[0] !== 0x30 || der[1] !== der.length - 2) return null
  const r = part(2), s = r && part(r[1])
  if (!r || !s || s[1] !== der.length) return null
  const out = new Uint8Array(64)
  out.set(r[0], 32 - r[0].length)
  out.set(s[0], 64 - s[0].length)
  return out
}

/** `host` is what the passkey was made for, `origins` where the page may have been. */
export async function passkeyHolds(o: { answer: Record<string, string>; key: string; host: string; origins: (origin: string) => boolean; challenge: string }): Promise<boolean> {
  const { data = "", client = "", signature = "" } = o.answer, seen = bytes(data), said = parseClient(client)
  if (!said || said.type !== "webauthn.get" || said.challenge !== o.challenge || !o.origins(said.origin)) return false
  // 32 bytes for the address, then the flags: 1 somebody was there, 4 it was the owner of the key.
  if (seen.length < 37 || !same(seen.slice(0, 32), await hash(new TextEncoder().encode(o.host))) || (seen[32]! & 5) !== 5) return false
  const raw = rawSignature(bytes(signature))
  if (!raw) return false
  try {
    const key = await crypto.subtle.importKey("spki", bytes(o.key), { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"])
    return await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key, raw, new Uint8Array(Buffer.concat([seen, await hash(bytes(client))])))
  } catch { return false }
}
const hash = async (data: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> => new Uint8Array(await crypto.subtle.digest("SHA-256", data))
function parseClient(client: string): { type: string; challenge: string; origin: string } | null {
  try {
    const said = JSON.parse(Buffer.from(client, "base64url").toString("utf8")) as Record<string, unknown>
    // In a frame of somebody else's page a person does not see what they agree to.
    return typeof said.type === "string" && typeof said.challenge === "string" && typeof said.origin === "string" && said.crossOrigin !== true ? { type: said.type, challenge: said.challenge, origin: said.origin } : null
  } catch { return null }
}

/** The public key as the Secure Enclave gives it: a point on P-256, 65 bytes. Null when it is anything else. */
const appKey = (key: string): Promise<CryptoKey | null> => (bytes(key).length === 65 ? crypto.subtle.importKey("raw", bytes(key), { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]).catch(() => null) : Promise.resolve(null))
export async function appHolds(key: string, digest: string, signature: string): Promise<boolean> {
  const own = await appKey(key), raw = rawSignature(bytes(signature))
  return own !== null && raw !== null && await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, own, raw, new TextEncoder().encode(APP_SIGNS + digest))
}

export function createProofs(o: {
  store: ApiStore; now(): Millis; addresses(): string[]
  /** One that waited was taken away, because a way that was said to be lost was used. */
  kept?(person: Id, gone: Shown): void
}): Watch {
  const { store, now } = o, recent = new Map<Id, Millis>(), lately = new Map<Id, Id>()
  const every = (person: Id): Row[] => store.all("SELECT * FROM proof WHERE person = ? ORDER BY made, rowid", person), waits = (row: Row): boolean => row.counts !== null && row.counts > now()
  /** Those that count now. */
  const rows = (person: Id, kind?: string): Row[] => every(person).filter(row => !waits(row) && (!kind || row.kind === kind))
  const shown = (row: Row): Shown => ({ id: row.id, kind: row.kind, name: row.name, made: row.made, used: row.used, counts: waits(row) ? row.counts : null })
  const origins = (origin: string): boolean => {
    const own = o.addresses().flatMap(address => { try { const url = new URL(address); return [url.origin, ...(["127.0.0.1", "[::1]"].includes(url.hostname) ? [`http://localhost:${url.port}`] : [])] } catch { return [] } })
    // Any program can put up a page at another number of this computer, so "localhost" by itself is nobody's address.
    return own.includes(origin)
  }
  const NOWHERE = "This service does not say on which address it listens, so no passkey counts here. A word does: daychain proofs:add word"
  /** One word at a time: each needs 64 MB for a moment. */
  let line: Promise<unknown> = Promise.resolve()
  const inLine = <T>(work: () => Promise<T>): Promise<T> => { const mine = line.then(work, work); line = mine.catch(() => {}); return mine }
  const wordOf = (text: string): string => text.normalize("NFKC").trim()
  function used(person: Id, id: Id): void {
    store.run("UPDATE proof SET used = ? WHERE id = ?", now(), id)
    lately.set(person, id)
    // Somebody said that all ways of this person were lost, and here is one of them.
    for (const row of every(person)) if (waits(row)) { store.run("DELETE FROM proof WHERE id = ?", row.id); o.kept?.(person, shown(row)) }
  }

  /** The challenge in this answer, when it was given for this person and this digest and is not over. */
  const given = (answer: Record<string, string>, person: Id, digest: string): string | null => {
    const said = parseClient(answer.client ?? "")
    return said && store.one("SELECT 1 FROM challenge WHERE value = ? AND person IN (?, '') AND digest = ? AND ends > ?", said.challenge, person, digest, now()) ? said.challenge : null
  }
  const holds = (row: Row, answer: Record<string, string>, challenge: string): Promise<boolean> => { const { key, host } = JSON.parse(row.data) as { key: string; host: string }; return passkeyHolds({ answer, key, host, origins, challenge }) }

  const watch: Watch = {
    async who(text, challenge) {
      const answer = parse(text), row = answer?.id ? store.one("SELECT * FROM proof WHERE kind = 'passkey' AND id = ?", ownId(answer.id)) : null
      if (!answer || !row || waits(row) || !store.one("SELECT 1 FROM challenge WHERE value = ? AND ends > ?", challenge, now())) return null
      return await holds(row, answer, challenge) ? row.person : null
    },
    of: person => every(person).map(shown),
    has: person => rows(person).length > 0,
    last: person => lately.get(person) ?? null,
    challenge(person, digest) {
      const value = Buffer.concat([bytes(digest), crypto.getRandomValues(new Uint8Array(16))]).toString("base64url")
      store.run("INSERT INTO challenge VALUES(?, ?, ?, ?)", value, person, digest, now() + LIMITS.proofMs)
      return { challenge: value, allow: person ? rows(person, "passkey").map(row => (JSON.parse(row.data) as { id: string }).id) : [] }
    },
    async wrong(person, digest, proof, signIn = "") {
      const mine = rows(person, proof.kind)
      if (!mine.length) return rows(person).length ? `You have no ${proof.kind === "app" ? "app that is known here" : proof.kind}. What you have: ${rows(person).map(row => `${row.kind} "${row.name}"`).join(", ")}.` : "You have no way yet to show that you are there. Open the Daychain app on the factory's computer once, or set a word with: daychain proofs:add word"
      if (proof.kind === "passkey" && !o.addresses().length) return NOWHERE
      // Only a word can be guessed. A signature that does not hold locks nobody, and guesses lock the window that they came from: otherwise any page
      // with a sign-in could keep the person from saying yes, or from using what they have while somebody says that it is lost.
      const guess = proof.kind === "word" ? `word ${signIn}` : null
      // It counts before it is looked at. Otherwise a thousand guesses sent at the same moment would all be looked at.
      const locked = guess === null ? null : store.write(() => {
        const before = store.one("SELECT * FROM wrong WHERE person = ? AND kind = ?", person, guess)
        if (before && before.until > now()) return before.until as Millis
        const tries = before && before.until === 0 ? before.tries + 1 : 1
        store.run("INSERT INTO wrong VALUES(?1, ?2, ?3, ?4) ON CONFLICT(person, kind) DO UPDATE SET tries = excluded.tries, until = excluded.until", person, guess, tries, tries >= LIMITS.wrongProofs ? now() + LIMITS.lockMs : 0)
        return null
      })
      if (locked !== null) return `Too many wrong tries. It is open again in ${span(locked - now())}.`
      const right = await (async (): Promise<Id | null> => {
        if (proof.kind === "word") { const word = wordOf(proof.answer); for (const row of mine) if (await inLine(() => Bun.password.verify(word, row.data).catch(() => false))) return row.id; return null }
        if (proof.kind === "app") { for (const row of mine) if (await appHolds(row.data, digest, proof.answer)) return row.id; return null }
        const answer = parse(proof.answer), row = answer?.id ? mine.find(item => item.id === ownId(answer.id!)) : undefined, challenge = answer && given(answer, person, digest)
        if (!answer || !row || !challenge || !await holds(row, answer, challenge)) return null
        // Taken away before it counts, so that the same answer never counts twice.
        return store.run("DELETE FROM challenge WHERE value = ?", challenge) === 1 ? row.id : null
      })()
      if (right === null) {
        if (guess === null) return "That does not hold for what was shown."
        const left = LIMITS.wrongProofs - (store.one("SELECT tries FROM wrong WHERE person = ? AND kind = ?", person, guess)?.tries ?? 0)
        return `That is not your word. ${left > 0 ? `${left === 1 ? "One try is" : `${left} tries are`} left.` : `It is locked for ${span(LIMITS.lockMs)}.`}`
      }
      if (guess !== null) store.run("DELETE FROM wrong WHERE person = ? AND kind = ?", person, guess)
      used(person, right)
      return null
    },

    fresh: signIn => now() - (recent.get(signIn) ?? -Infinity) < LIMITS.proofMs,
    // A word is typed where other programs can read and type as well, so it counts for the one thing it was typed for.
    shown(signIn, kind) { if (kind !== "word") recent.set(signIn, now()) },
    ownDigest: person => sha(`daychain:proofs:${person}`),
    read(text) { const answer = parse(text); return answer?.id ? { kind: "passkey", answer: text } : { kind: "word", answer: text } },
    async add(person, { kind, name, answer, counts = null }) {
      if (counts !== null) {
        const waiting = every(person).find(row => waits(row) && row.id !== ownId(answer))
        if (waiting) refuse("refused", `${quote(waiting.name)} waits already and counts in ${span(waiting.counts - now())}. If you do not know it, take it away with proofs.remove.`)
      }
      if (kind === "app") {
        const id = ownId(answer), before = store.one("SELECT * FROM proof WHERE id = ?", id)
        if (!await appKey(answer)) refuse("wrong", "This is no key of the app. It has to be a public key on P-256, 65 bytes in base64url.", { at: "answer" })
        if (before && before.person !== person) refuse("refused", "This app says yes for somebody else already.")
        if (!before) store.run("INSERT INTO proof VALUES(?, ?, 'app', ?, ?, ?, NULL, ?)", id, person, name, answer, now(), counts)
        else if (counts === null) store.run("UPDATE proof SET counts = NULL WHERE id = ?", id)
        return shown(store.one("SELECT * FROM proof WHERE id = ?", id)!)
      }
      if (kind === "word") {
        const word = wordOf(answer)
        if (word.length < 12) refuse("wrong", "Take at least 12 characters. A short sentence is easy to remember.", { at: "answer" })
        if (new Set(word).size < 5 || word === (operation("proofs.add").example as { answer: string }).answer) refuse("wrong", "That is too easy to guess. Take a short sentence of your own.", { at: "answer" })
        const id = newId("pr"), data = await inLine(() => Bun.password.hash(word, { algorithm: "argon2id" }))
        store.write(() => { if (counts === null) store.run("DELETE FROM proof WHERE person = ? AND kind = 'word'", person); store.run("INSERT INTO proof VALUES(?, ?, 'word', ?, ?, ?, NULL, ?)", id, person, name, data, now(), counts) })
        return shown(store.one("SELECT * FROM proof WHERE id = ?", id)!)
      }
      if (!o.addresses().length) return refuse("refused", NOWHERE)
      const made = parse(answer), said = made && parseClient(made.client ?? "")
      if (!made?.id || !made.key || !said || said.type !== "webauthn.create" || !given(made, person, watch.ownDigest(person)) || !origins(said.origin)) return refuse("wrong", "The browser's answer does not belong to this question. Try once more.", { at: "answer" })
      try { await crypto.subtle.importKey("spki", bytes(made.key), { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]) } catch { return refuse("wrong", "This kind of passkey is not known here. It has to be ES256.", { at: "answer" }) }
      const id = ownId(made.id)
      if (store.one("SELECT 1 FROM proof WHERE id = ?", id)) return refuse("refused", "This passkey is here already.")
      store.run("DELETE FROM challenge WHERE value = ?", said.challenge)
      store.run("INSERT INTO proof VALUES(?, ?, 'passkey', ?, ?, ?, NULL, ?)", id, person, name, JSON.stringify({ id: made.id, key: made.key, host: new URL(said.origin).hostname }), now(), counts)
      return shown(store.one("SELECT * FROM proof WHERE id = ?", id)!)
    },
    remove: (person, id) => store.run("DELETE FROM proof WHERE person = ? AND id = ?", person, id) === 1,
    sweep() { store.run("DELETE FROM challenge WHERE ends <= ?", now()); for (const [signIn, at] of recent) if (now() - at >= LIMITS.proofMs) recent.delete(signIn) },
  }
  return watch
}
/** Which passkey an answer is from. Null when it is none. */
export const passkeyOf = (answer: string): Id | null => { const id = parse(answer)?.id; return id ? ownId(id) : null }
/** From the browser's own number or the app's public key, so that a way is found by it and none is here twice. The app makes the same one of its key. */
export const ownId = (id: string): Id => `pr_${sha(id).replace(/[^A-Za-z0-9]/g, "").slice(0, 16).toLowerCase()}`

// The key of the app, made in software for tests. The real one is in the Secure Enclave: shell/src-tauri/src/mac/person.rs.

import { APP_SIGNS } from "../contract"
import { sha } from "../src/store"

const b64 = (data: Uint8Array | ArrayBuffer): string => Buffer.from(data as never).toString("base64url")
/** The way a Mac writes a signature: two numbers with their lengths. */
export const der = (raw: Uint8Array): Uint8Array => { const part = (value: Uint8Array): number[] => { let at = 0; while (at < 31 && value[at] === 0) at++; const cut = [...value.slice(at)], full = cut[0]! & 0x80 ? [0, ...cut] : cut; return [2, full.length, ...full] }, all = [...part(raw.slice(0, 32)), ...part(raw.slice(32))]; return new Uint8Array([0x30, all.length, ...all]) }
export const signs = async (key: CryptoKey, text: string): Promise<string> => b64(der(new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, new TextEncoder().encode(text)))))
/** As the window does it: over the bytes that it was given and showed. */
export const appYes = (key: CryptoKey, text: string): Promise<string> => signs(key, APP_SIGNS + sha(text))
export type Mac = { key: string; bare(text: string): Promise<string>; yes(text: string): Promise<string> }
export async function mac(): Promise<Mac> {
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"])
  return { key: b64(await crypto.subtle.exportKey("raw", pair.publicKey)), bare: text => signs(pair.privateKey, text), yes: text => appYes(pair.privateKey, text) }
}

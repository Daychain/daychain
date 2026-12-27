/**
 * The public half of the key that signs Daychain's releases: Ed25519, base64url, 43 characters. Null: there is no such key yet, and
 * server:update refuses every file. It stands here and nowhere else: a setting or a word on the command line could be changed by
 * whoever wants to slip in a program.
 */
export const RELEASE_KEY: string | null = null

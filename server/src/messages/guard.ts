// What is never kept as a message: a password or a key. The patterns for keys are those of the engine's memory. Here they also look for what people write
// around a password, in the languages that we know the word in, because nobody writes a password the way a program does.

import { createGuard } from "../../../engine/src/memory/guard"

const keys = createGuard({ maxBytes: Number.MAX_SAFE_INTEGER, privateTerms: () => [] })
const WORD = "pass ?(?:word|phrase|code)|pwd|passwort|kennwort|wachtwoord|mot de passe|contrase(?:ñ|n)a|senha|palavra-passe|has[lł]o|[sş]ifre|parola|пароль|密码|密碼|口令|パスワード|비밀번호|كلمة السر|api[ -]?key|secret key|pin ?code"
/** "the password is Welkom01", "wachtwoord: …". A word between them, as in "the password page is slow", makes it an ordinary sentence. */
const GIVEN = new RegExp(`(?:${WORD})(?:\\s{0,3}(?:for|of|voor|für|de|van)\\s+\\S{1,40})?\\s{0,3}(?:is|ist|lautet|est|es|é|to|=|:|：|是|は|は、)?\\s{0,3}["'«„“\`]?([^\\s"'»“”\`]{6,200})`, "giu")
/** Letters with digits or signs among them. Words have none, and neither has a date or an id of ours. */
const isMade = (word: string): boolean => { const text = word.replace(/[.,;:!?)]+$/, ""); return text.length >= 6 && /\p{L}/u.test(text) && (/\d/.test(text) || /[!@#$%^&*+=~]/.test(text)) && !/^(?:https?:|[GTVF]-?\d|\w+\.\w{1,4}$)/i.test(text) }
/** Somebody's own folder is no secret here. It is one in the engine's memory, which goes along with the code. */
const paths = (text: string): string => text.replace(/\/(?:Users|home|Volumes)\/|\/root\/|~\/|[A-Za-z]:\\+[Uu]sers\\+|%USERPROFILE%/g, "/")

/** The text says nothing of what was found. */
export function looksSecret(text: string): boolean {
  const plain = text.normalize("NFKC").replace(/\p{Cf}/gu, "")
  return keys(paths(plain)) !== null || [...plain.matchAll(GIVEN)].some(([, word]) => isMade(word!))
}
export const SECRET = "This looks like a password. Put it in the safe instead?"
/** In the place of what a colleague wrote. */
export const NOT_KEPT = "(This looked like a password or a key, so it was not kept.)"

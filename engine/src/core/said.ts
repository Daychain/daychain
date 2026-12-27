// Faults from outside in words for people: what it is, and what somebody can
// do about it. What the provider or the machine said itself stays with the
// attempt, for whoever looks why. A fault that is not known here is told as it came.

type Cause = { seen: RegExp; says(who: string): string; /** It says nothing about the work, however often it comes back. So the work waits for its end. */ waits: boolean }

/** A number that the provider gives as its answer, and not one that happens to stand in the text. */
const code = (numbers: string): string => `(?:^|: |\\bstatus(?: code)? |\\bHTTP |"code": ?|\\()(?:${numbers})\\b`
const HERE = String.raw`(?:127\.0\.0\.1|localhost|\[?::1\]?)`
const CAUSES: Cause[] = [
  { seen: /\bENOSPC\b|no space left on device|database or disk is full|SQLITE_FULL/i, says: () => "The disk of this machine is full. Make room on it.", waits: true },
  { seen: new RegExp(`${code("402")}|insufficient[_ ](?:credits?|funds|balance|quota)|credit balance is too low|out of credits?\\b|payment required`, "i"), says: who => `The credit for ${who} is used up. Add credit at the provider.`, waits: true },
  { seen: new RegExp(`${code("401")}|invalid[_ ](?:x-)?api[_ -]?key|incorrect api key|invalid_grant|token (?:has )?expired|not (?:signed|logged) in`, "i"), says: who => `The provider refuses the key or the sign-in for ${who}. Renew it.`, waits: true },
  { seen: new RegExp(`${code("429")}|rate[_ ]limit|too many requests|usage limit|hit your (?:usage )?limit`, "i"), says: who => `The provider lets ${who} do no more for now, because its limit is reached.`, waits: true },
  { seen: new RegExp(`\\bECONNREFUSED\\b.*${HERE}|${HERE}.*\\bECONNREFUSED\\b`, "i"), says: who => `The program on this machine that answers for ${who} does not run. Start it again.`, waits: true },
  { seen: /\b(?:ECONNREFUSED|ENOTFOUND|EAI_AGAIN|ENETUNREACH|ENETDOWN|EHOSTUNREACH)\b|\bgetaddrinfo\b|unable to connect/i, says: who => `The provider of ${who} cannot be reached. If that lasts, look whether this machine is online.`, waits: true },
  { seen: new RegExp(`${code("50[0234]|529")}|\\boverloaded\\b|bad gateway|service unavailable`, "i"), says: who => `The provider of ${who} has trouble of its own.`, waits: false },
]
const causeOf = (text: string): Cause | undefined => CAUSES.find(({ seen }) => seen.test(text))

/** A session's fault begins with "model from provider: ", or with the model alone when a sign-in is used. */
const whoIn = (text: string): string => (/(?:^|: )(\S+ from [^\s:]+): /.exec(text) ?? /^([a-z](?=\S*[\d/])[^\s:]*): /.exec(text))?.[1] ?? "the model"

export const plainly = (text: string): string => causeOf(text)?.says(whoIn(text)) ?? text
/** Whether only its provider, or this machine, can end this fault. */
export const isTheirs = (text: string): boolean => causeOf(text)?.waits ?? false
/** With the full stop that a sentence needs before another one follows it. */
export const sentence = (text: string): string => { const said = text.trim(); return !said || /[.!?…]["”')]?$/.test(said) ? said : `${said}.` }

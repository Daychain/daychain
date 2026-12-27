// Whether words are about a hole in security. Rough on purpose: a wrong yes only means that they are not told where strangers read.

const HOLE = [
  /\b(vulnerab\w*|security (hole|issue|bug|flaw|problem)s?|exploit\w*|cve-\d|xss|csrf|ssrf|rce|(sql|code|command|script) injection|path traversal|privilege escalation)\b/i,
  // Reading or changing what belongs to somebody else, whichever way round it is said.
  /\b(see|read|open|change|delete|get|view|download|cancel)s? (the |all )?(bookings?|orders?|data|accounts?|names?|addresses|invoices?|messages|files?|photos?|passwords?) of (other|another|every|all|any|someone|somebody|strangers?|customers?)\b/i,
  /\bother (people|customer|user|person|visitor)('s|s'|s)? (bookings?|orders?|data|accounts?|names?|addresses|invoices?|messages|files?|photos?)\b/i,
  /\b(strangers?|anybody|anyone|everybody|everyone|nobody|no one) (can|could|cannot|may|is able to)\b[^.!?\n]{0,60}\b(orders?|data|accounts?|names|addresses|invoices?|messages|bookings?|passwords?|admin\w*)\b/i,
  /\bby (changing|guessing|counting) (the |a )?(number|id|address|link|url)\b/i,
  /\b(bypass|get(s|ting)? around)\w*\b[^.!?\n]{0,30}\b(log-?in|sign-?in|password|permission|check)|\bwithout (signing|logging) in\b/i,
  /\b(passwords?|secrets?|tokens?|api keys?|private keys?)\b[^.!?\n]{0,40}\b(visible|shown|readable|leak\w*|exposed?|in (the )?(log|url|page|clear)\w*)\b|\bleak(s|ed|ing)?\b[^.!?\n]{0,40}\b(passwords?|secrets?|tokens?|keys?|data)\b/i,
]
export const isHole = (text: string): boolean => HOLE.some(words => words.test(text))

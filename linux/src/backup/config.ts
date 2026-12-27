// The settings of a repository as they go into a copy and come out of one. A repository's own settings can hold passwords, and they can name programs that
// git then starts. A copy is not encrypted, and whoever can write on the disk that it lies on can change it. So only what the project needs to go on is
// taken over, and nothing that starts anything: where it came from, which branch follows which, and how its lines end.

const CORE = /^core\.(?:autocrlf|eol|safecrlf)$/
const OF_ONE = /^(?:user\.(?:name|email)|pull\.(?:rebase|ff)|branch\..+\.(?:remote|merge|rebase|description)|remote\..+\.(?:url|pushurl|fetch|push|tagopt))$/
/** Git asks another program for such an address, or runs it: "ext::sh -c …". */
const PROGRAM = /^[a-z][a-z0-9+.-]*::/i

/** Without a name and a password, up to the last "@" before the next slash, and without what stands behind a question mark. */
export const withoutSignIn = (url: string): string => url.replace(/^([a-z][a-z0-9+.-]*:\/\/)[^/]*@/i, "$1").replace(/^(https?:\/\/[^?#]*)[?#].*$/is, "$1")

/** `listed`: what `git config --list -z` says. Gives the text of a settings file. */
export function needed(listed: string): string {
  return listed.split("\0").filter(Boolean).flatMap(entry => {
    const end = entry.indexOf("\n"), key = end < 0 ? entry : entry.slice(0, end), value = end < 0 ? "true" : entry.slice(end + 1), isUrl = /\.(?:push)?url$/i.test(key)
    if (!(CORE.test(key) || OF_ONE.test(key)) || (isUrl && PROGRAM.test(value))) return []
    const first = key.indexOf("."), last = key.lastIndexOf("."), under = first === last ? "" : ` ${quoted(key.slice(first + 1, last))}`
    return [`[${key.slice(0, first)}${under}]\n\t${key.slice(last + 1)} = ${quoted(isUrl ? withoutSignIn(value) : value)}\n`]
  }).join("")
}
const quoted = (text: string): string => `"${text.replace(/[\\"]/g, "\\$&").replaceAll("\n", "\\n").replaceAll("\t", "\\t")}"`

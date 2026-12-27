// The mails that the product sent, the way a mail program shows them: who it is
// for, the subject, the text and where its links lead.

export type Mail = { to: string; from: string; subject: string; text: string; links: string[] }

type Part = { heads: Map<string, string>; body: string }

function split(raw: string): Part {
  const end = /\r?\n\r?\n/.exec(raw), head = end ? raw.slice(0, end.index) : raw
  const heads = new Map<string, string>()
  for (const line of head.replace(/\r?\n[ \t]+/g, " ").split(/\r?\n/)) {
    const [, name = "", value = ""] = /^([\w-]+):\s*(.*)$/.exec(line) ?? []
    if (name && !heads.has(name.toLowerCase())) heads.set(name.toLowerCase(), value)
  }
  return { heads, body: end ? raw.slice(end.index + end[0].length) : "" }
}

const bytesOf = (quoted: string): Buffer => Buffer.concat(quoted.split(/(=[0-9a-f]{2})/i).map((part, index) => (index % 2 ? Buffer.from(part.slice(1), "hex") : Buffer.from(part))))
/** An unknown name of an alphabet is no reason to show nothing. */
const inWords = (bytes: Buffer, charset = "utf-8"): string => { try { return new TextDecoder(charset as "utf-8").decode(bytes) } catch { return bytes.toString("utf8") } }
const subjectOf = (text: string): string =>
  text.replace(/\?=\s+=\?/g, "?==?").replace(/=\?([\w-]+)\?([bq])\?([^?]*)\?=/gi, (_, charset: string, way: string, said: string) => inWords(way.toLowerCase() === "b" ? Buffer.from(said, "base64") : bytesOf(said.replaceAll("_", " ")), charset))

/** The texts of a mail with their kind. What is attached is left out. */
function texts({ heads, body }: Part, depth = 0): { html: boolean; text: string }[] {
  const type = heads.get("content-type") ?? "text/plain", boundary = /boundary="?([^";]+)"?/i.exec(type)?.[1]
  if (/^multipart\//i.test(type) && boundary && depth < 5) return body.split(`--${boundary}`).slice(1).filter((part) => !part.startsWith("--")).flatMap((part) => texts(split(part.replace(/^\r?\n/, "")), depth + 1))
  if (!/^text\/(plain|html)/i.test(type) || /^attachment/i.test(heads.get("content-disposition") ?? "")) return []
  const way = (heads.get("content-transfer-encoding") ?? "").toLowerCase(), charset = /charset="?([\w-]+)"?/i.exec(type)?.[1]
  const text = way === "base64" ? inWords(Buffer.from(body, "base64"), charset) : way === "quoted-printable" ? inWords(bytesOf(body.replace(/=\r?\n/g, "")), charset) : body
  return [{ html: /^text\/html/i.test(type), text }]
}

const signs: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'", nbsp: " " }
const plain = (html: string): string => html.replace(/<(style|script|head)\b[\s\S]*?<\/\1>/gi, "").replace(/<br\s*\/?>|<\/(?:p|div|h\d|li|tr)>/gi, "\n").replace(/<[^>]*>/g, "").replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (_, name: string) => signs[name]!).replace(/[ \t]*\n\s*\n\s*/g, "\n\n")

/** `raw` begins with the line that the letter box wrote: whom it really went to, whatever the mail itself says. */
export function readMail(raw: string): Mail {
  const line = raw.indexOf("\n"), mail = split(raw.slice(line + 1)), parts = texts(mail), shown = parts.find(({ html }) => !html) ?? parts[0]
  const links = parts.flatMap(({ html, text }) => (html ? [...text.matchAll(/\bhref="([^"]+)"/gi)].map(([, to]) => to!.replaceAll("&amp;", "&")) : text.match(/https?:\/\/[^\s<>"')\]]+/g) ?? []))
  return {
    to: raw.slice(0, line).replace(/^To:\s*/, ""), from: subjectOf(mail.heads.get("from") ?? ""), subject: subjectOf(mail.heads.get("subject") ?? ""),
    text: (shown === undefined ? "" : shown.html ? plain(shown.text) : shown.text).trim(),
    links: [...new Set(links.map((link) => link.replace(/[.,;!]+$/, "")))].filter((link) => /^https?:/i.test(link)),
  }
}

/** Newest first. The links inside the product are written as the path that somebody opens. */
export function mailsAsText(mails: Mail[], origins: string[]): string {
  const place = (link: string): string => { const url = URL.parse(link); return url === null ? link : origins.includes(url.origin) ? `${url.pathname}${url.search}${url.hash}` : `${link} (outside the product)` }
  return mails.map(({ to, from, subject, text, links }, index) => [`Mail ${index + 1} of ${mails.length}`, `To: ${to}`, `From: ${from}`, `Subject: ${subject}`, "", text, ...(links.length ? ["", ...links.map((link) => `Link: ${place(link)}`)] : [])].join("\n")).join("\n\n----\n\n")
}

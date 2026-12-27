// Guards the loopback address of a service against websites. A site can point its
// own name at this machine, and a browser then talks to the product as if it
// were that site. Such a request still carries the site's name.
import { Transform } from "node:stream"

const mostHeadBytes = 64 * 1024
const request = /^(GET|HEAD|POST|PUT|PATCH|DELETE|OPTIONS|TRACE|CONNECT) /
const local = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i

/** Passes everything on, but fails when the first HTTP request names a host that is not this machine. */
export function localRequestsOnly(): Transform {
  let held: Buffer | null = Buffer.alloc(0)
  return new Transform({
    transform(chunk: Buffer, _encoding, done) {
      if (held === null) return done(null, chunk)
      held = Buffer.concat([held, chunk])
      const text = held.toString("latin1")
      const end = text.indexOf("\r\n\r\n")
      if (request.test(text) && end < 0 && held.length <= mostHeadBytes) return done()
      const host = request.test(text) ? /\r\nhost:[ \t]*([^\r\n]*?)[ \t]*\r\n/i.exec(text.slice(0, end + 2))?.[1] : undefined
      if (host !== undefined && !local.test(host)) return done(new Error("This request was meant for another host."))
      const all = held
      held = null
      done(null, all)
    },
    flush(done) {
      done(null, held)
    },
  })
}

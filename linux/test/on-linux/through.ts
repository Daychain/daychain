// Calls through the real bridge, as the login that ssh would start it with.
import { startCommand } from "../bridge/app-side"

const app = startCommand([process.argv[2]!, "bridge", "--factory", "acme"])
console.log(JSON.stringify(await app.greeted))
let events = 0
const stream = app.open({ data: (bytes) => { events += bytes.toString().split("data: ").length - 1 }, over() {} })
stream.send("GET /api/events HTTP/1.1\r\nHost: localhost\r\n\r\n")
const began = performance.now(), answers = await Promise.all(Array.from({ length: 200 }, (_, i) => app.ask(`/call/${i}`)))
const right = answers.filter((answer, i) => answer !== "gone" && answer.text.startsWith("HTTP/1.1 200") && answer.text.endsWith(`"/call/${i}"}`)).length
const took = Math.round(performance.now() - began)
await Bun.sleep(500)
console.log(`${right} of 200 calls at once were answered rightly in ${took} ms, beside a live stream with ${events} events. The bridge used ${app.memoryMb()} MB.`)
app.child.stdin.end()
console.log(`It ended with ${await app.child.exited}.`)
process.exit(right === 200 && events > 10 ? 0 : 1)

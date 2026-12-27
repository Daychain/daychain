// Sends what was written. Two of them can work at the same time: each letter is taken by one.
import { SQL } from "bun"

const db = new SQL(process.env.DATABASE_URL!, { max: 1 })
let going = true
process.on("SIGTERM", () => { going = false })
console.log("The worker has started.")
while (going) {
  const sent = await db.begin(async one => {
    const [letter] = await one`SELECT id FROM letters WHERE sent IS NULL ORDER BY id LIMIT 1 FOR UPDATE SKIP LOCKED`
    if (letter) await one`UPDATE letters SET sent = now() WHERE id = ${letter.id}`
    return letter
  })
  if (!sent) await Bun.sleep(200)
}
await db.end()

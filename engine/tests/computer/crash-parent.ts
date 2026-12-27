// Started by container.test.ts and then killed, to leave a computer behind.
import { driver, recipe } from "./support.ts"

const [lease, source] = process.argv.slice(2) as [string, string]
const computer = await driver.create({
  recipe: recipe({ services: [{ name: "beat", command: ["sh", "-c", "while :; do date +%s%N > beat; sleep 0.1; done"], port: null, ready: null, readySeconds: 5 }] }),
  source,
  lease,
})
await computer.start()
console.log(computer.id)
await Bun.sleep(60_000)

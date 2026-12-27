// The shortest way through everything: look, pack, live, a change, back. It prints what it saw.
//   first.ts <base>

import { docker } from "../../../engine/src/computer/docker"
import { openStage, visitors, kept } from "./stage"

const stage = await openStage(process.argv[2]!)
try {
  await stage.open()
  console.log(JSON.stringify(await stage.target.look(), null, 1))
  console.log((await stage.carry({ do: "settings", id: "place-shop", place: "dctest.shop.live", to: stage.place("shop"), by: "person:owner" })).says)
  let began = performance.now()
  const one = await stage.release("shop", "1", [])
  console.log("packed", Math.round(performance.now() - began), one.content, one.bytes)
  const again = await stage.release("shop", "1", [])
  const nameless = (await docker(["images", "-q", "--filter", "dangling=true", "--filter", "label=dev.daychain.live.how"])).trim()
  console.log("same content", again.content === one.content, "and the first image is gone", nameless === "")
  const report = await stage.goLive(one)
  console.log(report.state, report.says, report.steps.map(step => `${step.step} ${step.state} ${step.ms} ${step.says}`))
  console.log(await stage.containers())
  const load = visitors("shop")
  await Bun.sleep(1500)
  const two = await stage.rehearsed(await stage.release("shop", "2", ["search"]))
  console.log("rehearsal", JSON.stringify(two.data), JSON.stringify(two.proof.rehearsal))
  const next = await stage.goLive(two)
  console.log(next.state, next.says, next.steps.map(step => `${step.step} ${step.state} ${step.ms} ${step.says}`))
  await Bun.sleep(1000)
  const back = await stage.goBack("shop", "back-1")
  console.log(back.state, back.says, back.steps.map(step => `${step.step} ${step.state} ${step.ms} ${step.says}`))
  await Bun.sleep(500)
  const { all, lost, taken, longest, usual } = await load.stop(), there = await kept("shop", await stage.containers())
  console.log({ all, lost: lost.length, taken: taken.length, missing: taken.filter(name => !there.has(name)).length, longest, usual }, lost.slice(0, 5))
  console.log(await stage.containers(), await stage.state("shop"))
} catch (error) { console.error(error); console.error(stage.logs.slice(-30).join("\n")) } finally { await stage.clean() }

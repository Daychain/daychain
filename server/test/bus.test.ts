import { expect, test } from "bun:test"
import { createBus } from "../src/bus"
import type { Live } from "../src/protocol"

const hello = (at: number): Live => ({ type: "hello", protocol: 1, at })

test("ids grow by one and subscribers get every event until they leave", () => {
  const bus = createBus(10, 100)
  const got: number[] = []
  const leave = bus.subscribe(e => void got.push(e.id))
  expect(bus.publish(hello(1))).toBe(101)
  expect(bus.publish(hello(2))).toBe(102)
  leave()
  bus.publish(hello(3))
  expect(got).toEqual([101, 102])
  expect(bus.last()).toBe(103)
})

test("since replays what was missed and says when it cannot", () => {
  const bus = createBus(3, 100)
  expect(bus.since(100)).toEqual([])
  for (let i = 1; i <= 5; i++) bus.publish(hello(i))
  expect(bus.since(105)).toEqual([])
  expect(bus.since(103)!.map(e => e.id)).toEqual([104, 105])
  expect(bus.since(102)!.map(e => e.id)).toEqual([103, 104, 105])
  // 102 fell out of the buffer, an id from an earlier process is below the start, a higher id was never issued.
  expect(bus.since(101)).toBeNull()
  expect(bus.since(7)).toBeNull()
  expect(bus.since(106)).toBeNull()
})

test("a failing subscriber does not stop the others", () => {
  const bus = createBus()
  let got = 0
  bus.subscribe(() => {
    throw new Error("broken")
  })
  bus.subscribe(() => void got++)
  bus.publish(hello(1))
  expect(got).toBe(1)
})

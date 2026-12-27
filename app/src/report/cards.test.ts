import { describe, expect, it } from "vitest"
import { CARDS, placeOf } from "./cards"

const room = { width: 1440, height: 900 }
const card = { width: 336, height: 160 }
const at = (left: number, top: number, width = 200, height = 32) => ({ left, top, width, height, right: left + width, bottom: top + height })
const apart = (a: ReturnType<typeof at>, { left, top }: { left: number; top: number }): boolean => left >= a.right || left + card.width <= a.left || top >= a.bottom || top + card.height <= a.top

describe("the cards of the tour", () => {
  it("are six", () => expect(CARDS).toHaveLength(6))
  it.each(["right", "below", "above"] as const)("stand %s of a thing inside the window and never over it, wherever it is", (side) => {
    for (const thing of [at(8, 60), at(8, 860), at(600, 8, 420), at(1380, 8, 52), at(190, 850, 28, 28), at(1200, 860)]) {
      const place = placeOf(thing, card, side, room)
      expect(place.left).toBeGreaterThanOrEqual(8)
      expect(place.top).toBeGreaterThanOrEqual(8)
      expect(place.left + card.width).toBeLessThanOrEqual(room.width - 8)
      expect(place.top + card.height).toBeLessThanOrEqual(room.height - 8)
      expect(apart(thing, place), JSON.stringify({ thing, place })).toBe(true)
    }
  })
})

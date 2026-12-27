import type { Delivery } from "../../src/talk/types"

/** The same turn in the process that dies and in the one that comes after it. */
export const deliveryFor = (to: string, at: number): Delivery => ({
  turn: "t_01J8", to, person: { id: "eva", name: "Eva", is: "person", for: null, role: "owner", programs: false }, room: { id: "G1", name: "Greet people", open: true }, goal: "G1", task: null,
  items: [{ id: "m_01J8A", at, words: "can it be green, and how far are you?" }], thread: [], more: 0, wishes: [], until: at + 120_000,
})

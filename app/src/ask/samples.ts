// For tests: a question of an agent and the question that a goal asks before anything is made, as the service gives them.

import type { Question } from "./classes"

export const asked = (over: Partial<Question> = {}): Question => ({
  id: "Q4",
  project: "shop",
  kind: "question",
  class: "promise",
  about: { kind: "task", id: "T11" },
  title: "May search show plants that are sold out?",
  body: "Show them with a note. People come back for a plant that they have seen.",
  options: [
    { id: "a", label: "Show them with a note", leadsTo: "The plant is in the list with the words Sold out." },
    { id: "b", label: "Leave them out", leadsTo: "Only plants that can be bought are found." },
  ],
  needs: "owner",
  waitsOn: "an owner",
  seen: "seen-1",
  opened: Date.parse("2026-12-27T08:00:00Z"),
  answered: null,
  ...over,
})

export const toAgree = (over: Partial<Question> = {}): Question =>
  asked({
    id: "Q5",
    class: "direction",
    about: { kind: "goal", id: "G4" },
    title: "Is this what you want: The start page loads in under a second?",
    body: "Agree if these 4 behaviours are what you want. Nothing is planned or built before that, and it may spend at most $20.\nYou left this open, and it was read as follows:\n- It is measured on a phone with an ordinary line.\n- The big picture at the top stays.\nWhat it will do:\n- The start page is there within a second\n- The big picture comes without a jump\n- The page works while pictures are missing\n- The basket can be used at once",
    options: [
      { id: "yes", label: "That is what I want", leadsTo: "It is cut into tasks, and work starts." },
      { id: "no", label: "Send it back", leadsTo: "The planner gets your note and writes a new list. Nothing is built yet." },
    ],
    needs: "member",
    waitsOn: "a member or an owner",
    seen: "seen-2",
    ...over,
  })

// Everything about messages counts as built, for a process that a test starts with --preload. The service's side of it is a stand-in there.
// When the parts are in, api/operations/needs.ts says so itself, and this changes nothing.

import { needs } from "../../api/operations/needs"

for (const id of ["server.messages", "server.wishes", "server.rooms", "server.extras", "engine.turns", "engine.hold", "engine.exchanges"] as const) (needs[id] as { done: boolean }).done = true

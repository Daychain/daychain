// The door for agents: the Model Context Protocol. `createDoor` speaks it, `serveStdio` puts standard input and output around it, and
// `agentsPart` HTTP on the service.

import type { CreateDoor } from "../../contract"
import { makeDoor } from "./door"

export const createDoor: CreateDoor = o => makeDoor(o)
export { serveStdio } from "./stdio"
export { agentsPart } from "./http"

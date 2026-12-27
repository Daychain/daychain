// Every call of the client contract, as one table like that of protocol 1.

import type { Inside, Route } from "../../http/types"
import type { Actions } from "../actions"
import type { Answers } from "../answers"
import { shapes } from "../shapes"
import { openUploads } from "../uploads"
import { accessCalls } from "./access"
import { chatCalls } from "./chat"
import { eventCalls } from "./events"
import { projectCalls } from "./projects"
import { workCalls } from "./work"

export function doorCalls(inside: Inside, answers: Answers, actions: Actions): Route[] {
  const shape = shapes(inside), uploads = inside.o.home === undefined ? null : openUploads(inside.o.home, inside.now)
  return [...accessCalls(inside, shape, actions), ...workCalls(inside, shape, answers), ...chatCalls(inside, shape), ...projectCalls(inside, uploads), ...eventCalls(inside, shape)]
}

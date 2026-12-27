// The goal that somebody asked to stop, from wherever: the menu at its title, the column, the box. One window asks for all of them.

import type { Id } from "@protocol"
import type { Factory } from "../factory"
import { createStore } from "../store"

export const stopping = createStore<{ factory: Factory; project: Id; goal: Id } | null>(null)

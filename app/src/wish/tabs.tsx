// What a wish adds to the app: "Say what you want", at every place where actions stand.

import { registerActions } from "../actions"
import { beginWish } from "./begin"

registerActions([
  { id: "goal.new", name: "Say what you want", does: "A new goal, in your own words.", group: "Work", find: "new goal wish task idea want ask", on: "app", who: "member", calls: null, keys: { mac: ["Ctrl+Shift+G"], other: ["Alt+Shift+G"] }, run: () => beginWish() },
])

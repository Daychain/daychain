// The place where a change is read, and what can be done in it. Only this little part is on the first page.

import { lazy } from "react"
import { registerActions, type Action } from "../actions"
import { registerTab, splitTab } from "../tabs"

registerTab({
  kind: "review",
  where: "pane",
  takes: ["result", "list"],
  calls: true,
  shape: "page",
  title: () => "Change",
  View: lazy(() => import("./Review").then((all) => ({ default: all.Review }))),
})

/** A change is in front of the reader, and no window lies over it. */
const reads: Action["when"] = ({ tab }) => !!tab && splitTab(tab.id).kind === "review" && !document.querySelector('[aria-modal="true"]')

const act = (id: string, name: string, does: string, key: string, more: Partial<Action> = {}): Action => ({ id: `review.${id}`, name, does, group: "Work", on: "app", who: "viewer", calls: null, keys: [key], view: "review", when: reads, find: "review change diff lines code", ...more })

registerActions([
  act("part", "In words or line by line", "Shows the change the other way.", "W"),
  act("next", "Next place that changed", "Goes to the next lines that are new or gone.", "N", { repeats: true }),
  act("last", "Place that changed before", "Goes to the lines before that are new or gone.", "P", { repeats: true }),
  act("file.next", "Next file", "Goes to the next file of the change.", "]", { repeats: true }),
  act("file.last", "File before", "Goes to the file before in the change.", "[", { repeats: true }),
  act("seen", "Seen, and on", "Ticks the file off and goes to the next one that you did not see.", "V"),
  act("fold", "Fold or open the file", "Hides the lines of the file you are in, or shows them.", "O"),
  act("note", "Write a note here", "On the line you are at. Without one, on the file.", "C", { who: "member" }),
  act("note.file", "Write a note on the file", "About all of the file you are in.", "Shift+C", { who: "member" }),
  act("beside", "Old and new beside each other", "Shows the lines in two columns, or in one again.", "S"),
  act("since", "Only what is new since my notes", "Leaves out everything that was there when you sent your notes.", "Shift+N"),
  act("space", "White space", "Shows or leaves out lines where only white space changed.", "Shift+W"),
  act("find", "Find in the lines", "Finds words in all lines of the change.", "/"),
  act("editor", "Open the line in your editor", "On this computer, in the editor that you chose.", "E"),
  { ...act("send", "Send your notes", "Sends every note you wrote on this change, all at once.", "", { who: "member" }), keys: ["Mod+Enter"] },
])

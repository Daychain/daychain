# A screen in the frame

The frame is what stays: the column, the top bar, the panes, the box, the keys, the phone's bar. A screen brings a folder, and the frame finds what the screen offers in `tabs.tsx` of that folder. Nobody edits a file of the frame for it.

```tsx
// src/home/tabs.tsx
import { lazy } from "react"
import { IconHome } from "@tabler/icons-react"
import { registerTab } from "../tabs"

registerTab({
  kind: "home",
  where: "conversation",
  whole: true,          // of the whole factory, not of one project
  calls: true,          // reads through calls/, so it is drawn at once
  title: () => "Home",
  shape: "page",        // what shows while its file comes
  page: { does: "What waits for you, what is new, and what does not go well.", Icon: IconHome, column: 1, find: "start inbox" },
  View: lazy(() => import("./Home").then((all) => ({ default: all.Home }))),
})
```

`View` is loaded with `lazy`: what a start loads has a limit, and `bun dev/measure.ts` holds the app to it. The view gets `project`, `arg` (what stands behind the colon of the tab's id) and `tabId`.

## What a tab can be

| It is | Say | You get |
|---|---|---|
| a page of its own: Home, Work, Live | `whole: true` and `page` | an address, an arrangement that is kept, the action `go.<kind>`, a line in the column with `column` |
| a page that only a phone needs | `page: { phone: true }` | the same, and on a window it leads to what shows it there |
| a part of a goal | `goal: "talk"`, `"result"`, `"plan"`, `"changes"` or `"team"` | its place in the room of the goal at every width. `arg` is the goal |
| anything else: a colleague, a change, a question | neither | a tab, where it was opened or beside it |

The kinds of the screens of before (`chat`, `team`, `inbox`, `agent`, `change`, `tasks`, `task`, `agents`, `changes`) are not taken again: an old address and an arrangement that somebody kept still name them, and `BEFORE` in `src/tabs.ts` says what they lead to now.

## Going somewhere

| To | Call |
|---|---|
| a page | `goPage(factory, "work")` from `src/rooms.ts` |
| a goal, or one part of it | `goGoal(factory, project, goal, "plan")`. With `true` behind it, it opens beside what you see |
| another factory | `goFactory(factory)` |
| a tab here, or beside this one | `useOpen()` from `src/place.ts`: `open("colleague:coder-1", { ws: project, beside: true })` |

`factory` comes from `useFactory()`. On a page over all factories it is the factory of the row, and the frame changes over to it.

## What else a screen can say

- **What its tab is called**, once it knows: `useTabName(change?.title)`.
- **An action** with its name, sentence, keys and role: `registerActions([...])` from `src/actions.ts`. Menus, box, keys and the page *Keyboard* read that list. `find` holds other words that people look for it by.
- **That it does an action itself** while it is in front: `useAction("goal.new", () => field.current?.focus())`.
- **The number of what waits** comes from `useWaiting()` in `src/waiting.ts`, at every place. It is the length of the list on Home for all factories together, so the two never differ. It is `null` as long as it is not known, and then no number shows.
- **A place of the frame** that belongs to it: `fillSlot(name, View)` from `src/slots.ts`. `line` is the one line under the top bar, `goalHead` stands above the panes of a goal, `messages` are the lines under *Messages* in the column.
- **What lies over everything**, such as the question for a yes: `registerOver(View)`.

## Rooms and their panes

A page and a goal are rooms. Each has panes of its own, which `firstRoom` in `src/bench/layouts.ts` gives it by the width: one, two, three or four. As long as nobody arranged a room it follows the width, and what was opened in it stays. From then on it is as the person left it, until *Arrange as it was in the beginning*. On a very wide window a list has the goal of the first question beside it.

## The keyboard

- F6 goes from part to part of the window and Shift+F6 back: the column, the top bar, each pane. A part says so with `data-part`; a pane does it by itself.
- After something opens, closes or is fetched, `src/focus.ts` puts the focus somewhere in the pane you are in. A screen does nothing for it. A list is entered at its first `data-row`, a talk at its field.

## Goals

`src/goals.ts` has the goals of every factory once: `usePlaces()`, `useGoals()`, `usePictures(works)` and `markOf(work)`. The column, Work and the box read them there. A list that could not be read is in `troubles`, and never an empty list.

What a view remembers comes from `src/remember.ts`: `useTabScroll`, `useTabDraft`, `usePick`. Give each key the project and the kind in front, so that two screens never meet.

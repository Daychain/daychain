# Daychain app design

One web app, served by `daychaind`, shown in the desktop app, a browser and a phone. This page says how the app in `app/` is built and behaves today. Where it goes from here (Home first, goals, results) is in [product.md](product.md), which wins where the two differ. Its pages are built on what stands here: the tokens, the panes, the states, the list of actions.

## The rule

**Daychain has its own layout. Its surfaces and type borrow from Buzz.**

- Layout and behaviour: a slim rail, one conversation in the middle, a tabbed work pane on the right, everything ordered by status, activity folded into one-line rows, colour used almost only for "waiting on you" and the primary action.
- Surfaces, type, corners and motion follow the open-source Buzz client (Apache-2.0, see `NOTICE`): its neutral ramp, Inter, soft corners, flat panels.
- Daychain is its own product. No Buzz names, marks, logos, artwork or copy. All artwork and words are original.

## Look

Dark, light, or with the strongest contrast on either. As the system, unless the person picks. Text comes in six sizes up to double, rows in three distances, and motion can be less. All of it is one list in `look.ts`, which the settings, the box and the page itself read.

**Every size and colour is a token in `styles/tokens.css`**, sizes in rem, so everything grows with the text. No other style file may have a colour, a size in pixels (hairlines apart) or a token that does not exist, and words must be readable on every ground in every set of colours: `styles.test.ts` holds that.

| Role | Dark | Light |
|---|---|---|
| Canvas (window, rail) | `#101010` | `#f1f1f2` |
| Panel (conversation, work pane) | `#1a1a1a` | `#ffffff` |
| Subtle fill (composer, own message, group header, chip) | `#232323` | `#f5f5f6` |
| Hover / selected row | `#2e2e2e` / `#333333` | `#f1f1f2` / `#e8e8e8` |
| Popover | `#282828` | `#ffffff` |
| Hairline | `#333333` | `#e8e8e8` |
| Strong border | `#737373` | `#808080` |
| Text / subtle / meta / quiet | `#ffffff` `#c7c7c7` `#a4a4a4` `#969696` | `#0f0f0f` `#525252` `#5f5f5f` `#6b6b6b` |
| Accent (one variable, `--accent`) | `#beda36`, on-accent `#000` | same |
| Accent hover / pressed | `#abcc29` / `#97bf13` | same |
| Accent tint | bg `#202413`, text `#edf7d2` | bg `#f8fbef`, text `#2b3110` |
| Added / removed (diffs, counts) | `#4cc38a` / `#ec5d5e` | `#18794e` / `#ce2c31` |
| In review / in progress marks | `#4cc38a` / `#f5a524` | `#18794e` / `#ad5700` |

- **Accent is scarce.** It marks exactly: the "waiting on you" dot and count, the send and stop button, the one primary button on a card, and the chip that says who receives your message. Selection and hover are neutral. The star in Daychain's own mark has the accent colour too. Nothing else is coloured except status marks and diff lines.
- Type: Inter Variable. Conversation text 14/21. Rails, panes and rows 13/20. Labels and ages 12/16. Titles 20/26 at weight 500. Weights 400 and 500 only. Mono (JetBrains Mono, 12/16) for task ids, models, file names, commits, commands and diffs.
- Never fade a colour with opacity to make it quieter. Pick the next step.
- Corners: panel and card 12, row and control 8, composer 14, chip 6, pill 9999. (Tighter than Buzz.)
- Room between things: the steps `--s-1` to `--s-11`, 2 to 40. Heights at the normal distance: row 36, row in the rail 32, control 28, header 44, a line of text that can be pressed 24. "Close" and "Roomy" change these heights and nothing else.
- Under a finger, on a phone or a tablet, what can be pressed is 44 high, whatever distance was picked. That does not grow with the text: at double text the names need the room more.
- Flat. No drop shadows on panels. Columns are separated by the canvas showing through an 8px gap, not by borders. Popovers and menus get a 1px ring `rgba(255,255,255,.08)` plus one soft shadow.
- Motion: 120 to 180 ms, `cubic-bezier(0.23, 1, 0.32, 1)`, none under reduced motion. Nothing bounces.
- Focus: 2px solid text colour, offset 2px, keyboard only. A whole view that the app gives the focus, so that the arrows scroll, draws none.

## Layout

### The workbench

The rail, and beside it a tree of panes. Each pane has a strip of tabs and shows the one in front. Any pane can be split to any side, down to a depth of 12, and any tab can be dragged into any pane, to its edge for a new one, or among its own. The edges are dragged, or moved with keys. Every workstream keeps its own arrangement, and so does every window. There is no separate top bar.

```
┌─ rail ────────┬─ pane ─────────────────────────────┬─ pane ────────────────────┐
│ Search  ⌘K    │ ▣ Workstream │ Team │ + │ Running  │ Tasks 31 │ Agents 12 │ …  │
│ ▣ Factories   │                                    │ Filter   Search tasks     │
│ + New chat    │   people and Orchestrator          │ ▾ ● Waiting on you  1     │
│ ▢ Inbox    2  │   own message  ▐█████████▌         │ ▾ ◔ In review       4     │
│ Workstreams   │   one-line activity rows           │ ▾ ◑ In progress    12     │
│ ▣ Name       ●│                                    │ ▾ ○ To do          20     │
│ ▣ Name        │ ┌ chips ───────────────────────┐   │ ▸ ✓ Done          198     │
│ ▣ Person    ⚙ │ │ Message the Orchestrator   ■ │   │                           │
└───────────────┴────────────────────────────────────┴───────────────────────────┘
```

- A pane is for talk, for lists or for results, and what is opened goes to the pane of its kind, so a list is not replaced by its own result.
- **Ready layouts**: Talk, Follow (up to four agents beside each other), Review, Wide. A workbench begins as Talk, and as Wide from 130 rem on. An arrangement can be kept under a name and used in every workstream. "Put back as it was" goes back over the last 12 changes. A layout is not made by asking the Orchestrator: no call of the service has a layout in it.
- **Tabs** can be moved, named, pinned, put in a group with a name that folds, closed and brought back (the last 50). Tabs of different workstreams can stand beside each other.
- **What fits.** A pane is never drawn narrower than 21 rem or lower than 12 rem. When there is no room for all, the ones nearest to the pane in front show, and the header says "1 of 3". The arrangement itself does not change by it.
- **Hidden parts.** Team, Tasks, Agents, Changes, New chat, the plus, the layouts button, the word for the engine, suggestions, and the signs of the box can each be hidden. The box and a new tab still offer every page, and settings bring one or all back.
- **A new tab** shows the box, the pages, the layouts and what was closed.

### Window sizes

Counted in the text and not in pixels: the width divided by the text size.

- **Wide** (from 1100): all panes that fit.
- **Narrow** (760 to 1100): the rail and one pane. The others are a step away, under "1 of 3".
- **Phone** (under 760, or a screen under a finger that is lower than 500): one column and a bar below with Chat, Inbox, Tasks, Agents. The rail is a sheet from the left. A view that was opened has a way back. A phone that is turned stays a phone and keeps the draft, the focus and the place.
- A window of 1280 with double text counts as 640, so it is a phone view. This is meant: two panes there would have some 40 signs in a line each, with half of every name cut.

### Rail

On the canvas, no card. From top to bottom: the field that opens the box; the factories, when there is more than one, each with its state and what waits; New chat and Inbox; the workstreams, with a filter (All, Needs you, Running, Paused); the person, and the settings. The rail is 180 to 320 wide and can be hidden. Only what exists is shown. No money, no avatars and no agent list.

### Conversations

**Orchestrator chat.** One centred column, at most 46rem.

- Other people: avatar, name, time on hover, then text. The Orchestrator: Daychain's mark on a tile, the name "Orchestrator", then text. Your own messages: right-aligned shaded blocks with no avatar and no name, each paragraph its own block.
- Activity is folded into quiet one-line rows between prose, in subtle text with a small leading icon. One row per step, in the Orchestrator's voice of fact: "Looked at T1-05.1", "Read 4 attempts", "Searched messages for "torn write"", "Checked spend", "Received message from Mara". Several steps of the same kind fold into one ("Explored 5 records") that expands on click. Rows that name a task, agent or change are links that open it.
- When the Orchestrator starts or references several agents, show them as a small tree under the row, one line each with a state mark (working, done, waiting).
- A proposal is a bordered card inside the reply: what will happen, to what, in one or two sentences, with one primary button (accent) and `Dismiss`. After a choice it collapses to one line saying who confirmed and when.
- A streaming reply shows text as it arrives. No spinner, no typing dots; a quiet "Thinking" row until the first text.
- Above the composer, right-aligned, one quiet line: "12 agents working ↗". It opens the Agents tab.
- **Composer**, a bordered rounded field pinned to the bottom of the column:
  - a row of up to three suggestion chips above the text, drawn from live state ("What needs me?", "What is blocked?", "Summarise today"); they disappear once you type;
  - the text area, growing to eight lines; Enter sends, Shift+Enter breaks;
  - a `/` as the first letter opens the entries of the box above the text; Escape makes a letter of it, and while nothing fits, the list is not there;
  - a control row: attach is not offered yet, so the row starts with the **recipient chip** in accent tint ("Orchestrator"), then at the right the model as text ("Sonnet") opening a small menu, and the square send button in accent. While a reply runs, the button becomes a stop square.
  - Sending is never silently blocked. A limit or a missing connection shows its reason in the control row. A message that did not arrive goes back into the field, before what was typed meanwhile.
- **Empty and new chat**: no history, Daychain's mark in the centre, the line "What should we work on?", and the composer in the middle of the column instead of the bottom, with the suggestion chips beneath it. After the first message the composer moves to the bottom.
- When you have scrolled up, new content does not move you; a small "Jump to latest" pill appears.

**Team tab.** The same column and message style, read-only in this build. Every message is from the agent that produced it: avatar tile, name, role in quiet text, time, an optional "to Name" in quiet text, the body, and a mono task chip that opens the task. A filter row at the top with plain text toggles: All, Reviews, Decisions, Merges, Blockers. Day dividers. Older messages load on scroll; new ones arrive at the bottom without moving the reader. Parts of the list that are more than three screens away are kept as empty room of their height, so a list of any length stays light. Once the reader is back at the latest and more than 1,000 are held, the older ones are given back.

**Agent tab.** Header line: avatar, name, role, state, and in mono the model and harness. Then what it is doing now, then its messages across tasks, newest last, each with its task chip. There is no field to write in: the service has no call to write to one agent.

**Change tab** (a task's work, opened from Changes or from a task). Title, then a mono meta line: commit or "not merged", who wrote it, who reviewed it, `+n −n`. Sub-tabs as underlined text: `Conversation` (the task thread: what the agents said about this work, oldest first), `Diff` (file sections with path headers and counts, line numbers, add and remove rows, long files folded; tests as a second group), `Validation` (attempts as a table: kind, agent, model, outcome, reason, time, cost; a row expands to the full reason).

### Lists and results

Each is a tab, in whichever pane it was put: `Tasks` with the count of unfinished tasks, `Agents` with the count working, `Changes`, `Spend`, `Settings` of the workstream, and one for each opened task.

**Tasks.** A `Filter` menu (status, agent) and a search field. Then groups in this fixed order: Waiting on you, In review, In progress, To do, Done, Canceled. Empty groups are hidden. Done and Canceled start folded.

- Group header: a full-width subtle-fill row, 32px: chevron, status mark, label at weight 500, count in quiet text.
- Row, 36px: status mark, mono id in meta colour, title on one line, then quiet inline note when there is one ("Waiting for the validator", "Blocked by T1-04.2"), then at the right the agent tiles (at most two, then "+n"), a change mark when merged, and the age.
- Ten rows per group, then "Show n more".
- A `List | Board` toggle. Board is one column per group with compact cards.
- A click on a row opens the task, with the command key beside this pane. Arrow keys move, Enter opens.

**Task tab.** Title at 20px, the mono id beneath. Then property rows with quiet labels in a fixed left column: Status (mark and word, with the stage), Agent (tiles and names, opening the agent), Change (commit or "in progress", opening the change tab), Blocked by (task links), Cost and tries. Then the goal as plain text, the acceptance list, and the paths in mono. Then `Latest` : the last five thread messages with a link "Open conversation" to the change tab.

**Agents.** A search field. Groups: Waiting on you, Working, Idle, same headers as Tasks. Row: name, quiet role, latest activity in subtle text on the same line, a task chip, the age. A click opens the agent.

**Changes.** Groups: In review, Merged (newest first). Row: change mark, title, mono task id, who, age. Opens the change tab.

**Spend.** Today against the cap as a thin neutral bar that turns accent at 80% and red at 100%. Total. A table per role and model: attempts, accepted, tokens, cost. Wasted spend with one line of explanation.

**Settings** (this workstream): engine and state, repository and branch, the models per role as the engine reports them (read-only), the Orchestrator's model.

### Inbox

A tab, for all workstreams of the factory. Two sections.

- `Waiting on you`: one card per item. Advice first in one sentence, then the question, then options as buttons (the advised one primary), then "Answer in your own words". Each card names the workstream and links the task.
- `Decided without you`: the last 7 days of agent decisions by day. One line each: who, the summary, and on expand the reason and the task.
- "Nothing needs you." only when every workstream has answered. Until then, and when one cannot be reached, it says that instead.
- An answer can be a whole sentence: the button grows with it.

### App settings

A sheet, loaded when it is first opened. **Look**; **Keys** (two sets, every key can be changed, the ones of text cannot be given away); **Layouts**; **As a file**: look, keys, layouts and hidden parts as text to keep or to bring to another device, with nothing of a factory in it; **Factories** with their names; **This Mac**, in the desktop app only: messages, quiet hours, start at sign-in, the key from every program; **Devices**: an owner's list, a new token shown once, a phone paired with a code; **Record** (owner).

### States

One list for the whole app, `states.ts`: a task, an agent, a workstream, an attempt and a factory say how they are with the same marks and the same words. Working, Waiting on you, Stuck, Done, Paused, Not reachable, Not signed in, Blocked, To do, In progress, In review, Canceled, Idle.

Marks are small SVGs, drawn once: to do = empty ring; in progress = ring with the left half filled, amber; in review = ring with three quarters filled, green; done = check in a filled quiet circle; canceled = slashed ring; blocked = ring with a centre dot; waiting on you = solid accent dot. Working = three small squares pulsing in sequence (static with less motion). The shape says it too, not only the colour.

### Agent identity

Agents have human first names and a role. Their tile is generated: the initial on a neutral tile, with a hue taken from a small fixed set by seat, at low chroma so the page stays calm. The Orchestrator and each workstream use a symbol tile generated from the name. No photographs, no emoji, no external images.

## The box and the keys

- **One list of actions**, `actions.ts`, feeds the box, the menus, the keys, the settings and the menu of the desktop app. An action says who may do it and when it can be done, and what cannot be done is not offered.
- **The box** (`⌘K`) finds things of every factory and does things. The first letter can narrow it: `>` do, `!` waiting on you, `#` tasks, `@` agents, `+` changes, `~` conversations, `,` settings. The best hit stands first. A hit says what it is.
- **The box says what it did not search.** The app holds the names of things; messages, decisions and files are asked of the service. A factory that has not answered, cannot be reached, is not signed in to, or cannot search its texts is named below the list. No service can search its texts yet.
- **Keys**: `⌘N` new chat, `⌘T` new tab, `⌘W` close, `⌘⇧T` bring back, `⌘B` rail, `⌘I` Inbox, `⌘,` settings, `?` all keys, `⌥⌘` with an arrow goes to the pane there, `⌥⌘1` to `⌥⌘4` the ready layouts, `⌥⌘Z` puts the panes back. Other keys on Windows and Linux; browsers keep some of these for themselves, so each of those has a second one. A key that is held does its thing once, unless holding it means going on.
- After every action the focus is somewhere that makes sense, and never nowhere: `focus.ts`.
- A card with more about a thing comes when the pointer rests on it. It has no money in it, and does not lie over the hits of the box or the tab in front.

## Behaviour

- **First load** without a sign-in: a card to paste a token or to use a pairing code. A token in the address is taken out of it at once and tried before it is kept. When somebody else is signed in, the app asks first and names both. Signing out asks too, and says that tabs and panes go with it.
- **Several factories.** Each has its own door, sign-in, live stream, panes and kept words, and nothing of one reaches another. The list is set when the app is built (`VITE_FACTORIES`); there is no page to add one yet, and the desktop app shows the one of this Mac.
- **What comes in is checked** at one place, `check.ts`, answers and live events alike. A field of a wrong kind becomes empty, a text that is far too long is cut, a record without an id is left out and counted. A view that fails costs its own part and not the window.
- **Live**: one stream for each factory, taken up again with growing pauses. After a gap that the service cannot fill, everything on screen is read again. A late answer never writes over what a newer event brought. A factory that is not reachable shows the last that was heard and says so; it does not say "Running". A person it has not told us about yet is not called a viewer.
- **A stream that is refused** does not sign anybody out. Only an answer that the token is not valid does.
- **Several windows** share the sign-in, the look, the keys and the drafts, and each keeps its own panes. A window that signs out signs out all.
- **Kept on the device**, under `daychain.`: sign-in, panes, drafts, look, keys. One entry that cannot be read costs itself and nothing beside it. With storage full or refused, the app works until it is closed.
- Lists never reorder under the pointer or the keyboard focus.
- Ages are short ("now", "4m", "3h", "2d", "1w") with the exact time on hover.
- The address holds the place, `#/f/<factory>/w/<workstream>/c/<tab>`, so back, forward, reload and links keep it. Older links still work. A link to a workstream that is not there says so and leaves the panes alone.
- Nothing from an engine is drawn as HTML. Replies are Markdown without HTML; links open outside, and only http and https.
- Loading shows rows of the final height. Errors stand where they happened, in a sentence, with a way to try again.

## In the desktop app

The same pages, with `shell=1` in the address. `native-link.ts` is loaded there only and speaks the calls of `shell/ui/calls.ts`: the state of the factory and what waits, news, the items of the menu (from the list of actions), the number at the icon, opening a thing from a link, finding in the page, text size, saving a file, choices of this Mac. A press in the menu bar is asked of the factory like one in the page.

The service has to prove itself to the app before the page sends it anything, and again after each break (`proving` in `here.ts`). `factory.door` is that guarded way in, and every call to a factory has to go through it. Not used by a page yet: asking for a secret and choosing a file.

The rail has a row at its top for the window controls. That row and the headers of the panes move the window, except on their controls, and a double click there zooms it. They carry `data-tauri-drag-region`; `-webkit-app-region` does nothing in this shell.

## Kept light

`dev/measure.ts` runs the built app in a browser with sample data, 65 live events a second, and compares with `limits.json`: start, memory, frames, keys, 571 screens of old messages, and the size of what is loaded. The first script may be 640 KB and is at 635, so whatever is not needed at the start is loaded later, as the settings are.

## Not there yet

- Words stand in the views. `words.ts` begins a list of them, and there is no other language.
- Search in messages, decisions and files; a message to one agent; adding a project or a factory in the app; asking for a secret: each waits for a call of the service.

# What the owner sees and can do

This page describes the whole app, screen by screen: what stands there, what you can do, which words it uses, how it looks, and what each screen needs from the service. It is precise enough to build from.

**Status, 27 December 2026.** Built in `app/`; parts differ from this page, and some screens have only been tried with test data. Before that it was drawn as a working draft with invented people and work: 146 states, dark and light, at 1440×900, 3440×1400, 900×700 and 390×844.

**Which page counts.** This page replaces *Layout*, *Behaviour* and the sizes in [app-design.md](app-design.md), and keeps its colours, surfaces, type family and motion. For everything else the page of the subject counts: [desktop-client.md](desktop-client.md) for connections, [live.md](live.md) for going live, [extend.md](extend.md) for vault, connections and plugins, and [api.md](api.md) for operations and rights. Section 10 lists every point where they do not agree.

**How to read it**

- `questions.list` is an operation of the catalogue in `api/operations/`. *Today* means that the service answers it now. *Waits* means that it is in the catalogue and not built, with the name of what is missing from `api/operations/needs.ts`.
- What was seen, what was measured and what is a guess is marked in section 11.

| Section | |
|---|---|
| [1](#1-the-idea) | The idea |
| [2](#2-words) | Words |
| [3](#3-form) | Form: sizes, type, colour, marks, faces, movement |
| [4](#4-the-frame) | The frame: column, top bar, panes, box, keys, phone |
| [5](#5-screens) | Screens |
| [6](#6-the-parts-that-return) | The parts that return: question, answer, your yes, trouble, writing |
| [7](#7-improvements-and-github) | Improvements and GitHub |
| [8](#8-messages) | Messages: the rules behind the screens, with `docs/messages.md` |
| [9](#9-everything-is-reachable) | Where each operation has its place |
| [10](#10-where-pages-do-not-agree) | Where pages do not agree |
| [11](#11-how-sure-this-is) | How sure this is |
| [12](#12-for-the-owner) | Questions for the owner |

## 1. The idea

Daychain is a team that works for you. You say what should be true for your customers. The team writes down when it is finished, makes it, tries it, and shows proof. You decide what is yours to decide.

Three layers, one app:

1. **Clear at first sight.** *Home* says in one sentence what waits for you, and shows the first question ready to answer. Someone who does not program needs nothing else.
2. **One step deeper.** A goal is a room: the talk at the left, what comes of it at the right. From there you open a colleague at work, a change, the product itself.
3. **The full tool.** Panes that split and move, a terminal and files of an agent's computer, notes on lines of code, every setting, every operation. Nothing of it stands in the way, and nothing is missing: *Find or do anything* leads to all of it.

**Nine rules**

1. **A question stands in full once on a screen.** Everywhere else it is one line that leads there.
2. **One number.** It stands at *Home* and counts what waits for you, over all factories. The icon and the menu bar show the same number. Nothing else counts for you.
3. **No money in view.** It has one page, *Limits and use*. It comes to you by itself only when 80 percent of a limit is used, when a goal does not fit, when work stopped because of a limit, or when a colleague asks for more. A price that is not known reads *unknown*.
4. **Proof before words.** *Done means* is a list of promises, each with what was seen. A summary by an agent is never proof.
5. **People decide what, not how.** Only money, law, promises to customers, data, protection, going live and direction reach you. A question about engineering does not. The rest is under *Decided without you*, with *Undo* where that is possible.
6. **An empty list and a list that could not be loaded never look the same.** "Nothing waits for you" is said only when it is known.
7. **Nothing waits in a queue on your device.** While a factory does not answer, you can read and write, but not answer or send.
8. **Nothing is a picture of a function.** What does not work yet is not there, or says that it comes later.
9. **Words from an agent, a page or another service are text.** They never become a button, an order, or the app's own words.

## 2. Words

The app's own texts use the left column. Ids, models, file names and short codes stand under *For who wants to know more*, never in a title.

| Say | For | Not |
|---|---|---|
| Factory | one running Daychain with its own people, limits and record | workspace, engine |
| Project | what a factory works on | workstream |
| Goal | what should be true at the end | mission, order |
| Wish | your own words, before they are a goal | prompt |
| Done means | the list of promises you agreed with | contract, assertions |
| Point | one line of that list | assertion |
| Proven, Not right, Not proven | how a point stands | pass, fail, unproven |
| Proof | what was seen, and where | evidence, artifact |
| Task | one piece of the plan | ticket |
| Try | one run of an agent at a task | attempt |
| Change | what was made for one task | diff, patch, pull request |
| Sent back | a reader found something | refused, rejected |
| In the project | accepted and part of it | merged |
| Test copy | the product, running, only for you | preview, staging |
| Live | what your customers have | deployed |
| Go back | the version before is live again | roll back |
| Colleague; Quin, Mara … | an agent of the factory, by name | worker, seat |
| Outside agent; Guest | an agent of somebody else, working here within limits | MCP client |
| Waits for you | only you can answer | blocked, pending |
| Does not answer | no line to a factory | unreachable |
| Improvement | something that should be better | issue, ticket |
| Connection | another service that the team may use | integration, connector |
| Vault | where keys and passwords are | secrets store |
| Limit | what may be used at most | budget, cap |

- Short sentences with a verb. The person first: "Customers can pick another time", not "Implement rescheduling".
- A button says what happens: **Answer: until 24 hours before**, **Put it live tonight at 20:00**. Never *OK*, *Submit* or *Confirm*. Three dots at the end mean that one more window follows.
- Times are of your own place and clock: 10:32, *yesterday*, *Thursday 17 December*. The exact time is in the hint.
- The foreman's first name is the name for the Orchestrator in every sentence. In the sample it is Quin. The names come from the factory's files.
- No emoji, no exclamation marks, no "please", no "oops".

## 3. Form

Everything here is a value in `app/src/styles/tokens.css`. A test holds that no other style file has a colour or a size of its own, hairlines apart. The new values are the last block of the draft's `css/tokens.css`.

### Sizes

| What | Value |
|---|---|
| Text of a list, a pane, a setting | 13/20 (`--t-body`) |
| Text to read: talk, a description, a message | 14/21 (`--t-read`), at most 46rem wide (`--w-text`, new) |
| Small: time, second line in a chip | 12/16 (`--t-small`) |
| The question that waits for you, and nothing else | 17/24, weight 600 (`--t-ask`, `--l-ask`, new) |
| Title of a page | 24/32, weight 600 (`--t-big`) |
| Title of a goal in the room's header | 20/26, weight 600 |
| Heading in a page | 13/20, weight 600 |
| Code | JetBrains Mono 12/16 |
| Weights | 400 text, 500 names and buttons, 600 titles. `tokens.css` allows only 400 and 500 today: 600 is new |
| Rows | 32 in the column, 36 in a pane, 44 on the phone |
| Controls | 28 high, fields 32. Every target at least 24×24, on the phone 40×40, also when the drawing is smaller |
| Corners | pane 12, card 12, field to write in 14, control 8, chip 6 |
| Room | steps of 2, 4, 6, 8, 10, 12, 16, 20, 24, 32, 40. Between sections 32 |

All sizes are in rem. The person picks 90, 100, 112, 125, 150 or 200 percent, and the widths at which the layout changes grow along. So at 200 percent a window of 1440 behaves like one of 720. Three densities change only the heights of rows and controls.

### Colour

- The surfaces, texts, lines and states of `tokens.css` stay as they are.
- **Lime is for you.** The mark of what waits for you, and the button that sends your answer. Nothing else: not a selected tab, not a link, not a link to more, not the number at Home (that one is ink on paper).
- **The main button of a page that asks nothing** is ink turned around: `--solid`, `--solid-hover`, `--on-solid` (new). At most one on a page.
- **Never only colour.** Each state has its own shape and its own word.
- Contrast: text 4.5 to 1, marks and edges of fields 3 to 1, in dark and light. *Strong* is the third look, with full contrast and a line around everything.

### Marks

One list for the whole app, in `app/src/states.ts`. 14 by 14.

| Word | Shape | Colour | Means |
|---|---|---|---|
| Working | three small squares, moving | text | an agent is at it now |
| Waits for you | full dot | lime | it goes on when you have answered |
| Stuck | triangle | amber | the factory looks for another way by itself |
| Not right (new) | ring with a cross | red | tried, and it does not hold; somebody repairs it |
| Being made | half ring | text | somebody has it |
| Being tried | three quarters of a ring | text | made, and somebody else tries it |
| Done | full circle with a check | green | finished and proven |
| Watched (new) | eye | text | proven, and the factory looks whether it comes back |
| Waits its turn | ring with a dot | quiet | other work comes first |
| Not started | ring | quiet | |
| Paused | ring with two bars | quiet | nothing new starts |
| Put aside | ring with a line | quiet | it will not be done |
| Does not answer | dashed ring with a cross | red | you see what was last heard |
| Not signed in | lock | quiet | |

A goal with an open question is *Waits for you*, also while others work in it. The mark is the same at the goal in the column, in *Work*, in the talk and at Home.

### Faces

An agent is a flat shape in one calm colour with two eyes, so that you know who speaks without reading the name. Five shapes, eight hues of the same lightness and strength; the place in the team gives both. Eyes are open while the agent works and closed while it is free. Below 24 px there are no eyes, only shape and colour. A person is a circle with an initial. An outside agent has a dashed edge. No gradients, no shadows, no pictures of people.

### Lines, cards, movement

- A pane is a flat surface on the canvas. The pane you are in has an edge one step stronger.
- Between rows of a list only room. A line stands only in a table of points or numbers. No line behind a heading. No card inside a card.
- A card is for something that is a thing: a question, a result you can try, a change.
- Things appear and go within 120 ms, panes and menus move in 180 ms, with the one curve of `tokens.css`. Only a running agent keeps moving. With *less motion*, nothing moves at all.
- Nothing that you did not touch jumps. A new message does not move what you read; a chip *2 new* leads to it. An answer stays where the question was, at the same height, until you go on.

## 4. The frame

```
┌ column ───────────┬ top bar ─────────────────────────────────────────────────────┐
│ N Northpier  ⌄    │ ▯ ← →          Find or do anything  ⌘K        4 at work  Arrange│
│ Home            4 ├ header of the room ──────────────────────────────────────────┤
│ Work              │ • Customers can move their own appointment            pin  …  │
│ Live              ├ pane ─────────────────────┬ pane ────────────────────────────┤
│ Improvements      │ Talk                  + … │ Result  Plan  Changes  Team  + …  │
│ Goals           + │                           │                                   │
│  • Customers can… │ Quin  One thing is yours, │ [pictures of the product]         │
│  • A bill for…    │       all the rest goes on│ Try it   Something is not right   │
│  ▲ A copy of…     │ ┌ question ─────────────┐ │ Done means       3 of 6 proven    │
│ Messages        + │ │                       │ │ ✓ A customer sees the appointment │
│  # everyone       │ └───────────────────────┘ │ …                                 │
│  Quin             │ ┌ Say something ────────┐ │                                   │
│ E Eva   ⚑  ⚙     │ └───────────────────────┘ │                                   │
└───────────────────┴───────────────────────────┴───────────────────────────────────┘
```

### The column, 14.5rem

1. **The factory you are in**: name, and where it runs. A press shows all of them, each with its state in words, *How this factory works*, *All factories*, *Add a factory*.
2. **Home** with the number, **Work**, **Live**, **Improvements**.
3. **Goals**: at most seven, those that wait for you first, then the last that changed. Pinned ones stay on top. *All goals* leads to *Work*. `+` starts a wish.
4. **Messages**: channels, colleagues and people you talked with last, *2 new* in words. *All messages*.
5. **You**: your name (what you said, who you are, sign out), the flag *Report a problem with Daychain*, settings.

*Goals* and *Messages* fold. The column can be hidden (`⌘B`) and made wider. With many goals a search field appears above them.

### The top bar

Hide the column, back, forward; the box in the middle; at the right **4 at work** (opens *Follow*) and **Arrange**. The bar moves the window in the desktop app.

Below it, at most one line about the whole window: a factory does not answer, the vault is locked, a model is signed out, the computer has too little memory, the live product is broken. It has one button and can be closed. It does not stand on the page that it leads to.

### Panes

The parts exist in `app/src/bench/`: a tree of panes, tabs that are dragged, layouts, an undo. They stay. What changes is what stands in them at the start.

| Width of the window | Home | A goal |
|---|---|---|
| under 45rem (720) | phone, see below | *Result* and *Talk* as two parts of one page |
| 45 to 68.75rem (1100) | a column of icons, 3.5rem, and one pane | one pane, *Result* first |
| to 112.5rem (1800) | one pane | *Talk* 0.84, *Result* with *Plan*, *Changes*, *Team* 1.16 |
| to 162.5rem (2600) | *Home*, *Work* | *Plan*, *Talk*, *Result* |
| above | *Home*, *Work*, *Result* of the goal of the first question, the colleague in it | *Plan*, *Talk*, *Result*, the colleague at work with its screen |

- Any page can be a tab beside another. `⌘↩` in the box and *Open beside* in every menu do it.
- Split (`⌘D`, `⌘⇧D`), alone or all (`⌘⇧↩`), close (`⌘⇧X`), bring back (`⌘⇧Z`), the same room for all (`⌘⌥E`), drag a tab to a side, drag an edge, arrow keys on an edge.
- The app remembers an arrangement for each goal and each page, with tabs, drafts and places in lists, also after a crash. *As it was in the beginning* puts it back. An arrangement of your own can be kept with a name.
- **Arrange** offers four: *Talk*, *Follow* (up to four colleagues at work side by side), *Review* (changes, the open one, and the talk when there is room), *Wide* (plan, talk, result, a colleague). `⌘⌥1` to `⌘⌥4`.
- Making the window smaller loses no pane: what has no room becomes a tab, and comes back.
- In the desktop app a tab can become a window of its own (`window_open` in `shell/ui/calls.ts`).

### Find or do anything

`⌘K`. One field over all factories. Empty: what waits for you, a few things to do, lately opened. With words: *Do*, *Goals*, *Colleagues*, *Messages*, *Settings*, *Improvements*, and always last *Ask Quin: "…"*. At the right a look inside what is chosen.

- It finds by the words people use: "cost" and "money" lead to *Limits and use*, "undo" to *Take something back*, "bigger letters" to *Look*. The words stand with the action (`find`), not in a list of their own.
- `>` shows **every operation** of the factory, by subject. Each opens a small form made from its entry in the catalogue, with who may do it, whether other agents may, how to take it back, and the same thing as a command and as an agent's tool. What is not built says so and has no button.
- `search.all` searches the whole factory; it was built on the day of this page. For a factory that cannot do it, the box searches what the app has loaded and says so: "Only in what is open here".

### Keys

- Every action has one entry in `app/src/actions.ts` with name, sentence, keys, who may, and its operation. Menus, box, keys and the page *Keyboard* read that list. All keys can be changed; a clash is shown.
- `F6` and `⇧F6` go from part to part: column, top bar, each pane. The first `Tab` offers *Go to the content*. In a list the arrows move and `↩` opens. A menu and a window keep the focus and give it back.
- A question: `1` to `3` choose, `↩` sends. Dangerous things have no key: they need a press in a window of the system.
- Hints for keys on buttons are off until you turn them on in *Look*. They always stand in the menus.
- In a browser `⌘W`, `⌘N`, `⌘T`, `⌘⇧N`, `⌘⇧R`, `⌘⇧A` and `⌘1` to `⌘9` belong to the browser. There the app must offer others and show those. Not solved in the draft.

### The phone

Five places at the bottom: **Home** with the number, **Goals**, **Messages**, **Live**, **More** (improvements, team, what I said, the factory, factories, settings, report). The header has the factory or the title of what is open, a way back, and the search.

- The answer button of the first question is on the first screen, and one tap answers.
- The field to write in is one line until you touch it.
- Lines of code are there behind *Line by line*. Panes, splitting and a terminal to type in are not; an agent's output can be read.
- Pointing at the product works with the thumb. The note comes from the bottom, with the place still in view.

## 5. Screens

The draft has a picture of each, dark and light, named by these numbers. `overview.html` in the folder of the draft shows them by group, and today's app beside them. The draft is not part of the project.

| Screen | Pictures | Smaller, wider, phone |
|---|---|---|
| 5.1 Home, 5.2 For you | `01` to `07` | `s-home`, `w-home`, `p-home`, `p-foryou` |
| 5.3 A goal, 5.4 A wish | `10` to `18` | `s-goal`, `s-talk`, `w-goal`, `p-goal`, `p-talk`, `p-wish` |
| 5.5 Try it, 5.6 Going live, 5.15 New version | `20` to `28` | `p-try`, `p-point`, `p-golive`, `p-live` |
| 5.8 A colleague, Follow, Team | `30` to `35` | `s-agent`, `w-follow`, `p-agent` |
| 5.9 A change, 5.7 Work, 5.10 Messages | `40` to `48` | `s-change`, `w-review`, `w-work`, `p-change`, `p-messages` |
| 5.11 Improvements, 5.12 The factory | `50` to `59` | `p-imps` |
| 5.13 Settings | `6a` to `6r`, `70` to `75` | `s-settings`, `w-settings`, `p-settings` |
| The box, 5.14 Report, menus, news, tour | `80` to `89` | `s-box`, `p-box` |
| 5.16 First start | `90` to `94` | `p-start-team` |
| Loading, empty, error, away | `a-` | `p-away` |
| Trouble | `b-trouble-` | |
| Hover, focus | `c-` | |
| Many things, large text, strong, close rows | `d-` | |

### 5.1 Home

*What needs me, and what is new?* First screen, over all factories.

From top to bottom:

1. **One sentence**, 24/32: "Four things wait for you", "One thing waits for you", "Nothing waits for you".
2. **Since you last looked**, with the time: "Since yesterday, 18:20: one goal went live and nine promises were proven." At most two facts. Without news: "Nothing new since 10:20."
3. **The first question in full** (section 6). Below it the others, one line each: title, factory, why, since when. A press opens one in its place and folds the first.
4. **You can try**: at most two results with a picture of the product. *Test copy* or *Live* is said.
5. **On its way**: the goals that move, one sentence each, "3 of 6 proven", the faces of who works. Then what only waits its turn.
6. **Does not go well**: a factory that does not answer, a goal that is stuck and what the factory does about it. Only when there is something.
7. The field **What do you want to make better?** stays at the bottom. It says who reads it and for which factory; that can be changed.

| State | What stands there |
|---|---|
| Loading | the shapes of sentence, card and three rows, at their final height, after 150 ms |
| No factory, no project | first start (5.16) |
| Nothing yet | "Nothing here yet. Say what you want to make better, in your own words." and three examples to press |
| Nothing waits | the sentence, one line in green, then *You can try* and the rest |
| The list cannot be loaded | the trouble card in three parts. No number in the column, and never "Nothing waits" |
| Away | the line under the top bar; everything readable; the answer button off, with the reason |

**From the service.** Today: `factory.status` (what waits, projects, trouble, finished), `projects.status`, `questions.list`, `asks.list`, `proposals.list`, `goals.list`, `agents.list`, `trouble.list`, `me.looked`, `me.look`, `events.stream`. Missing: `questions.list` has no field for what goes on meanwhile (`goes`) and none for why it is yours in plain words; the app makes the second from `class`. *You can try* waits for `products.open` (`engine.try-it`); until then it shows the picture of the proof.

### 5.2 For you

*Everything that was asked, answered, said and decided.* From Home, the box, or your name.

- **Waits for you**: list at the left, the open question at the right.
- **Answered**: question, your answer in bold, how far it got, *Take back* while that is possible. "You can take an answer back until it is in the project. After that you say what should be different, and it becomes new work."
- **What I said**: every wish, note, report and message with a request, and what became of it.
- **Decided without you**: who, what, why in one sentence, *Undo* where there is one.

**From the service.** Today: `questions.list` with `state`, `decisions.list`, `goals.list`, `asks.list`, `signals.list`. The engine gives every question with who answered it and how far that got, also when the answer was given somewhere else. `changes.undo`, `questions.correct`, `questions.withdraw`.

### 5.3 A goal

*A room with everybody who works on one thing.* The header has the mark, the title, pin, and a menu: pause, give it more room, show it to somebody, copy a link, stop it.

**Talk.** Your wish stands first, word for word. Then what people and colleagues say about this goal. Cards stand between the words: a result with its points as marks and *Try it*; a change in one sentence; a question; the plan, folded. An answer to a message opens beside it. Colleagues write in their own words; steps of an engine are folded to one line. The field names who answers: Quin when you name nobody, or whoever you name. Colleagues read only what is for them.

**Result**, open at the start:

1. Up to three pictures of the product as it is now, and one sentence.
2. **Try it** (only when something can be tried) and **Something is not right**.
3. **Done means**: every point with its mark and how it was seen: "Tried in a browser, and 14 tests". A press shows what was done, by whom, when, and the pictures, recordings and output. A point that waits for you leads to the question.
4. **What comes next**, in up to three sentences.
5. **Before and now**, in two columns.
6. **Also noticed**: what is not part of this goal. It is already in the improvements.
7. **What was asked**, your words, with *Say what should be different*.

**Plan**: *Now*, *Waits*, *After that*, *Done*. Each task names the points it is for and why it waits. *Pause this goal*, *Add something to the plan*, drag to change the order. **Changes** (5.9). **Team**: who works in this goal, and at what.

**Agreeing.** Before any work a goal has one question: *Is this what you mean?* It has 4 to 40 points, and they are fields. You change, add and take away, then **Agree and start**. The list stands under *Result*; in the talk it is one line, "5 points to agree with". "Nothing is made before you agree."

**Stuck** is not a question. The page says what the team does and when it changes its way: "Yusuf finds the cause, or asks a stronger model at 11:30. You do not have to do anything."

**From the service.** Today: `goals.get`, `tasks.why`, `contracts.get`, `validations.list`, `proof.list`, `proof.get`, `plans.get`, `plans.approve`, `plans.reject`, `tasks.list`, `tasks.get`, `tasks.create`, `tasks.move`, `messages.list`, `findings.list`, `changes.list`, `agents.list`, `goals.cancel`, `contracts.propose`, `contracts.agree`, `goals.change`, `goals.pause`, `goals.resume`, `goals.finish`, `shares.create`, `messages.post`. Waits: `products.open`, `products.remark` (`engine.try-it`).

- *Agree and start* is `plans.approve` with the `seen` of `plans.get`. Who changes a point sends the whole list with `contracts.propose`, and it counts with `contracts.agree` over the digest that was shown. That also works later, while the goal is being built: what changed is made again, and the rest goes on.
- Nothing gives *Before and now*, *What comes next* and the one sentence of a result as fields. `goals.get` gives `words`. The foreman should write the three as part of the plan and of each check: `before`, `now`, `next`.
- The service's built-in example has no goals: `goals.list` answers "not possible" for it. A sample with goals is part of the work.

### 5.4 A wish

You write in the field at Home, in a goal, or from the box. Any words are enough.

1. At once there is a goal, first in the column, with your words in its talk. Nothing is lost if you close the window in that moment.
2. Quin says how he read it and writes the points. If he cannot tell what you mean, he asks **one** question with two or three answers instead of guessing.
3. You agree. Work starts. Until there is something to try, no button offers it.

The field takes pictures and files. A wish that is about an existing goal is offered to that goal; a question gets an answer and does not become a goal.

**From the service.** Today: `goals.create`, `chats.create`, `chats.send`, `files.send`, `proposals.confirm`. A wish goes to `goals.create` with your words in `text`. Whether it is a goal, a question or belongs to another goal is judged by the foreman through a chat and a proposal; the present app cuts a wish to an idea of 600 letters, which has to end.

### 5.5 Try it, and Something is not right

The product as it is in this goal, running, in a tab beside the talk. "Use it like a customer. Nobody else sees it, and no mail goes out." At the side what to look for: the points. Size of a phone, a tablet or the pane; start again; the bar says which copy this is and from when.

**Something is not right** turns the pointer into a pin. You press the place and write what you see and what you expected. They get your words, a picture of the place and the steps that led there, nothing else. The pin stays with its number: *Sent*, *Theo has it*, *Look again*.

- The product is hostile until proven otherwise. It opens at an origin of its own, in a frame without rights, or in a window of the native layer that has no access to the app. It never gets a sign-in.
- If there is not enough memory, it says so and offers the pictures instead.
- Without a running copy, the same button works on a picture of the proof.

**From the service.** Waits: `products.open`, `products.close`, `products.remark` (`engine.try-it`). Today, for the picture: `proof.get`, and `tasks.create` or `chats.send` for the note.

### 5.6 Going live, and Live

**Going live** is a page of the goal: *New for customers*, *Goes to*, *Proven*, *Not proven*, *Could go wrong*, *Your data*, *Going back*, with a picture. Then *When*: now, tonight, or a moment you choose; and the switch *Go back by itself if it fails in the first 30 minutes*, off at first. **Put it live tonight at 20:00…** opens a window of the system (section 6).

Code writes *Proven*, *Not proven*, *Your data* and *Going back*. A model writes only *New for customers*. What is not proven is always named.

**Live** has what your customers have now: a picture, version, since when, who said yes, *Open the website*. The first 14 days in four plain lines (booking works, the page opens, mistakes, mails). What waits to go live. The versions before, each with *Go back to this*.

When something breaks, it stands first, in three parts, with **Go back to version 13…** as the only strong button, and the number at Home goes up by one.

**From the service.** Waits: `releases.list`, `releases.prepare`, `releases.go_live`, `releases.watch`, `releases.roll_back` (`engine.release`; the parts are in `live/src/`, and nothing in the engine calls them). Until then *Live* shows one page: which branch the finished work is on, `projects.result` to fetch it, and that Daychain does not put it live yet.

### 5.7 Work

Every goal of every factory. By state, by factory, or one list; filter by state and factory; sort. States in the order *Waits for you*, *Stuck*, *Working*, *Not started*, *Finished*. A row has mark, title, one sentence, "3 of 6 proven", the factory and the faces. Several can be chosen: pause, put first, show.

A project whose engine has tasks and no goals (the host engine of an earlier project) shows its tasks here in the same rows. For developers *Tasks* is a tab with all of them, as the present app has it.

**From the service.** Today: `projects.list`, `goals.list`, `tasks.list`, `tasks.move`, `tasks.retry`, `tasks.cancel`, `work.pause`, `work.resume`, `goals.move`, `goals.pause`.

### 5.8 A colleague at work

Name, face, what it does, and one sentence about now: "Writes the mail that tells a customer the new time. Since 10:18, for *Customers can move their own appointment*."

- At the left the story: one line per step with time and mark, the last with its own words. A press shows what was done and what came out.
- At the right its computer: **Screen**, **Terminal**, **Files**, **Change so far**, and *live* while it is.
- The field: "Say something to Mara. Mara reads it at the next step." The answer comes in her own words. If her step takes long, a short session answers in her name from the record, and says so.
- *Wait after this step*, **Take over** (the agent waits, you work in its computer, you give it back with a sentence; what you changed is marked as yours and checked like any other work), *Stop, with a reason*, *Let somebody else do it*.
- *For who wants to know more*: model, program, which rules and skills it got, tokens.

**Follow** shows up to four at once, each with one sentence, its screen or terminal, and a field of one line. **Team** lists who is at work, who is free, the people, and the guests with what they did today. *Factory, Steps* says who may do what.

**From the service.** Today: `agents.list`, `agents.get`, `agents.message`, `agents.stop`, `attempts.list`, `attempts.get`, `attempts.brief`, `messages.list`, `programs.list`, `people.list`. That gives name, sentence, steps with their results after the fact, message and stop. Waits: `agents.watch` (`engine.live`), `agents.screen`, `agents.terminal`, `agents.files`, `agents.browser` (`engine.screen`), `agents.take_over`, `agents.give_back` (`engine.takeover`), `attempts.story` (`engine.transcript`).

### 5.9 A change

1. **What is different, in words**: up to three sentences about what people notice. "Nothing changes for somebody who is alone."
2. **Who looked at it**: checks, the reader, the one who tried it, each with mark and time.
3. **In words** or **Line by line**: files with a tick for *seen*, one column or old beside new, more lines around, long files in parts, colours by meaning and with signs.
4. Press the number of a line and write. Notes collect. One bar at the bottom: **Send 3 notes to Theo**. Each note then says *Sent*, *Theo read it and is at it*, *Done, look*, or his objection.
5. **Since my notes** shows only what is new.
6. *Undo this change* makes new work that takes it back.

Your reading holds nothing up, unless a rule says that a person looks first.

**From the service.** Today: `changes.list`, `changes.get`, `changes.diff`, `attempts.compare`, `changes.approve`, `merges.approve`, `comments.list`, `comments.add`, `comments.settle`, `validations.run`, `changes.send_back` (open notes go along to the maker), `changes.undo`, `findings.settle`, `checks.run`. Waits: `changes.explain` (`engine.publish`).

### 5.10 Messages

Channels (*everyone* for everybody in a project, and your own), *checks*, where you read what colleagues say to each other in the tasks, one talk with each colleague and each person, answers beside the message. A goal's talk is not repeated here; it is at the goal. See section 8.

### 5.11 Improvements

*What gets better, in which order, and did it help?* Title "Improvements of Northpier Booking", one sentence of sum, and one line about Daychain itself: "2 of your 3 reports are fixed. Look". Filters: *All*, *Not right*, *Wishes*, *Mine*, *On GitHub*, *How we work*. Groups: *Being repaired*, *Next*, *New*, *Watched*, *Better*, *Put aside*. Section 7 has everything else.

### 5.12 The factory, and all factories

**The factory**: what it is for, **Pause everything** (tasks under way finish; nothing new starts), and four parts.

- **Steps**: your wish, the list, make, tests, read, try, sign, your yes. A press shows who does it, with which model, what it may do and what it gets.
- **Skills**: what the team knows how to do, from Daychain, from you or made by itself; how often each was used; on or off.
- **Made by itself**: what the factory made because it missed the same thing three times, whether it helps, and how such a thing goes in and out ([extend.md](extend.md), 4).
- **Your rules**: what you once said and what holds from then on. *What should be different?* takes your words, shows the rule that comes of it, tries it on two finished tasks, and shows both results side by side: **Use it** or *Never mind*.

**All factories**: name, what it does, where it runs, its state in words. *Add a factory*: on this Mac, on a server over SSH, or with a link. One step per screen, each step says what was found. When the key of a server is not known, it shows the key to compare, and does nothing before you say yes.

**From the service.** Today: `factory.status`, `factory.about`, `factory.settings`, `work.pause`, `work.resume`, `parts.list`, `parts.get`, `rules.list`, `routing.get`, `skills.used`, `memory.find`, `memory.write`, `memory.retire`, `approvals.give`, `factories.list`, `factories.add`, `factories.remove`, `parts.create`, `parts.change`, `parts.remove`, `routing.set`, `history.list`, `history.back`, `wishes.list`. Adding over SSH is written in `shell/connect/`. Waits: `parts.test`, `model`-trials (`engine.trial`).

### 5.13 Settings

A list of pages at the left with *Find a setting* on top, one page at the right. Every setting is the same row: name, one sentence on what a change does, the value as a control, and where it comes from: "As it came with Daychain", "From your organization", "You, 3 December". *Put back* names the value below. A locked one says who locked it. Weaker protection asks in a window of the system, with **Keep it as it is** as the main button and what was seen in your own work. The entries come from `extend/settings.ts`; the app has no list of its own.

| Page | What stands on it | Today | Waits |
|---|---|---|---|
| **Factory** | | | |
| Limits and use | used today and this month against the limit, where it went by goal, limits per day, goal and agent | `limits.get`, `limits.set`, `limits.give`, `spending.get`, `spending.export` | `spending.split`, `spending.forecast` |
| Models | sign-ins and keys with *Try it*, who uses what | `providers.list`, `providers.test`, `accounts.list`, `accounts.sign_in`, `models.list`, `routing.get`, `providers.add`, `routing.set` | `models.try` |
| Team | names, tone, how many at once | `settings.list`, `settings.set`, `parts.create`, `factory.rename` | |
| Protection | what stays yours (cannot be changed), what may be changed, what gets weaker | `settings.list`, `settings.set`, `settings.reset`, `autonomy.set`, `approvals.give` | |
| Project | folder, what Daychain found, how it is prepared and checked | `projects.get`, `projects.found`, `projects.setup`, `projects.readiness`, `projects.rename`, `projects.archive` | |
| Connections | each service with what it may do, one switch per thing, its log; add, try, take away; plugins from an address, looked at in a sealed copy first | `records.outside` | `connectors.*`, `plugins.*` |
| Vault | name, who uses it, last used, end. Never a value | | `secrets.*` |
| Automations | what starts by itself, when next, what it may use, the last runs | | `automations.*` |
| GitHub | two switches, a preview of every text (section 7) | | `issues.*`, `publishing.connect` |
| **People** | | | |
| People | who, role, devices; a table of who may say yes to what; invite; connect a phone | `people.list`, `people.change_role`, `people.remove`, `people.assign`, `invites.create`, `devices.list`, `devices.sign_out` | |
| Outside agents | each with its person, what it may do, limits, end, what it did; *Shut out*; *Let another agent in* | `programs.list`, `programs.create`, `programs.change`, `programs.give`, `programs.stop`, `programs.start`, `asks.list`, `calls.read` | |
| **This app** | on this device only | | |
| Look | colours, size of text, room between rows, motion, keys on buttons | app only | |
| Alerts | three kinds, together or at once, quiet hours, where to | `notices.settings`, `notices.change`, `notices.mute` | |
| Keyboard | every action with its keys, change and put back | app only | |
| **This computer** | | | |
| This computer | version, new version beside yours, copy for safety, memory, *Something is wrong* | `factory.about`, `factory.doctor`, `trouble.list`, `logs.read`, `updates.*`, `backups.*` | `computers.list` |
| What leaves this computer | each address: what, to whom, how much, who allowed it, what was refused | `records.outside` | |
| Record | who did what, who said yes; search; take it with you | `records.list`, `records.export` | `records.commands` |
| Organization | signing in with the company, rules for all factories, how long things are kept | `imports.list`, `imports.add` | company sign-in is in no catalogue yet |

### 5.14 Report, news, tour

**Report a problem with Daychain** (the flag, on every page). Your words, a picture of the page that you see first and can cover in parts, and two lists: *Goes along* (your words and the picture, the version, which page) and *Never goes along* (your code, names of customers, keys, what you wrote elsewhere). Where it goes is said: to a Daychain factory you are connected to, or as a text that you send yourself. You find it again under *What I said*.

**What is new**: at most four lines after an update, never a window that covers work. **Show me around**: six cards beside the things they explain.

**From the service.** Today: `factory.report` makes the text and sends nothing; `problem_facts` in `shell/ui/calls.ts` gives the app's own lines; `signals.report` with `about: daychain` keeps a report in the project where this factory collects them. Missing: the way from there to the factory of Daychain itself.

### 5.15 A new version of Daychain

The Daychain factory offers its new version like any result: yours and the new one beside each other, page by page, with what you and others reported. **Use version 0.5…** or *Keep my version*. The old one is kept for 7 days. Work goes on during the change.

**From the service.** Today: `updates.check`, `updates.install`, `updates.go_back`, with a copy before it and the old version back by itself when the new one does not answer. Going back is possible for a week. Missing: a release key and an address from the owner. Until then `updates.check` says that it has none. Two versions beside each other are in no part yet.

### 5.16 First start

"A team that works for you." **Set it up, about four minutes**, *Look around with an example first*, or *I have a link or a code from somebody*.

1. **Your models**: what was found on this computer, already signed in. Who makes and who reads, never the same one if there are two. At most how much in a day.
2. **Your project**: a folder, an empty one, or a repository. It only reads, and says what it found: what it is, whether it starts, its checks, what it needs, what it leaves alone. Then the protected settings with your yes.
3. **Your team**: the faces and what each does. "Nobody signs their own work."
4. **Your first wish**, or *Later. Show me the app*.

The example is a whole factory with goals, marked *Example* on every page, that ends when you close it.

**From the service.** Today: `models.list`, `providers.list`, `providers.test`, `accounts.sign_in`, `projects.create`, `projects.found`, `projects.setup`, `projects.readiness`, `approvals.get`, `approvals.give`, `limits.set`, `parts.list`, `goals.create`. The example exists (`"demo": true` in the settings file of the service) without goals and only when the service starts.

## 6. The parts that return

### A question

One component for every place. In this order:

1. The goal it belongs to, as a link; the factory, if it is another one.
2. The question, 17/24, in words of your customers.
3. Why it is yours, one or two sentences. An outside agent that asked is named, with its person.
4. Two to four answers, each with what follows. One can be *Advised*. The first letter in front is its key. The last is **Something else**, with a field.
5. The button repeats what you chose: **Answer: until 24 hours before**. Right of it *Ask Quin*.
6. What goes on meanwhile, and what happens then: "Everything else in this goal goes on."
7. *For who wants to know more*.

There are four forms: choose, agree with a list, go live, a new version. A question of a kind that the app does not know shows its text and "Update the app to decide this", without a button.

A question that is about engineering is not shown as a decision, whatever it calls itself. When no rule fits, it is shown under *direction* with one line that says why.

### What became of your answer

The answer stays where the question was: *You answered*, your choice in bold, three steps, *Take it back*, *Next question, 3 left*.

| Step | Means | From |
|---|---|---|
| Saved here | the factory's service wrote it down | `answered.state` = `saved` |
| The factory has it | the engine took it | `received` |
| Work goes on | the work that waited has started | `continued` |

If the question changed while you read it, nothing is sent: the new text is shown with "This changed while you read it". If the line breaks in that moment, the app asks what became of it by the number of the call (`calls.get`) and says "We do not know yet if it arrived". It never sends twice.

### Your yes

Two degrees, from [api.md](api.md) section 6.

| | What you do | For what |
|---|---|---|
| **An ordinary answer** | press the button. Once in ten minutes the Mac, the phone or the passkey asks whether it is you | questions, agreeing with a list, a limit within what is yours |
| **One more look** | a window that comes from the system and not from the page, with the exact words, who asked, and a code when it was asked from outside. *Not now* stands first. Closing it, waiting and Escape are never a yes | going live, going back, a key, less protection, rights for people or agents, removing for good |

The window says: "This window comes from the app, and only you can press in it. No answer is never a yes."

**What the service does today**, tried on a copy of my own: an answer through the catalogue comes back as a request that wants a proof (`questions.answer` gives 202), and the older routes do the same.

- In the app the native layer gives the proof: [shell/README.md](../shell/README.md), *The yes from the app*.
- In a browser it is a passkey. That needs a name in the address, so the page for it opens at `http://localhost`, also when the app was opened at `http://127.0.0.1`.
- `me.look`, `notices.read`, `notices.change`, `notices.mute`, `questions.put_aside` and `questions.take_back` ask for no proof. They give nothing away.

### Trouble

Always in three parts, with one button: **What still works**, **What we do**, **What you can do**. Technical text only behind *Copy the details*. Where it stands follows from how far it reaches: at the field, in the pane, or as the one line under the top bar. The words for connections are those of [desktop-client.md](desktop-client.md), section 4.

### Loading, empty, away

- Loading shows the shapes of what comes, at its final height, after 150 ms. What was there stays there while it is read again.
- Empty says what will be here and offers the first step.
- Away: everything stays readable with "what we last heard, at 10:41". Buttons that change something are off and say why. What you wrote stays in the field.

### Writing

A field that grows to eight lines. `↩` sends, `⇧↩` makes a new line. It says who reads it. Files and pictures by button, by dropping and by pasting. `@` for people, colleagues, goals and files. What you typed is kept for each place, also after a crash. Something that looks like a key is not sent; it shows the way to the vault.

### Being called

Three kinds: something waits for you; something is finished or live; something is broken for customers. And one that you asked for yourself: *Mara answered you*, once, when you had left before the answer came, and without her words. At most one call in 20 minutes, except when customers are affected or somebody answers you. The first two lines are the app's own words. A message only opens something; no answer is given from it. On the Mac `shell/src-tauri/src/notices.rs` keeps the 20 minutes, puts together what comes meanwhile, keeps quiet hours and shows nothing twice.

## 7. Improvements and GitHub

*Improvement* is one word for everything that should be better: a fault, a wish, or upkeep; in your product, in how the team works, or in Daychain itself. The list lives in the factory, works without GitHub, and is the one place where order, start and proof are decided. GitHub is a window on it.

### From a report to better

```
somebody or something reports ──▶ same thing? ──▶ improvement ──▶ order ──▶ goal ──▶ proof ──▶ watch 14 days ──▶ better
```

**Who reports**: you and your people, by pointing at the product or writing a line; the tester, for what is not part of the goal; the engine, when the same refusal returns; a failed check; the live product; GitHub issues; a web address of your own. A report has a source, a key of that source, facts that can be compared, a title (200 letters), a text (2,000), how bad it is (0 to 3, or that nobody has said it yet) and the version it was seen in. What you or your people write is understood at once. What a program or a stranger writes is *New* until somebody looks at it, and it never changes what a person wrote.

**Same thing?** The same source and key only counts up. Hard facts join reports by code: the same check and test, the same point of the same goal, the same crash in the same place, the same refusal by role and reason, the same issue number. Weak likeness is shown, "looks like im_20 and 8 others", and may only be joined by the foreman or a person, with a reason, and can be undone. Never across projects. A report from outside is never joined by weak likeness, and a private improvement is never joined with one that is on GitHub.

| You read | State | Means |
|---|---|---|
| New | `new` | nobody has looked at it yet |
| Next | `ready` | understood, in the order |
| Being repaired | `working` | a goal is on it |
| Watched | `watching` | proven. From the day it is on the main branch, or somebody says that it is in use, we look for 14 days whether it comes back |
| Better | `better` | it did not come back while it was in use, or the number is better |
| Put aside | `declined` | with who and why. Only a person brings it back. When it got worse you hear it once |
| Not seen again | `quiet` | 90 days without a new report. Only what nobody here wrote or read, or what a check would have seen again; never while its issue is open. A line above the list says how many went away |
| | `joined` | part of another one, which it links to |

If it is seen again in a version that has the repair, it opens again, says *Came back*, and stands higher.

**A row** has mark, title, one sentence about what is better for whom, "4 times", the number on GitHub, and the time. **A page** has: the sentence; before and now with numbers; who said it and what was seen, with pictures; what happens now; the goal; the state on GitHub with every text that went out; and *Start now*, *Put first*, *Join with …*, *Put aside*, *Came back*. Several rows can be marked, and then *Understood*, *Put aside* and *Join* count for all of them; that is how three hundred old issues are one evening and not three hundred.

### The order

Code gives points; the page says why in words ("Seen four times, and it came back once"). What is true of all of them is no reason and is left out; that nobody has said yet how bad it is stands there, because you can change it. A pin of yours beats every point.

| | Points |
|---|---|
| How bad, 0 to 3 | 30 each. As long as nobody here has said it, 30, and nothing for what came from outside |
| How often | 10 for each doubling, at most 40; from outside and from programs at most 10 |
| Something is broken | 20 |
| A member asked for it | 20; somebody outside 10 |
| It came back | 30 |
| The factory saw it itself | 10 |
| Fresh fault | 20, falling to 0 in 14 days. An issue is as old as it is on GitHub |
| Old wish | 0, rising to 20 in 28 days |

A goal that a person gave always goes before an improvement.

### Starting by itself

Off until you say how you want it: *Ask me*, or *Start when there is time*. Then only if all of this is true, checked by code: it is agreed how it should be, and the factory saw that it is not so, which means a check that fails, a crash, or a point of a goal that is not reached; no program wrote or changed its words without a person looking at them; it is not one of the things that a person decides; it does not touch the factory's files or rules; it is at least a small fault; it did not fail twice; nobody ended its goal or put it aside before; nothing else waits or is held; and the limits allow it. One at a time, at most three a day, at most half the limit of a goal and a quarter of the day. After two that failed or came back it stops by itself and tells you.

What somebody said in their own words, also you, never begins alone: no list of words can say what a sentence means. You are asked about it, one at a time: "Shall *Customers can pay on Fridays* be repaired now?" with *Yes* and *Not now*. After *Not now* that one rests for a week and no other question comes for a day. The question stands in *For you* like every other one.

**Your yes counts for what you read.** The question shows the sentence, how many reports it rests on and whose they are. When any of these words change before your yes, you are asked again.

When nothing begins, the page says why: "Goal G4 stands still and needs you: its budget is used up." A repair that stands still keeps the others waiting, and after a day you hear it once. When you cancel a goal, or say *Stop here*, that is no failure, and the factory does not begin the same work again behind your back.

It becomes an ordinary goal: `goals.create` with a pointer to the improvement. The code writes the text and puts the reports in it as quotes. It is made, read, tried and proven like everything else. The same pointer twice gives the same goal.

**Proven is not better.** After the proof the page says "Proven in the factory. Not measured in use." *Better* is said only after 14 days on the main branch, or by a number that was measured before and after. When nobody can see that a repair got to the main branch, you are asked once: "Is it in use?"

### How we work

What the factory learned about itself stands in the same list under *How we work*: "Dates and hours were forgotten in checks. 7 of 10 right the first time, now 9 of 10." The verdict compares four weeks before with four after, needs at least ten cases, and has five words: better, the same, worse, mixed, too early. It names what else changed in that time. Money is not part of the verdict.

### GitHub

Off until an owner turns it on. First the repository is connected with a key from the vault; whether the key is there is looked at before you are asked for anything. Then three switches, each for one repository, bound to its number and not to its name:

- **Bring issues in.** An issue becomes a report. Words from outside are never an order: they can add a report of at most severity 1, and cannot start, order, join or close anything. The newest come first. When you switch it on you choose: all open ones, or only those that changed in the last months.
- **Keep one remark under each.** One comment of ours under each issue, changed in place: state, what is proven, link to the change. An issue is closed when its repair is proven and in use.
- **Write new ones.** Improvements that were found here become issues, at most three a day.

The question whether one of the last two goes on shows the first five texts word for word, and your yes counts for exactly these. Each later text that goes out is kept at the improvement.

| Who is right when both changed | |
|---|---|
| Title and text that a person wrote | GitHub |
| Open or closed | the last one who may decide |
| Order, start, protection, proof | Daychain |
| Our comment | Daychain; if somebody changed it, we stop and say so |

- An issue is closed only with proof, and only when the repair is on the main branch or a person says that it is in use. Never before.
- Out go only: title, sentence, state, proof in words, link. Never costs, models, names of people, logs, pictures or anything from the vault. What a program wrote in your name goes out only after a person looked at it. A public repository gets nothing about a hole in security, whether the title, the sentence, a report or a proven point tells it: such an improvement stays here and says why. When the title or the sentence names a person, a file, an address or a price, it stays here too until you write it so that everybody may read it.
- Opened again on GitHub, something comes back into the list and waits for a yes. Whoever has the account could be a program with its key.
- If the repository becomes public, moves or changes its number, the switches that write go off and you are asked.
- At most 30 writes an hour. After a lost answer it looks for its own comment before it writes again.
- [github.md](github.md) says how a repository is connected, and what is written there.

### Daychain improves itself

Daychain is a project like any other, in a factory of its own. Reports from the flag go there. Where they go is said by an owner with a proof, because it counts for all projects at once; a program that was given only some projects cannot even ask. It shows up in your list of factories with what its users reported, and its result is a new version that you look at beside yours (5.15). Nothing of your project goes along with a report.

### What it needs

**What is there.** The service has the list, the order, starting, proof and watching, and the window on GitHub: `server/src/loop`, with the calls in `api/operations/improvements.ts`. The command line shows all of it, and the app has screens for it. The window was tried against a stand-in and never against the real GitHub.

**What is missing.** The foreman's own look at what is new, which needs a model: until then a person marks what programs and strangers wrote as understood, and a line above the list says how many wait. The web address of your own, without which no service on the internet reaches `inlets.*`; an address that is entered by hand works. `checks.run`, so a failed check is reported by whoever runs it. A field of the engine that says who ended a goal: today the service reads its sentence. Repairs that were squashed are not recognised on the main branch; then a person is asked.

**The words of the catalogue.** `improvements.*` meant a lesson of the factory before. Now:

| Was | Is | Why |
|---|---|---|
| `improvements.list`, `.propose`, `.adopt`, `.measure`, `.retire` | `lessons.*` | *Improvement* is the word that people read |
| | `improvements.list`, `.get`, `.edit`, `.start`, `.later`, `.decline`, `.open`, `.place`, `.join`, `.unjoin`, `.sort`, `.repaired`, `.verdict`, `.settings`, `.set` | the list of this section. `.sort` does one thing with many |
| `signals.report`, `signals.list` | stay | a report is a signal. `kind` and `severity` fit |
| *accept*, *dismiss* and *merge* of `signals.*` | are now `improvements.start`, `.decline`, `.join` | one list, not two |
| `issues.list`, `.create`, `.link`, `.sync` | stay | with `issues.connect`, `.preview` and `.switch` |
| `wishes.*` | stay, shown as *Made by itself* | [extend.md](extend.md) uses the word. In the app a wish is always yours |

The records, in the service's own database (`service.db`):

| Table | Holds |
|---|---|
| `improvement` | number, title, sentence, kind, about, state, reason, how bad, order with its reasons, pin, how it may start, who changed it, version |
| `report`, `report_fact`, `report_day` | each report, the facts to compare, how often on each day |
| `improvement_goal`, `improvement_proof` | the goals, the proof, how long it is watched |
| `improvement_event` | who did what and when, only added to |
| `github_link`, `github_issue`, `github_out` | the repository, the issue with the last text and state seen, what is to go out |
| `delivery` | which message from outside was already taken; no contents |

Reports are kept for a year, delivery numbers for 30 days. At most 200 new keys from one source in a day, 50 from one program, 50 from an address where nothing is signed, and 600 open improvements, of which 400 may come from outside, 300 of them unsigned, and 100 from programs alone. So the last places are always for what people here and the factory see. Beyond that they count up and one line says so. All these numbers are guesses and stand in `server/src/loop/numbers.ts`.

## 8. Messages

[messages.md](messages.md) has the rules for rooms, threads, read marks, mentions, colleagues and storage, and they count. This page keeps the screens. What the screens rest on:

| On the screen | The rule, in messages.md |
|---|---|
| A goal is a talk. It stands under *Goals*, not a second time under *Messages* | A goal is a room of its own, and each of its tasks a thread in it (1) |
| At the start: *everyone* and *checks* | Both belong to one project. *checks* is a view: nobody writes in it, and an answer there goes to the thread of the task (1) |
| One talk with each colleague and each person | With a colleague: everybody in the project reads it, and the field says so. With Quin: only you, until you share it. Between people: only those in it, no agent, no model, no owner (1) |
| Answers to a message open beside it, one level deep | The same. An answer to an answer quotes what it answers (1) |
| "Read by Mara" | The words went into her work. That a screen showed them is said of nobody (2) |
| "2 new" in the column, never a second number | What people wrote and what answers you. A mention never raises the number at *Home* (2, 8) |
| A question in a talk is the card of section 6. "Yes" as a message never decides | The same. Your exact words stand ready in the card, for you alone (1) |
| Messages of agents are their own words. Steps of the engine are one folded line | A step has no name and no "I". What colleagues say to each other is one line, in words that a customer would use (6) |
| Editing and deleting your own; files; reactions | Changing and deleting come with the rooms, files and signs in a later step (8) |
| Guests write as "Claude Code for Anna", with a dashed face | In every open room of their project. They read no talk between people and nobody's talk with Quin (8, 10) |

Where the two pages said something else, messages.md was chosen: who reads the field of a goal (5.3), how a colleague at work answers (5.8), to whom *everyone* belongs (5.10), and the call for an answer (section 6).

**From the service.** What works now stands in [api.md](api.md), and what waits in `api/operations/needs.ts`. Writing and reading: `messages.post`, `messages.list`, `messages.get`, `messages.again` (`server.messages`, `engine.turns`). What becomes of a wish: `messages.withdraw` (`server.wishes`). Rooms: `channels.*`, `messages.read`, `messages.change`, `messages.remove` (`server.rooms`). Later: `messages.react`, `messages.forward`, `channels.mute` (`server.extras`). At the command line it is `daychain message mara "…"` and `daychain messages`.

## 9. Everything is reachable

On 27 December 2026 the catalogue has 348 operations; 191 work. A person must be able to do each of them in the app, and an agent all but those that are a person's yes. Three ways, checked by a test: a place on a screen; else an entry in the box with its form; else a reason why not. The table says where each area lives.

| Area | Place |
|---|---|
| `goals`, `contracts`, `plans`, `tasks`, `validations`, `proof`, `findings`, `checks` | the goal |
| `questions`, `proposals`, `asks`, `approvals`, `decisions` | Home, For you, the talk |
| `products`, `releases` | Try it, Going live, Live |
| `agents`, `attempts`, `computers` | a colleague, Follow, Team; `computers` also in *This computer* |
| `changes`, `comments`, `merges`, `publishing` | Changes; `publishing.connect` in *GitHub* |
| `messages`, `channels`, `chats` | the talk, Messages |
| `improvements`, `signals`, `issues`, `inlets` | Improvements, *GitHub*; `inlets` in *Automations* |
| `wishes`, `skills`, `parts`, `rules`, `memory`, `scorers`, `benchmarks`, `library` | the factory: Steps, Skills, Made by itself, Your rules |
| `outcomes` | Improvements, *How we work* |
| `projects`, `files`, `work` | first start, *Project*, the factory; `work.take` and `work.hand_over` at a task |
| `factory`, `factories`, `trouble`, `logs`, `server`, `updates`, `backups` | all factories, *This computer*, the line under the top bar |
| `limits`, `spending`, `breakers` | *Limits and use*; `breakers` in *Models* |
| `models`, `providers`, `accounts`, `routing` | *Models* |
| `settings`, `autonomy`, `imports` | *Protection*, *Team*, *Organization*, and search over all |
| `connectors`, `plugins`, `automations`, `webhooks`, `secrets` | *Connections*, *Automations*, *Vault* |
| `people`, `invites`, `devices`, `tokens`, `programs`, `proofs`, `me`, `shares` | *People*, *Outside agents*; `shares` at the goal |
| `notices` | *Alerts* |
| `records`, `calls` | *Record*, *What leaves this computer*, and what an outside agent did |
| `search`, `operations`, `events`, `jobs` | the box; `events` and `jobs` are how screens stay up to date, a long job is a line where it was started |

**The same for others.** The *Outside agents* page connects Claude Code, Codex, Claude and any other through `integrations/`. An outside agent starts goals, reads proof, talks and takes a piece of work, and its name stands with everything it does. When it wants something that is yours, it gets a code and you get the question with the same code. The app has no operation of its own: when a new action is made, its operation comes first.

## 10. Where pages do not agree

| Page | It says | This page says | Settled how |
|---|---|---|---|
| [app-design.md](app-design.md), *Layout* | rail, conversation, work pane; first screen is a chat; *Inbox* | column, Home first, goals as rooms | this page |
| app-design.md, *Look* | weights 400 and 500 | also 600, for titles and the question | this page, owner to confirm by looking |
| app-design.md, *Look* | accent on the primary button of every card | only where your answer is sent; else ink turned around | this page |
| app-design.md, *Agent tab*, *Spend*, *Status marks* | model and program in the header; money as a tab; no mark for *Not right* | behind *For who wants to know more*; one page; new mark | this page |
| [desktop-client.md](desktop-client.md), 2 | "No scripts or pictures from a factory" | pictures of proof and of the product are the heart of a goal | open. Proposal: pictures yes, as PNG or JPEG only, with a size limit, decoded and drawn again by the native layer; still no scripts, frames or pages, except *Try it* in a window of its own |
| desktop-client.md, 4 | nothing waits in a queue; no answer while away | the same. The first draft had it wrong and was changed | desktop-client.md |
| desktop-client.md, 5 | *Inbox* per factory, one over all later | Home over all factories from the start. In the browser only the factory it comes from | this page |
| desktop-client.md, 9 | secrets are never typed in the app | in a window of the native layer (`secret_put`) | this page, and built |
| [live.md](live.md), 2 | the yes is used within 15 minutes | you can choose *tonight at 20:00* | open. Proposal: the yes covers the digest and the moment. At that moment the offer is made again; if one letter differs, it does not go live and you are asked |
| live.md, 2 | *New*, *Proven*, *Not proven*, *What could go wrong*, *Your data*, *Going back* on the card | the same words on the page; the question at Home shows three of them and leads there | both |
| [api.md](api.md), 6 | one proof counts ten minutes, except for what is final, goes outside or gives rights | the same, see section 6 | api.md. The service asks too often today |
| [extend.md](extend.md), 4 | *wish* is what a factory misses | *wish* is what you want | the app shows *Made by itself*; the name in the catalogue can stay |
| `api/operations/extensions.ts` and `loop.ts` | `improvements.*` is a lesson | an improvement is what the owner sees | section 7, proposal to rename |
| [control-plane.md](control-plane.md), *Decision rights* | an engine that is held or away becomes *Attention* | that is trouble, never a question | desktop-client.md says so already |
| control-plane.md, principle 4 | order: waiting, in review, in progress, to do | waits for you, stuck, working, not started, finished | this page |
| `engine/src/publish/walkthrough.ts` | writes cost and model into what goes to GitHub | never | section 7; to be changed before `engine.publish` is joined |

## 11. How sure this is

**Seen and measured in the draft**

- 146 states in dark and light, 292 pictures, without an error in the console. Every state was looked at in at least one of the two colours, alone or on a sheet with others.
- Contrast of 17,114 pieces of text and every mark, dark and light: none below the limits in the end. No text cut off without dots, nothing sticking out, one name in a talk 21 px wide.
- 83 checks of behaviour by a program with mouse, keyboard and touch: a wish with any words, reload in the middle of sending, answers by key, taking back, the exact moment in the going-live window, Escape is no yes, notes on the product, arrangements after a reload, and 7,548 buttons over all states, each with something behind it.
- The present app was opened with its sample: 20 finished and 5 running tasks, one question, and a first screen that says none of it.

**Seen in the service**, started from this tree on 27 December 2026 with its example: `factory.status`, `questions.list`, `decisions.list`, `changes.list`, `agents.list`, `messages.list`, `me.looked`, `notices.list`, `programs.list` and `events.stream` answer. `goals.list` does not, for the example. Answering asks for a proof. A new service has no project and no example.

**Read, not tried**: that the engine runs a goal from the app to a merged change.

**Not tried at all**

- With a real owner. This is the most important one.
- Safari, the web view of the Mac app, a real phone.
- Reading aloud. Names, roles and order are set; nobody has listened.
- Other languages and long words. Buttons may grow by about a third before something breaks; that is a guess.
- Speed with real data. The limits in `app/limits.json` hold for the present app, not for the draft.

**Guesses**: 720, 1100, 1800 and 2600 px as widths where the layout changes. Seven goals in the column. 20 minutes between messages. All numbers of the order in section 7. 14 days of watching. They stand in one place in the code, so that they can be changed.

## 12. For the owner

1. **May the factory start improvements by itself?** Advice: yes, for faults it proved itself, one at a time, after the first ten that you started by hand.
2. **Which repository first?** Advice: a private one, only *Bring issues in* for a week.
3. **Names.** The sample uses Quin, Mara, Theo, Iris, Noor, Hal, Sven, Yusuf. A new factory needs eight first names. They come from its files and can be changed. Are these all right as the ones it comes with?
4. **Asking for you once in ten minutes.** With Touch ID it is one touch. Without it every program in your account could answer for you. Advice: keep it.
5. **Pictures from a factory on another computer.** Advice: allow them, checked and drawn again.
6. **Choosing a moment to go live.** Advice: allow it, as in section 10.

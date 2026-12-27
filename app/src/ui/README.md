# The shared forms

Every screen of the app is made of these. Look here before you draw something of your own: a row, an empty place or a question that looks different on every screen has to be learned on every screen.

See them all, in every look: `npm run dev`, then `/dev/samples/`. Pictures of them and a check of contrast, cut words and small targets: `bun dev/look.ts <folder>`. The same check takes the address of a screen of yours. `bun dev/keys.ts` goes through the samples with the keyboard alone. Both need `PLAYWRIGHT`, as `dev/measure.ts` does.

## Which one for what

| You want to show | Use | Not |
|---|---|---|
| A page in a pane | `Page` with `PageHead` and `Section` | a column width of your own |
| The head of a goal with its panes | `RoomHead` | a `PageHead` in each pane |
| A list whose lines open something | `RowList` with `Row` | cards, or lines between the rows |
| What was agreed, point by point | `Points`, and `PointMarks` where only the marks fit | a bar or a percentage |
| How something is | `StateMark`, or `StateWord` with its word | a coloured dot of your own |
| How a goal is | `GoalMark` | your own reading of `goal.state` |
| How a point turned out | `stateOfVerdict` in `states.ts` | green for something that nobody proved |
| An agent, a person, a factory | `AgentFace`, `PersonFace`, `FactoryTile`, several: `Faces` | letters for an agent |
| One word about a thing | `Tag`. Something that comes later: `Tag later` | a tag that can be pressed |
| How many wait | `Count` | a number in the accent colour |
| When something was | `When` | a time of your own making |
| Something to press | `Button`, `IconButton`, side by side in `Buttons` | `<button className=…>` |
| Answers of which one is chosen | `Choices` | buttons in a row |
| Which part of a page shows, or a setting with few values | `Segments` | tabs, which belong to panes |
| On or off, at once | `Switch` | a tick |
| One line to write in | `Field` | a field without a name |
| A wish, a message, a note | `Writing`. It finds people and goals through `Mentions` | a second field to write in |
| A few facts with their names | `Facts` | a table |
| Ids, models, file names, amounts of money | inside `Fold`, "For who wants to know more" | anywhere else on the page |
| What can be done with a thing | `MenuButton` | a row of signs |
| The name of a sign, or why a button is off | comes with `IconButton` and `Button off`. For anything else `Tip` | `title` |
| The key of an action | `action` on the button. Alone: `KeyHint` | a key written by hand |
| A picture of the product | `Picture`, up to three: `Pictures` | an `<img>` |
| Something quickly done and gone again | `Window` | a page |
| More about one thing of a list | `SideSheet` | a `Window` |
| A yes that only a person can give | `SystemWindow` | a `Window` |

## What is not there

| It is | Use |
|---|---|
| being read for the first time | `Loading` with the shape of what comes. What was there already stays while it is read again. |
| read, and there is nothing | `Empty`. It says what will be here and offers the first step. |
| not read, because something failed | `TroubleCard`. A list that failed is never an empty one. |
| from before, because the factory is away | the things themselves with `LastHeard` above them. Buttons that change something get `off` with the reason. |
| trouble for the whole window | `WindowLine` under the top bar. One, never two. |

The words for what went wrong come from `src/calls/words.ts`, and the technical text goes into `details`, where it can be copied and is never shown.

## Rules that the forms cannot keep for you

- **The accent is the person's.** `Button kind="answer"` sends what somebody decided. Nothing else has the accent, and no page has it that asks nothing.
- **At most one main button on a page.** `kind="main"`. A page that asks something has none.
- **What this factory cannot do is not drawn.** `off` is only for what can be done at another moment, and it says when.
- **Buttons say what happens.** "Put it live tonight at 20:00". Never "OK" or "Yes" alone.
- **Text of agents, pages and other programs is text.** Every form takes it as a string and draws it as one. Never make a button, a link or HTML out of it.
- **`SystemWindow` is only how the question looks.** A page can press its own buttons. That a person gave the yes has to be proven by the desktop app or a passkey.
- **`GoalMark` knows what you tell it.** The record of a goal does not say who works in it at this moment, nor that it is stuck. Without `working` and `stuck` it says "Being made".
- **The state of an agent opens its eyes.** Leave `state` out when you do not know it: then the face has no eyes and claims nothing.
- **Words come from `src/words.ts` and `src/states.ts`.** A word that returns on two screens is added there.
- **Sizes and colours come from `styles/tokens.css`.** `styles.test.ts` fails on any other. The style of the smallest forms (buttons, marks, tags, faces, menus) is in `styles/base.css` and always there. Every other form brings its own file from `styles/` along, so the app carries only what a screen uses.

## Keys and focus

`Row` moves with the arrow keys, `Choices` and `Segments` too. `Choices keys={3}` writes 1, 2 and 3 in front: the page that shows them listens for the keys. In a sheet the focus goes to what has `first`, else to the first thing that is not the sign to close it. Escape closes, and is never a yes.

## Still here for the first screens

`AgentTile`, `SymbolTile`, `GroupHeader`, `SkeletonRows`, `ErrorLine`, `EmptyLine` and `Chips` belong to the screens of before. New screens do not use them, and whoever replaces the last use takes them away.

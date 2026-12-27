# What waits for a person

A question, a request of an outside program, something Quin may not do alone, new rules: everything that a person decides, and what became of the answer. The same component everywhere in the app.

| You want | Use |
|---|---|
| What waits for you at all factories, for a page and for the number beside it | `useWaiting(factories)` from `waiting.ts`. `things.length` is the number. `unknown` says where it is not known: then never write "Nothing waits" |
| The list itself, one in full and the others one line each | `<Waits of={waiting} ways={ways} />` |
| One question where its goal is on screen | `<Question of={question} inGoal ways={ways} />`. Pass a question of `goals.get` or `questions.list`; from there on it keeps itself fresh and shows the answer in its place |
| One line that leads to it, for example in a talk | `lineOf(thing)` from `line.ts`, or `shortOf(question)` from `classes.ts` ("5 points to agree with") |
| What a factory is called in a sentence | `useName()` from `name.ts`: the name it was given on this device, or else its own |
| The window for one more look, when the app itself asked for something | `<SystemAsk factories={factories} />`, once in the whole app. It shows every change that `useChange` says `asks` of |

```tsx
const waiting = useWaiting(factories) // the factories where somebody is signed in, as a list that stays the same
const ways = { goal: ({ factory, project, goal }) => …, talk: ({ factory, project, goal }, words) => … }
```

A way that you leave out is not drawn: without `talk` there is no "Ask Quin". A question reads its factory from `FactoryContext`; `Waits` sets it for each.

**A question in full stands once on a screen.** Where a second one could be, pass `keys={false}` or show a line.

## What it does for you

- `1` to `4` choose and Enter answers. An Enter outside the card only counts after a number was pressed, and never while a window lies over it.
- The answer stays where the question was, at the same height, until the person goes on. What comes in meanwhile goes to the end.
- It is not sent when the question changed while it was read, and never twice. After a break the record is asked what became of it.
- While the factory is away the choice and the text stay, and the button says when it can be pressed.
- What this app does not know has text and no button. Who may not answer reads who decides it, and has no button either.
- A factory that does not answer is told after the list, so that nothing moves while somebody writes. The one you are in has its line under the top bar.

## The way of an answer

`given.ts` sends it with `questions.answer`, like every other change of the app. When the factory wants a proof that it is you, nothing is answered yet: the window of `SystemAsk` opens, the card says that it waits for your yes, and the answer arrives when the yes was given. Whether a question still waits says `now.ts`: it is over only when the list of open questions does not have it any more either.

A yes that needs a proof is never given by a button here. `Request`, `SystemAsk` and `NeedsYes` get their way to it from `useWayToYes` in `../native/way.tsx`:

- **In the app** something you pressed opens the window of the app at once (`yes_ask`), and macOS finds out that it is you. A no there takes the request back, and what you had chosen stays. When the window cannot open, the sheet of `SystemAsk` says why and has the button for it.
- **An app that is new to a factory** offers to be let in. Another way of yours says yes to that, once.
- **In a browser** the page of the factory opens, at `http://localhost` on this computer because a passkey needs a name. Without a passkey it makes one first and leads on to the request.
- The command for a terminal is folded away below that. It is never the only way where there is another one.

`../native/` has the rest: the key of this app at each factory (`key.ts`), *Settings, Your yes* (`Ways.tsx`), the warning when somebody says that all ways are lost (`Lost.tsx`), and the older calls that are refused with a request (`asked.ts`). The window is drawn once for the whole app, by `OneAsk` in `../start/`.

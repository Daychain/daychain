# Calls

How a screen reads from the factory and changes something there. Everything goes through here: no screen uses `fetch`, and none keeps a copy of an answer.

```tsx
import { useCan, useChange, useList, useRead, wordsOf } from "../calls"
```

The names, inputs and answers are those of the catalogue in `api/operations`. Your editor completes them, and a name that the service cannot do yet does not compile. That is on purpose: what the factory cannot do is not drawn.

## Read

```tsx
const goal = useRead("goals.get", { project, goal: id })

if (goal.is === "loading") return <Shape />                             // only after 150 ms, see ui/
if (goal.is === "failed") return <Trouble why={goal.why} />             // never an empty list
return <Goal goal={goal.data} old={goal.is === "old" ? goal : null} />  // "there" or "old"
```

| `is` | what is known | what to show |
|---|---|---|
| `loading` | nothing yet | the shape of what comes |
| `there` | `data` | it |
| `old` | `data`, `at`, `why` | it, with `lastHeard(at)`. It cannot be read again now |
| `failed` | `why` | what happened. Never "nothing here" |

It is asked once for all views, and again when an event of the factory touches it. You do nothing for that. A few things have no events yet, such as people and settings; they are asked again every 30 seconds while somebody looks.

`null` as the input asks nothing: `useRead("goals.get", id === null ? null : { project, goal: id })`.

A list comes in parts:

```tsx
const [tasks, readMore] = useList("tasks.list", { project })
// tasks.data.items, and tasks.data.more says whether readMore() brings anything
```

A picture, such as a proof: `const { url, why } = useFile("proof.get", { project, run, proof })`.

What somebody types into a search is not kept: `await calls.ask("search.all", { find: words }, signal)`, with `calls` from `useCalls()`.

## Several factories

Every hook asks the factory that the screen belongs to (`FactoryContext`). For all of them at once:

```tsx
const rows = useEach(factories, "questions.list", { state: "open" })
// [{ factory, got }, …]: each with its own state. Draw those that are there. One that is away holds up nobody.
```

Pass the list from `here.ts`, not a new one in every drawing.

## May it be drawn

```tsx
const can = useCan("goals.cancel", project)
```

`yes`: draw it. `no`: the factory cannot do it, draw nothing. `role`: draw nothing, or say who can. `away`: draw it switched off, with `offWhileAway(name)`. `unknown`: draw nothing yet.

Leave out the project for what has nothing to do with one.

## Change

```tsx
const answer = useChange("questions.answer")

<button disabled={answer.busy} onClick={() => answer.send({ project, question: id, seen, option }, { says: "your answer" })}>Send</button>
```

`says` names it for the person, for the line "We do not know yet if your answer arrived". `answer.now` is where it is:

| `is` | meaning | what to show |
|---|---|---|
| `sending` | on its way | the button is off |
| `unsure` | the line broke. It is being found out | "We do not know yet if it arrived". Keep what was typed |
| `asks` | `ask` waits for a yes | the window of `ask/` |
| `works` | `job` goes on by itself | `useRead("jobs.get", { job: job.id })` |
| `done` | `data` | the end |
| `no` | it was not done, `why` | `wordsOf(why, factory)`. Keep what was typed |
| `lost` | nobody can say | the same. It says so |

`send` also gives the last state back, for what has to happen once: `if ((await answer.send(input)).is === "done") close()`.

What you get for free, so do not build it again:

- **It goes out once.** A second press while it is on its way is the same change. Each one has a number, and after a break the factory is asked for that number. Nothing is sent again by itself, also not when the line comes back.
- **"Nothing was done" is only said when the factory said so.** Never write "not sent" yourself.
- **While the factory is away nothing goes out.** `send` answers `no` with `why.code === "away"`, and the field keeps its text.
- **Somebody changed it meanwhile.** Give the `version` you read: `send(input, { if: goal.version })`. A no with the code `changed` has the thing as it is now in `why.now`.
- **What it touches is read again.** Lists on screen are right a moment later.

## The line

`useStatus()` gives `{ is: "here" | "away" | "unknown", heard }`. `useCalls()` has the rest:

- `tryNow()` for the button *Try now*
- `fates` and `readFate(key)`: changes whose end was not known for a while, also from a window that was closed. `fateOf(fate)` has the words. One that counted as not done can still arrive half a minute later, and is told here as well
- `asks`: requests of this window that wait for a yes
- `hear(listener)`: everything that happens, also while nobody looks. Only for what has to tell a person, because it keeps a line open, and a browser has six for one address

## Words

`wordsOf(why, factory)` gives `{ what, now }` in the words of the design. `detailsOf(why)` is for *Copy the details*, and the only place for codes and numbers.

## See it

```sh
bun dev/mock.ts engine     # one factory with a new project
bun dev/mock.ts goals      # goals in every state, a question, proof with pictures, and three factories
```

Without a word behind it, `mock.ts` is the older one, which does not know these calls.

It prints how to start the app beside it, and the orders with which you make things happen. From another window: `curl -X POST http://127.0.0.1:4196/question`.

| To see | Order |
|---|---|
| a question comes | `question` |
| a promise fails | `fail` |
| work goes on. Whoever works stands still until then, so that you can look | `go` |
| the factory goes away, and comes back | `away`, `back` |
| only its engine is silent | `silent`, `speaks` |
| loading | `slow 3000`, then `slow 0` |
| a list that cannot be loaded | `broken goals`, then `broken` |
| a lost answer | `cut`, then change something |

In the console of the app, with `npx vite`:

```js
const { callsOf } = await import("/src/calls/index.ts")
const { here } = await import("/src/here.ts")
await callsOf(here).change("goals.create", { project: "garden-shop", title: "Gift cards", text: "People can give a plant as a card." })
```

In a test: `standIn` in `stand-in.ts` is a factory that answers what you say, breaks its line, and tells what it was asked.

## The files

`table.ts` what there is, made by `bun dev/operations.ts` · `line.ts` one call · `events.ts` what happens there · `fresh.ts` which event touches which answer · `read.ts` · `change.ts` · `job.ts` long work and requests, to their end · `can.ts` · `words.ts` · `calls.ts` all of it for one factory · `index.ts` for the screens.

`bun dev/proof/cuts.ts` breaks the line two hundred times while something is changed, and counts afterwards what the factory really has.

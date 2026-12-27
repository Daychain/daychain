# The list of improvements

Everything that should be better, from the first report until it is better: a fault, a wish or upkeep, in the product or in how the team works. [docs/product.md](../../../docs/product.md), section 7, decides what it does. This page says how, and what whoever builds on it has to know.

Everything outside this folder uses `index.ts` and nothing else in here. What GitHub does is in the files that begin with `github` and is not described here.

```
put(report) ─▶ same thing? ─▶ improvement ─▶ order ─▶ start ─▶ goal of the engine ─▶ proof ─▶ watch 14 days ─▶ better
                                  ▲                                                   │                │
                                  └─────────────── did not help, or came back ────────┴────────────────┘
```

| File | Its one duty |
|---|---|
| `reports.ts` | what comes in, one shape for each source, and how it is cleaned |
| `same.ts` | which reports are about the same thing; joining and taking apart |
| `order.ts` | points, and the reason for each place in words |
| `improvements.ts` | the life of an improvement, as reports, people, the foreman and the tracker change it |
| `start.ts` | when one may begin, and the goal that is made of it |
| `results.ts` | what a goal gave, whether it is in use, whether a number got better, what counts as a failure |
| `progress.ts` | what goes on by itself: `tick()` |
| `public.ts` | the only words that may leave the factory |
| `hole.ts` | whether words tell of a hole in security |
| `store.ts` | its tables, and the only place that writes to them |
| `factory.ts` | all that it needs of the engine and the service |
| `numbers.ts` | every number that was chosen and not measured |
| `sources.ts` | what the factory reports by itself, read from the engines |
| `engines.ts` | `Factory` for real: what is asked of an engine, of git and of the approved profile |
| `inlets.ts`, `inlet-forms.ts` | addresses with a key to which other services send reports, and what each of them writes |
| `calls.ts` | the answers for the catalogue: who may do what, and the forms |
| `join.ts` | puts all of it together for the service |

## Using it

```ts
const loop = openLoop({ db, factory, trouble: (project, line) => log(line) })
loop.put(reports.failed({ project, check: "unit", test: "pays on Friday", log, version }))
loop.list({ project })          // in the order of work, each with its reason
await loop.start(12, {}, anna)  // a person starts one
await loop.close()              // then close the database
```

`db` is an open database of the service. The tables are made and kept up here, with a number of their own in `loop_form`, so `user_version` stays with whoever owns the file. It switches `foreign_keys` on for that connection.

`now`, `everyMs: null` and a scripted `Factory` (`test/loop/stand-in.ts`) make every test a matter of milliseconds.

## Four rules that hold everything

1. **A step is one transaction.** State, reason, event and what a person has to hear are written together. The service can be killed anywhere; `test/loop/killed.test.ts` does that at every line that is written.
2. **Write first, ask afterwards.** A start is written down with its pointer before the engine is asked. No answer means asking again with the same pointer, never "it did not work".
3. **What others wrote is data.** It is cleaned before it is cut or stored, quoted line by line where it stands in a goal, and decides nothing: not who it is from, not how much it counts.
4. **Not known is not yes and not no.** An engine that is silent changes nothing. A version that nobody can place neither brings something back nor lets it be called better.

## The same thing

By code only where something hard is the same: the same source and key, or the same fact (check and test, point of a goal, crash in a place, refusal by role and reason, issue). A report that has two facts joins the two improvements that have one each. Everything weaker is joined by the foreman, with a reason, or by a person. `like(number)` shows those that use much the same words. It is a proposal and joins nothing, or strangers could write themselves into anything.

A report belongs to one improvement for good, and an improvement can be part of another one. So joining moves nothing, and taking apart gives both back exactly what they had. After a person took two apart, neither code nor the foreman joins them again.

Never joined: two projects; something that stays here with something that has an issue; by the foreman, anything that came from outside.

## The states

| State | How it gets there |
|---|---|
| `new` | a report that nobody has looked at |
| `ready` | a person here wrote it, the foreman or a person looked at it, or the report has a hard fact and is not from outside |
| `working` | a goal is asked for or under way |
| `watching` | the goal ended with every point proven. Or a person said that it is repaired, or a lesson was taken over |
| `better` | nothing came back in 14 days of use, or a number says so |
| `declined` | a person put it aside. It never opens by itself. When it got worse, a person hears it once |
| `quiet` | 90 days without a report, and only what programs and strangers said and nobody looked at, and what a machine would have seen again. Not when its issue is still open |
| `joined` | part of another one |

A goal that ends without proof, or with an unproven point, did not help. A goal that somebody canceled, or stopped when its budget was used up, is no failure, but it does not begin by itself again. The engine has no field for the second one, only its sentence; an engine that says neither is taken for one where a person did it (`endedByPerson`).

**The 14 days begin when the repair is on the main branch.** Before that only the factory has used it. Main is read from the folder of the project, so a repair that was squashed, or merged elsewhere and not fetched, is not seen there. After 14 days a person is asked once whether it is in use (`repaired()`), and their word begins the time. Seen again counts as *came back* only in a version that has the repair in it (`Factory.contains`), or when a person had said that it is repaired and named no version. If nobody can say, it is watched 14 days longer and says so.

**A number** is compared from 28 days before the repair began with the time since it was proven. Fewer than ten cases on a side, or less than a quarter of a change, say nothing. How the team works is judged by a number and nothing else: after four weeks at the earliest, and after twelve it goes quiet with "too few cases". For the product a good number can come before the 14 days are over, and "the same" after them opens it again.

## Beginning by itself

Off until a person says `ask` or `itself`, for each project. `start.ts` has every rule as code; `itself.why` of an improvement says in words which one is in the way.

- Only a fault, at least a small one, in the product, and only where it is agreed how it should be: a check that fails, a crash, a point of a goal that is not reached. What somebody said in their own words needs a yes, in whatever language: no list of words can say what a sentence means.
- Nothing that rests on the word of a program alone, and nothing whose words a program changed since a person looked at them. How bad a program says it is changes nothing of what a person said.
- Not when the words or files are about money, the law, promises, data of customers, protection, going live, a check that gets weaker, or files and rules of the factory. The word lists are rough on purpose: a wrong yes costs a person one look. `Factory.guarded` is asked as well.
- Not after two repairs that did not help. Those of its parts count too. Not when a person ended its goal, put it aside before, or when it was opened again outside.
- Only when `Factory.busy` says that nothing goes on or waits. One at a time, three in 24 hours, half of what a goal gets, and all of them together a quarter of the day.
- After two that began by themselves and failed or came back, it switches itself off and says so once.

With `ask`, and with `itself` for all that may not begin alone, `asks(project)` has the one question that is up, and nothing begins without `start()` by a person. *Not now* is `later()`: that one for a week, and no other question for a day. `waits(project)` has the reason why the next one has not begun. A repair that stands still keeps its place and no other one begins, because two at once in the same files help nobody; after a day a person hears it once.

**A yes counts for words.** `restsOn(number)` has what a start rests on: the sentence, how many reports and from whom, and a mark of all their words. It stands in the question, so a yes to other words is none. A start that the engine did not answer can be taken back, and is over after a day.

## What may leave

`textFor(number, { public })` is the only way out: title, sentence, state, proof in words, the commit. Keys, addresses, files, branches, folders of this computer, money, models, tokens and every word of `Factory.hide()` are found by their form or by name. In a place that strangers can read nothing is patched up: when a title or a sentence names such a thing it stays here, and `why` says what to write anew. In a private place it is taken out. It refuses for what somebody keeps here, for what a program wrote and nobody has read, and in a place that strangers can read for a hole in security, whether the title, the sentence, a report or a proven point tells it. `mayClose` is true only when a goal proved it, and the repair is on the main branch or a person says that it is in use.

A name that the service does not know cannot be found by code, and the lists of words know English and a little Dutch, German and French. That is why a person sees the first texts before they go out.

## What the join has to give

`Factory` in `factory.ts` is everything. Three promises matter most, and the stand-in keeps them:

- `start`: the same pointer twice is the same goal, also after a restart of either side. The engine keeps it: `goalFrom` in `engine/src/core/store.ts`.
- `begun`: looks for a pointer and makes nothing. It is asked when somebody switched off before the engine had answered.
- `goal` and `begun` throw when the engine is silent, and give `null` only when it answered that there is none.

Call `tick()` when an engine says that a goal ended. Otherwise it is seen at the next look, 15 seconds later at most. Whether a repair is on the main branch, and its number, are asked for every ten minutes.

`set()` takes any person. That only an owner may call it, the catalogue checks.

`joinLoop` in `join.ts` gives the service all of this. `see(project, picture)` gets every picture of an engine. A goal is read once, after it ended; the mark of that and its reports are one step, so nothing is counted twice and nothing is lost when the service is killed.

## Who says what

Who reports or decides comes from the sign-in and never from a text.

- **A person** does everything. What only an owner does stands in the catalogue as `role: "owner"`.
- **A program of a person** reports, reads, joins with a reason, and puts words in order. To start one, put it aside, put it first or tell it outside, it makes a request that a person settles. What it reported, and what it changed the words of, does not begin by itself and does not go outside before a person looked at it. It never changes the report of a person, also not with the same words: its reports have keys of their own.
- **Somebody outside** only ever makes a report.
- **How the team works** is no goal. `lessons.*` says to the agents what to do differently. Once a lesson is taken over, the improvement about the same refusal is watched, and a number says whether it helped.

## Limits and keeping

200 new keys from one source in a day, and 50 from one program. Every address for other services counts for itself: 200, and 50 where nothing is signed, because that key stands in a form or a page where anybody can take it. 600 open improvements, of which 400 may come from outside, 300 of those without a signature, and 100 from programs alone, so that a flood never keeps out what people here say, nor what the tracker or a service that signs says. When an address is full, the line in `notes` names it, with the commands that give it another key or take it away. Beyond that a known thing counts up, and the rest is only counted: `list().notes` says how many. `improvements.sort` puts aside, marks as understood or joins many at once, and `improvements.list` finds them by words, by program, by how long nobody reported them, or by likeness. Reports go after a year when what they belong to is over; how often and how bad it was stays. The numbers of messages go after 30 days.

## Tests

```sh
cd server && bun test test/loop
```

`list.test.ts` has the proof sentences of the ordered list, `start.test.ts` and `killed.test.ts` those of starting improvements, `public.test.ts` what may leave. `sources.test.ts` has what is read from an engine. `attack.test.ts` has what was tried against the list and `owner.test.ts` what the owner met when he used it. They use no network, no model and no engine.

`server/test/improvements.test.ts` has the list inside the whole service. `api/test/improvements.test.ts` has the whole way with a real engine whose models are scripted: a fault that the tester saw is repaired, proven, watched and called better without a person.

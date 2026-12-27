# The Daychain way

The Open Factory Spec says how to write a factory down. It does not say what a good factory is. This page does. It is our opinion, and it is what you get when you change nothing.

Each opinion says what we believe, why, what the factory does about it, and how you can disagree. It is your factory: configure it how you like, with any model you like. These are defaults, not a fence, and disagreeing is normal. Six of them protect you, so changing those takes the owner's yes; they are marked **protection**.

## Done

### 1. Done means proven — protection
An agent that says "it works" has told you what it believes. Before the first line of code there is a short list of things a person could see the product do. Each has a number. Work is done when every number has proof from this run: a test that failed and now passes, a picture, a recording, the output of a command.
*In the factory:* a contract per goal; a pass without proof is refused by code. *To change:* add kinds of proof per project.

### 2. Models choose the way, code guards the doors — protection
Judgement is what models are for: which step fits, what to try, when a small change needs no plan. A rule that matters cannot depend on a model remembering it. So transitions are written in plain language and decided by the Orchestrator; checks, limits, protected files and merging are enforced by the engine.
*In the factory:* a blueprint can take any route, and no route goes around a gate. *To change:* write your own blueprint.

### 3. The maker never judges — protection
A model likes its own work and shares its own blind spots. The one who reviews did not write it, and is a different model.
*In the factory:* separate workers for making and judging, with different models when you have more than one. With one model it still works: the judge starts fresh, sees only the work and the proof, and the factory says once that this is a weaker check. *To change:* choose which models judge, or allow the same one.

### 4. The test comes first, and the maker cannot touch it — protection
A test written after the code describes the code. Ours is written from the contract by someone else, has to fail for the right reason, and is locked while the code is written.
*To change:* turn it off for kinds of work where it makes no sense, such as text.

### 5. Use the product, do not only read it
Code can pass every test and still be a page that does not load. At the end of a goal an agent that has never seen the source opens the product and uses it like a customer.
*In the factory:* a user tester with a real browser or terminal in its own sealed computer. *To change:* choose when it runs and what it has to try.

## Work

### 6. When work fails twice, suspect the task
A stronger model on a badly written task costs more and fails too. After two failures someone looks at the task itself: is it wrong, too large, already done, or blocked by something else?
*In the factory:* a rescuer that may rewrite, split or drop a task, and a limit on how much a goal can grow. *To change:* the number of tries and rounds.

### 7. One writer, many readers
Two agents in the same files produce conflicts, not speed. Reading, checking and testing run side by side; each part of the code has one writer at a time.
*To change:* mark files that merge cleanly as shared.

### 8. Fresh start, written handover
Long conversations drift. Every agent starts clean with a brief, and leaves a note: done, not done, what was run, what looked wrong. The factory remembers, not the chat.
*To change:* what goes in a brief, per worker.

### 9. Hand over the map, not the library
Too much context makes answers worse and dearer. An agent gets the few things it needs and a way to look up the rest: files, notes, skills, tools.
*To change:* add skills; they cost nothing until they are used.

### 10. Stopping is normal
Computers restart, plans run out, networks fail. Every step is recorded before it counts, and work goes on from there: nothing done twice, nothing lost.
*In the factory:* always on. There is no switch.

## Money and models

### 11. Any model you like, the cheapest that will do
Cloud or local, from any provider, on a subscription or with a key, one for everything or a different one for each worker. No model name is built in. No maker of models is best at everything, and next month's best is not out yet. Easy work goes to a cheap model, and the factory climbs only when it sees a reason. What it has measured in your project counts for more than any ranking.
*In the factory:* a ladder of models per worker, and results per model and kind of task. *To change:* the ladders, the providers, or fix one model for everything. Your choice is never overruled; the factory only tells you what it measured.

### 12. Nothing is free
A subscription has a limit, and somebody pays for it. Every run is counted, also on a subscription, and one limit covers everything. A price we do not know is shown as unknown, never as zero.
*To change:* the limits. Raising the daily limit, which holds all the others down, takes the owner's yes.

## Trust

### 13. Sealed until opened — protection
Agents read text from strangers, and some of that text gives orders. So they work in a computer without network, without your keys and without your files, and you open what a project needs, one address at a time.
*To change:* list the hosts a project may reach.

### 14. People decide what, not how — protection
A factory that asks about everything has not taken over any work. People decide about direction, money, law, promises to customers, data, lowering a protection, and going live. An engineering problem is the factory's to solve. What it decided without you is on a list you can read.
*To change:* ask for more, or for less.

### 15. Colleagues, not status lights
Agents speak in their own words, to each other, when there is something to say. A reviewer tells the author what is wrong; an author may disagree. No message exists only to look busy.
*To change:* names, manner and language of the team.

### 16. A factory gets better by proposal
The same remark three times should become a rule. The factory notices, proposes a change to itself, and shows with your own past work that it helps. It never lowers a protection for itself.
*In the factory:* scorers, benchmarks from real tasks, and proposed changes to skills and instructions. *To change:* accept or decline; every accepted one can be undone.

## The factory in the box

| Step | Who | Leaves behind |
|---|---|---|
| Understand | Orchestrator, explorers | what you want, in your words, and what is already there |
| Agree | Orchestrator, with you | the numbered list that means "done" |
| Plan | planner | small tasks, each naming the numbers it serves |
| Test | tester | tests that fail for the right reason |
| Build | coder, then senior | the change and a handover |
| Check | the engine | checks on a clean copy |
| Review | reviewer | findings to the author, or a yes |
| Sign and land | signer, the engine | one merge on the factory's own branch |
| Try it | user tester | proof per number, or findings that become tasks |
| Report | Orchestrator | what was made, what is proven, what is not |

You are asked twice: when you agree on the goal, and before anything goes live. Small work skips steps that add nothing. No work skips the checks, the review or the proof.

## Where this goes further than the spec

| Subject | The spec | Daychain |
|---|---|---|
| When is it done | what an agent reports, scored by a model | proof per numbered behaviour, refused by code when missing |
| Moving between steps | plain language, judged by a model | the same, inside gates the engine enforces |
| Models | one per worker | a ladder per worker, chosen on measured results |
| Failure | left to the runtime | tries, rescue, limits on growth, recovery after a crash |
| Money | not covered | limits per day, goal and task, subscriptions included |
| Trust in shared parts | they run with your permissions | pinned, compared, and weaker protections wait for you |
| Network, when nothing is said | the runtime decides, open is allowed | closed |
| People | gates for approval | who decides what, and a record of what was decided without you |

Everything in the right column that needs writing down goes under `x-daychain`. A factory stays a valid Open Factory Spec factory, so nobody is locked in.

## How sure we are

These opinions come from a talk by a team that runs a factory at scale, from public work of others, and from our own runs, including the ones that went wrong. They are not laws. What the factory already does today, and what it only shows, is in [Daychain as a framework](framework.md). Opinions 5, 11 and 16 are the least tested in our own engine. When measurements disagree with this page, the page changes.

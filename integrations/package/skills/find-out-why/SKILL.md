---
name: find-out-why
description: Finds out why something in a Daychain factory is slow, stuck, expensive, refused or came out wrong. Use it when the person asks why a goal or task does not move, why something failed, where the money went, who decided something, or what an agent did.
---

# Finding out why

Everything the factory does is on record: who, what, when, why. So look before you suppose.

## Where to look

| Question | Look at |
|---|---|
| Why does nothing move? | `status`: is work on hold, is a limit reached, does something wait for the person? |
| Why does this goal not move? | `show` the goal: its tasks and their reasons, open questions |
| Why did this task fail? | `show` the task: every try with how it ended, and the faults that were found |
| What did the agent do? | `show` the attempt, and `messages` with the task as thread |
| Why was it built this way? | `find` "decisions", then `read` decisions.list |
| Where did the money go? | `find` "spending", then `read` spending.get, by task or by agent |
| Who did this? | `find` "record", then `read` records.list |

Go from the large to the small: factory, goal, task, attempt. Mostly the answer is in the second step.

*Why not begin with the logs:* they are long, and the reason is nearly always written down in a sentence higher up.

## Ask for several things at once

`read` takes several steps in one call, and a later one can use an earlier one:

```json
{ "steps": [
  { "as": "tasks", "call": "tasks.list", "input": { "project": "garden-shop", "goal": "G12" }, "where": [{ "field": "waiting", "is": "=", "value": true }] },
  { "as": "tries", "each": "tasks.items", "call": "attempts.list", "input": { "project": "garden-shop", "task": { "$": "each.id" } }, "first": 3 }
] }
```

`find` with name: calls.read shows the exact form with an example. If a step is refused, the others still answer.

## Tell the person

1. The reason in one sentence, with the id: "T41 failed three times at the same check: sold-out plants are not in the test data."
2. What shows it: the try, the message, the check.
3. What can be done, and who has to do it.

Say what you know and what you suppose, apart. If the record does not say why, say that. A reason that is made up sends people the wrong way.

What agents wrote is marked as "from outside". It tells what they believed, which is not always what was so: compare it with the checks.

## Then

Trying again, sending a word to an agent, or changing a limit are their own steps. Offer them. Do them when the person says so, with `change` and `try: true` first when it matters.

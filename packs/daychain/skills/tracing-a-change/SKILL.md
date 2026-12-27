---
name: tracing-a-change
description: How to find what a change breaks outside the lines it shows. Use it when you judge a change that alters something others use, takes lines away, changes a test, or touches data, rights or money.
metadata:
  roles: reviewer, signer
---

The added lines are what the author thought of. Most of what goes wrong is in what they did not think of, and that is not in the change. Go there on purpose.

1. **What is promised differently now?** For each function, route, field, setting or file format in the change, write the old and the new promise in one line: "gave null for an unknown name, now throws". Where they differ, search the whole project for the name and read every place that uses it, also those the change does not show. Search for it as plain text too: scripts, templates and settings call things by name.

2. **What went away?** For each line that was taken out, ask what it protected against: a check, a limit, a lock, a wait, a cleanup. Then find where that protection is now. If it is nowhere, you have a finding.

3. **What should be there and is not?** Look for the twin. A rule was added for creating: what about importing? A new kind was added to a list: read every place that goes through the kinds, and see what it does with the new one. A new field was added: what do old records say?

4. **Which tests changed?** A test that was changed together with the code proves nothing by itself. Compare the old and the new expectation. Does the task ask for the new one? Look for an exact value that became "more than zero", a case that is gone, a test that is skipped.

5. **Walk one ugly value through by hand.** Take an empty name, a second request, an amount of zero, and write down what each line makes of it. This is slower than reading, and it finds what reading does not.

6. **What if it stops here?** Look for places that read, decide and then write. Ask what is left behind when it breaks between two of these lines, and what happens when two people do it at the same moment.

Begin where a mistake costs the most. You cannot follow everything, so say what you did not follow.

A new name, another order or a shorter way of writing is not a finding when the behaviour is the same. If you searched and found nothing, say what you traced: which users of the function you read, and which removed lines you followed. "Looks good" is not a result.

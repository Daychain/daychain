---
name: handing-over
description: How to hand work to the next colleague so that they can continue where you stopped. Use it before you call finish, and always when you stop with something unfinished or blocked.
metadata:
  roles: planner, tester, coder, senior, rescuer
---

The next person starts with an empty head. They get your handoff and the work itself. Write what they cannot see from the work.

- **Summary.** Two or three sentences: what is different now, and the one decision that matters most, with its reason. "I kept the old route because the mobile app still calls it."
- **Done.** Results, each checked. Not "worked on the parser" but "the parser accepts quoted commas; `check test` passes".
- **Not done.** Everything the task asked for that is not there, one line each, with the reason. An empty list is a claim that nothing is missing, so go through the acceptance points once more before you leave it empty.
- **Issues.** What you noticed and did not fix: what it is, how bad, and what you would do about it.
- **Files.** The ones you changed, and any the next person has to read first.
- **Next.** The single first step you would take tomorrow, exact enough to start with. "Make `importRows` return the failed line numbers; the last failing test waits for that."

What you tried and gave up on is worth more than what worked. Name the approach and the result that ended it, so nobody repeats it.

Say what you know and how you know it. "The check passed" means you ran it after your last edit. If you did not, write "I did not run the check after the last change". The engine keeps its own record of every command, and the next person sees both.

If you are blocked, name the exact thing you need and who can give it. "The task asks me to change `api/schema.json`, which I may not write. I need that path, or the schema change as its own task first."

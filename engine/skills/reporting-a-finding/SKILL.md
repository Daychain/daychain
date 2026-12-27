---
name: reporting-a-finding
description: How to report a problem so that a colleague can fix it without asking you anything. Use it when you review a change, try out the product or run into a fault outside your own task.
metadata:
  roles: reviewer, signer, user_tester, tester, rescuer, explorer
---

Your colleague has your text and nothing else. A finding they can act on answers four questions.

1. **Where.** The file and line, or the screen and the step. One place, the one where the fix probably goes.
2. **What happens, and what should.** Both, as facts. "Saving an empty title answers 200 and stores the item. The contract says it is refused with a message."
3. **An example that shows it.** The exact input, command or clicks, and the exact output you got. If you have not seen it happen and worked it out from reading, say so: "I have not run this."
4. **How bad.** Blocker: data is lost, something is exposed, or an agreed behaviour does not work. Major: it goes wrong in normal use, but there is a way around it. Minor: everything else.

Before you send it:

- Try to prove yourself wrong once. Read the caller, or run it again from a clean start. A wrong finding costs a colleague a whole attempt.
- If you cannot give an example that goes wrong, it is a preference. Leave it out, or say plainly that it is one and does not block.
- One problem per finding. Two symptoms with one cause are one finding.
- Report everything you found at once. A second round for something you could have seen the first time costs as much as the first.
- Suggest a direction if you see one, and leave the choice to the person who fixes it.

Poor: "Error handling in the save route could be more robust."

Good: "In `src/items.ts:42` a failed write is caught and the route still answers 200. I filled the disk quota, saved 'milk', got 200, and after a reload the item was gone. It should answer an error and keep the text in the field. This is a blocker: people lose what they typed."

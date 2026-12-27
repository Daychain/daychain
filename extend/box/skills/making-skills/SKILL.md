---
name: making-skills
description: How to write a skill that other agents find, open and can use. Use it when the same thing had to be worked out several times, or when you are asked to make or mend a skill.
metadata:
  roles: senior
---

A skill earns its place when somebody does something differently because of it. What a good agent does anyway does not belong in it.

1. **Begin with what went wrong.** Take the real cases: what did they not know, and what did they do instead? If the cases have nothing in common, there is no skill in them. If an existing skill already says it, find out why nobody opened that one. Do not write a second.

2. **Find the answer where it is true:** in the code, the scripts, and the last times somebody did it. Documents may be old, so compare them with what is really there. Do it once yourself, by your own steps, and write down the commands as you ran them. Leave out what you could not check, or say that you could not.

3. **The description decides whether it is ever opened.** Agents see nothing else until then. Say what it tells, then when to open it, in the words that a task would use: "How release notes are written here. Use it when a task asks for notes or raises the version." If it is too wide, it is opened for nothing. If it is too narrow, it is never opened.

4. **The text** follows the order of the work.
   - Each step says what to do and how to see that it worked. Add the reason where it is not plain.
   - Exact names, paths, commands and numbers. "Run `bun run notes v1.4.0`", not "run the script".
   - One example of a good result. One of a bad result, if the difference is easy to miss.
   - The exceptions. They are what agents guess wrong.
   - What to do when it does not fit.

   Leave out introductions, virtues such as "write clean code", history, and whatever a check finds anyway. One to two screens are enough. Put what is rarely needed into a file beside it, and say in one sentence when to open that file.

5. **A small program** belongs to it only when the steps are always the same and a mistake is easy. It takes its input as arguments, says what it did, touches nothing else, and needs no network and no key. Run it once with good input and once with bad.

6. **Never in a skill:** keys, names of customers, an order to skip or soften a check or a review, or somebody else's text.

7. **Try it on somebody who knows only the task.** Did they open it? Where did they stop? Mend that place. Then take out every sentence whose loss would change nothing.

The file is `skills/<name>/SKILL.md`. The name has small letters and dashes and is the same as the folder:

```
---
name: release-notes
description: How release notes are written here. Use it when a task asks for notes or raises the version.
metadata:
  roles: coder
---

1. ...
```

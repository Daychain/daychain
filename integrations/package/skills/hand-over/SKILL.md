---
name: hand-over
description: Hands the work of this session to a Daychain factory so that it goes on there, or takes finished work of the factory into this folder. Use it when the person wants to stop here and let the factory finish, when a session gets long, or when they want the factory's result on their computer.
---

# Handing work over

## From here to the factory

The factory knows nothing of this session. What you do not write down is lost.

### 1. Write it down

- **Title:** what should be true at the end, in one sentence.
- **Text:** what the person wants, what is left, what you tried that did not work and why, what they decided. Name files where it helps.
- **What works already:** one line for each thing. Only what you saw working.

*Why what did not work:* otherwise somebody pays for the same wrong turn again.

### 2. Send it with the changes

In a terminal, in the folder of the project:

```sh
daychain work:hand-over "Results are sorted by how well they fit" \
  --text "The box and the search are there. Sorting is missing. Sorting in the page was too slow with 5,000 plants." \
  --done "Search finds Latin names" --show
```

`--show` lists the files that would go along and sends nothing. Show that list to the person. When they agree, run it again with `--yes` instead of `--show`.

It takes your commits and what is not committed yet, compared with the main branch. The folder stays as it is. Files that look like secrets never go along.

*Why ask first:* these are the person's files, and they leave this folder.

The factory's planner, tester and coder begin with these changes, and they are checked like any other work. When the work is on a branch of the project's own repository already, name it with `--branch` in place of the patch.

Without a terminal: `find` "hand over", then `change` with work.hand_over. Then only the words go along.

### 3. Say what became of it

The answer names the new goal. Tell the person its id, and that it goes on without this session. Then stop working on it here, or two will do the same.

## From the factory to here

`daychain result` puts the finished work into this repository as a branch of its own, and the person's files stay as they are.

To do one piece here in place of the factory's agents, take it:

```sh
daychain work:take T41 --hours 4      # nobody else works on it until then, and its branch is here
git switch daychain-T41
daychain work:return T41 --text "What I did, and what is left"
```

An agent that works on it at that moment is stopped, so ask the person first. What you give back is checked and reviewed like any other work. A piece that is not given back is free again after its time.

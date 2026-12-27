# Trouble

What does not work, in three parts and with one button: what still works, what we do, what you can do.

| Where | Use |
|---|---|
| Under the top bar, for the factory you are in | `<BarLine ways={ways} onAll={…} on={page} />`. It shows nothing when nothing is wrong, and never two |
| A page of which nothing is known because the factory does not answer | `<Away ways={ways} />` |
| A page that shows what was last heard | `<OldNote />` above it |
| A button that changes something | `off` of `useDoing()` in `../goal/use.ts`, which also knows who may do it |
| Everything that is wrong at a factory, or with one project | `<Troubles project={id} ways={ways} />` |
| One trouble | `<Trouble of={trouble} ways={ways} />` |

`ways` opens the pages where something is put right: `{ vault, models, computer, project, signIn }`. The button of a page that you leave out becomes "Try again now".

The sentences stand in `words.ts`, one entry for each first word of a trouble's id. A trouble that is not in the list shows what the service says of it.

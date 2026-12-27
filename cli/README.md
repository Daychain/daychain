# The daychain command

Everything Daychain can do, typed or called by a script. It sets up a factory, starts it, gives it work, answers it and changes it. What a factory is, is in [Daychain as a framework](../docs/framework.md); reading and writing its files, and finding out what a project is made with, is the work of `factory/`. This folder holds what a person meets: the list of commands, the help, the questions, the words on the screen and the exit codes.

```sh
cli/bin/daychain init        # from the sources, needs Bun
cli/bin/build                # one program with everything in it: cli/dist/daychain
```

That one program is the command, the service that `daychain up` starts, its engines and the pages of the app. It needs nothing beside it. Daychain.app carries the same file, as `Contents/MacOS/daychaind` and as `Contents/Resources/bin/daychain`; on a server it is `/opt/daychain/bin/daychain`. Under the name `daychaind` the words `help` and `status` are the service's own.

`daychain path:add` makes it known in your terminals: a link in a folder where they look already, and only when there is none two lines in the settings of your shell. It shows both first. `path:remove` takes them back.

Always start it with `bin/daychain` and not with `bun src/main.ts`. Bun reads `.env`, `bunfig.toml` and `tsconfig.json` from the folder it is started in, and the last two can run code from there. That folder may be a stranger's project.

## Finding a command

There are about two hundred, so `daychain list` shows the daily ones first and then the groups. `daychain list <group>` shows one group, `daychain help <command>` one command with an example, and `daychain help <words>` looks through all of them for what they do. A word that nobody knows gets the nearest command as an answer, never one that takes something away. `daychain completion zsh`, `bash` or `fish` prints what makes the tab key complete commands, options and names of factories, and says where to put it.

All of that is made from one list, `everyCommand` in `src/all.ts`. It joins three sources: the commands written by hand in `src/commands.ts`, those of a server when the program runs on one, and one command for every operation of `api/operations`, through `integrations/src/commands.ts`. An operation that is added there has its command, its help, its place in the search and its completion, and nothing is typed here.

## For people and for programs

| | At a terminal | Without one |
|---|---|---|
| Nothing given | asks, with an answer already selected | shows what it would do, writes nothing, ends with 3 |
| `--yes` | takes the recommended answers and writes | the same |
| `--json` | one JSON object, asks nothing, writes nothing | the same |
| `--yes --json` | writes, and prints one JSON object | the same |

Every question has an option. The owner's yes has none: it is a code that a person types after `daychain trust`. The first time that shows how every protection stands, and of Daychain's own long texts only what this factory has different; `daychain trust --all` shows every line.

A script can rely on the exit code, and on nothing else for deciding what happened. They stand in `src/trouble.ts`, and `daychain list --json` has them too.

| Exit code | Means |
|---|---|
| 0 | done; for `check`: the files are in order, also when they still wait for the owner's yes |
| 1 | something has to be put right: an error in the files, a part that Daychain cannot run, something missing on this machine |
| 2 | the command was written wrongly, or an answer is missing |
| 3 | it needs a yes that it did not get: `--yes`, or the owner's own in `daychain trust` or at the factory. Nothing was changed |
| 4 | not yet: it still runs, or waits for something, when the time that was given is over |
| 5 | the factory does not answer |
| 6 | undone: it was started, did not work, and everything is back as it was |
| 7 | it stopped halfway. The same command again goes on from there |
| 130 | the person stopped it; nothing was changed, unless it says so |
| 141 | whoever read the answer went away while the command was still at work, as `head` does |
| 143 | its window was closed during a question, or it was ended from outside |

With `--json` every command prints one object of this form on standard output, also when it goes wrong:

```json
{ "ok": true, "command": "goals:list", "code": 0, "data": { }, "error": null }
```

`command` is its whole name, also when a short one was typed. `code` is the exit code. `data` is what this command answers. `error` is `null` or `{ "message": …, "next": … }`: what is wrong, and what to do. What belongs to the call and not to the answer stands beside them, when there is any: `factory` and `project`, `ask` when the owner has to agree, `job` for work that goes on, `problems` in the files of a factory. The one place that makes it is `src/answer.ts`.

A long answer arrives whole, however slowly it is read. `daychain … | head` ends quietly when `head` has seen enough, with the code of the work that was done. When the disk is full, or a file may not grow, the command says that the answer is not whole and ends with 1.

## On the screen

Arrow keys and Enter; Esc goes back one question with your answer still there; Ctrl+C stops. Files are written all together at the end, and put back when one of them fails. Only a machine or a command that is ended by force in that very moment can leave a few files with `.daychain-` in their names; the next run names them. `--plain`, `DAYCHAIN_PLAIN=1` and `TERM=dumb` give plain lines and numbers instead, for a screen reader. `NO_COLOR` and `--no-color` take the colour out; the choice then still has its `>`. Text from files is never sent to the terminal as it is: control and hidden characters are written out.

## What `init` finds by itself

It reads the names of files and a few manifests. It runs nothing, opens no `.env`, and follows no link.

| Language | Known package managers and tools |
|---|---|
| JavaScript, TypeScript | npm, pnpm, Yarn 1 and newer, Bun, Deno, workspaces of each |
| Python | uv, Poetry, PDM, Pipenv, pip; pytest, unittest, Django, FastAPI, Flask, Streamlit |
| Go, Rust | modules, `go.work`, Cargo workspaces |
| Ruby, PHP | Bundler, Rails, RSpec; Composer, Laravel, PHPUnit, Pest |
| Java, Kotlin | Maven and Gradle, with or without a wrapper; Spring, Quarkus, Ktor |
| .NET, Elixir, Swift | solutions and projects; Mix, Phoenix; Swift packages, Vapor |

A project one folder down is found too. When there are several, it takes the largest and names the others, also those in a language it does not know. What it does not know it says, and `--check`, `--start`, `--port` and `--image` fill in. A computer of the factory runs Linux and needs Perl in its image, so Xcode and Android projects have no image, and PHP has no ready one.

The images are the usual ones by name. Nobody has started a computer from each of them: Node, Python and Rust are the ones the engine uses in its own tests.

Models are found by the names of programs on the `PATH` and in the usual folders of macOS and Linux, and by the names of files that Ollama keeps. No model program is started and no sign-in is read. Any other model can be named with `--model`: `--model codex` is the usual model of that program, and `--model name/model` one of a provider. Before the first question the command runs `git --version`, because a factory needs git. `daychain doctor` does start the model programs, with `--version` and their own question whether somebody is signed in. It asks an address for its models only when it is a usual one of this machine, or when the owner has agreed to the factory that names it.

## Working on it

`bun test` and `bun run typecheck`. The questions are tested in a real pseudo-terminal (`test/screen.ts`), and everything works on the real `factory/`, in temporary folders with a home of their own. No test uses Docker, a model, a sign-in or the network, except that `doctor` asks the usual local addresses of this machine for a list of models.

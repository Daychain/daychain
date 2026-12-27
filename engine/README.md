# Daychain engine

The engine takes one approved factory and one repository, and turns goals into changes that others have checked. It writes down what done means, cuts that into tasks, has the tests and the code written by different sessions, runs the checks, has another model review the change, merges it, and tries out the finished product.

## What runs today

- `engine/bin/engine.ts` runs one engine for one repository of an approved factory, on macOS and on Linux. It can be built into one program: nothing is read from beside the source.
- Work goes onto the branch that the factory names, `agents` by default. The engine pushes nothing, and it never touches the folder in which you work.
- After a crash or a hard stop, the next start removes what was left behind and goes on with the same goals. A step that was cut off is done again, and a merge never happens twice.
- `engine/bin/validate.ts` tries out a finished product on its own, without a factory.

[What is not there yet](#what-is-not-there-yet) is a list of its own.

## Start an engine

You need Bun, Git, Docker 26 or newer with the image of your project's runner, and a model: a program that is signed in, a key, or a model on your own machine. The sandbox around model programs needs [a recent Linux](#the-fence-around-model-programs).

First make a factory in your project with `daychain init`, and say yes to it. `daychain trust` shows what still waits for your yes, and `daychain check` what is not right yet. Then:

```sh
bun engine/bin/engine.ts path/to/project/.daychain
```

It runs in the foreground until you stop it with Ctrl-C or a TERM signal. Steps that run are ended in good order and go on at the next start.

| Option | Meaning |
| --- | --- |
| `--project` | Which project of the factory, by its name in the factory. Needed when there is more than one: each has an engine of its own |
| `--home` | Folder of Daychain on this machine. Approvals and factory-wide holds are kept there. `DAYCHAIN_HOME`, or `~/.local/state/daychain/control` |
| `--state` | Folder of this engine alone: its record, the proof of every trial, its merges. A folder below `engines/` in the home folder |
| `--socket` | Where it answers. `engine.sock` in its own folder. At most about 100 letters |
| `--zone` | The time zone whose midnight starts a new day for the daily limit, for example `Europe/Amsterdam`. The zone of the machine otherwise |
| `--computers-mb` | Memory for all sealed computers together. 40% of what Docker has otherwise |
| `--pool` | A name. Engines with the same name share that memory. All engines on a machine do otherwise |

| Exit code | Meaning |
| --- | --- |
| 0 | It was stopped, and everything is on record |
| 75 | Another engine works on this repository, or answers at this socket. Trying again later can help |
| 78 | The factory, its approval, a secret or the machine has to change first. The text says what |
| 1 | Something unexpected |

A model that cannot be reached or is not signed in, or Docker that is not running, does not end the engine. It says so, holds the work, looks again by itself and goes on.

**Model programs.** `claude`, `codex` and `pi` are looked for on the PATH. `DAYCHAIN_CLAUDE`, `DAYCHAIN_CODEX` and `DAYCHAIN_PI` name another place. `DAYCHAIN_CODEX_HOME` and `DAYCHAIN_CLAUDE_HOME` name the folder with the sign-in that agents use. For Codex that is `codex` in the home folder on a Mac and `~/.codex` on Linux.

**Keys and secrets.** A factory holds only names. The value comes from the file `secrets_<NAME>` in the folder `$CREDENTIALS_DIRECTORY`, which is how systemd hands them over, or from the environment variable `<NAME>`. A project's own secrets go only into the computer in which the finished product is tried, never into one in which code is written.

**Talking to it.** The socket is private to your user and speaks HTTP:

```sh
curl --unix-socket "$SOCKET" http://engine/snapshot
curl --unix-socket "$SOCKET" http://engine/actions -d '{ "actor": "person:ana", "action": { "kind": "goal.create", "title": "Count what is left", "body": "...", "origin": null } }'
```

`src/serve.ts` and `src/look/serve.ts` begin with a list of every address that tells the rest. The actions are in `src/contract.ts`.

For a program say `"actor": "program:<id>"` and `"for": "person:<id>"`. It may do what gives work, and is refused with `needsPerson` where a person has to decide. `"yes": "person:<id>"` says that one did. `"try": true` answers what would become of the action and does nothing. `"once"` is a name for the call: sent again, it gives the first answer and does nothing twice.

**Writing to a colleague.** `turn.deliver` brings what a person wrote to one colleague, by the seat she works in. Somebody at work reads it with the next result of a tool and answers in a sentence. For somebody who is free, who judges, or who is in a step longer than 20 seconds, a short session answers from the record. What became of it stands in `GET /turns?after=`, and what colleagues say to each other in `GET /exchanges?after=`. In both, `after` is the highest `change` you have seen. `work.hold` keeps a colleague waiting at her next step, `exchange.stop` ends a talk between two, and `message.forget` removes words for good. What this engine can do of it stands in the snapshot under `can`, and who is held under `held`. The forms are in `src/talk/types.ts`, and why it works like this is in [docs/messages.md](../docs/messages.md).

Talking has money of its own, `talk` in the factory, and counts in the limit of the day. It never counts for a task or a goal.

Whoever can open the socket can do everything a person can, so put a service with sign-ins in front of it before others get near it.

## What the factory decides

The engine reads the approved copy and nothing else. A file that was changed since, in the project or in the factory, does nothing before a person said yes to it.

- **When the factory changes** while the engine runs, nothing new starts. The running steps end, and the engine goes on with the new one by itself. When the yes is taken back, it holds still.
- **What workers are told.** The text, skills and manner of each worker come from the factory. The engine puts its own rules before them and its own protections after them, for every step and also for the ones that only judge. No text in a factory takes them away.
- **Skills** of a judge have to name that role. One that names nobody goes to those who make things, and the record says which skills a session opened.
- **Where people are asked** is what the blueprint says: about the list of behaviours before anything is planned, before a merge, or not at all. What belongs to people by itself always waits for one: promises to customers, law, data, weaker protections and going live. So does a change that the factory's own instructions are part of.
- **What a person agrees to** is a few plain sentences on what changes for people, how open points of the wish were read, and the list of behaviours. The question names what it may cost, and the limit of the day when that is lower. How the wish was read is part of the list and of its digest: whoever plans, tests, builds, reviews, signs or tries the product goes by it.
- **Changes without a test** are only possible for the paths in `untested`.
- **A limit that was changed while it ran**, such as the money for a day, counts until the factory itself names another one.

## When something turns out wrong

The engine settles these by itself. A person is asked what the product should do, never how it is built.

| What | What happens |
| --- | --- |
| The checker objects to the list of behaviours | The planner puts it right. What a person has read and left as it is, is not argued about again |
| A reviewer finds a defect that would send the work back | The same model looks at it once more in a new session. A finding that does not hold is kept on record as rejected and costs no new attempt. What a signer finds always stands |
| The product does already what a task asks | The tester hands its tests over with a small change for each behaviour that takes it away. The machine makes each change in a fresh computer and the tests have to fail. Then only the tests are merged, and the task says that nothing was built |
| A change takes away a test that was there, skips it or lets it check less | The reviewer is told, and a signer has to agree, when there is one who may. When there is none, the record says that only the reviewer looked. The end of the goal names each such test. The engine sees this in the usual languages. A check that stays and now asks for something else is for the reviewer to see |
| The same step is refused twice for the same reason | It does not start a third time in the same way. Tests go to a rescuer. Code goes to the next model, and to a rescuer when there is none |
| Two agreed behaviours contradict each other, or an example in one is worked out wrong | A rescuer may put the words of that behaviour right, once for each. A reviewer has to confirm that they contradict, and that the new words are still what the person asked for. The yes of the person stays, and the decision is on record |
| None of the tasks of a goal could be finished, or some behaviours belong only to tasks that were set aside | The product is tried anyway. When every behaviour holds and nothing was merged, the goal is done and says that the product did this already. What does not hold is planned once more, by a planner who is told what was tried and what came of it, unless only the surroundings failed. After that the goal ends and says what was tried and what is missing |
| A model answers with nothing: no words, no step, no tokens | It counts as a fault of the provider, not of the work. The step waits or another model takes it |
| The credit is used up, the key is refused, a limit of the provider is reached, or it cannot be reached | The work waits for as long as that lasts. The state says in one sentence what it is and what helps. What the provider said word for word stands at the attempt |
| Not everything could be proven when the product was tried, or the model fell away halfway | Only what is not proven is tried again, as long as the product and the agreement are the same |
| Nobody can try a behaviour with what there is | It is written so that somebody can. When that is not possible, the project's own tests show it, and the record says so |

What a user tester cannot do is not agreed on in the first place: a second browser window, for example, or a log of a product that has no service.

A person can step in at any of these places, and so can a program that works for one. What the engine then does with the work that is running at that moment is the first thing in each file of `src/core` below. "A person" means that a program is refused with `needsPerson`.

| Action | What it does | Who decides |
| --- | --- | --- |
| `goal.change`, `goal.move`, `goal.pause`, `goal.resume`, `goal.finish` (`goals.ts`) | Another wish, another budget, another place in the row, a rest, or accepting what is there | A person gives more money, changes words that were agreed, lifts the rest that a person set, and accepts work of which not everything was proven |
| `contract.propose`, `contract.agree` (`agreement.ts`) | Changes the list of behaviours, before and after it was agreed | A person agrees |
| `task.change`, `task.split`, `task.depend`, `task.assign` (`tasks.ts`) | Changes one piece of work, cuts it in pieces, puts it behind another one, or names the model | Both |
| `work.take`, `work.return` (`claims.ts`) | Somebody makes a piece themselves. It goes through the same checks and the same review | Both |
| `change.refuse`, `change.undo` (`back.ts`) | Sends a change back with notes that reach its maker, or takes merged work out again | A person takes work out |
| `finding.settle` (`findings.ts`) | Says that a fault is dealt with or is none. It approves nothing: when nothing else holds the change up, it goes through the checks and the review again as it is | A person, unless it is minor |
| `question.correct`, `question.withdraw` (`answers.ts`) | Another answer, as long as nobody began anything with the first one. Or none: whoever asked goes on without it | A person changes an answer. A program takes back what is about the way to go, for goals that it began |
| `check.run` (`checks.ts`) | Runs one check of the recipe on the branch or on the change of a task. `GET /checks/:id` has what it said. It decides nothing | Both |
| `budget.person` (`people.ts`) | The most that all goals of one person may cost in a day, those of their programs too | A person makes it higher |
| `breaker.reset` (`src/route/breaker.ts`) | Tries a model again that is left alone after faults. One attempt goes out first | Both |
| `memory.adopt`, `memory.dispute`, `memory.restore` (`src/memory/actions.ts`) | Takes a draft over, doubts a note, or brings an earlier version back | A person, for what every agent is told and for what a person decided |

## Holds

A hold keeps new steps from starting. Each has a reason, and only what fits the reason takes it away. Several can stand side by side.

| Reason | Set by | Goes away |
| --- | --- | --- |
| `person` | somebody who paused | when a person says go on. Nothing else ever lifts it |
| `integrity` | a record that does not match itself, or a branch of the agents that somebody moved | when a person who looked says go on |
| `restored` | a file `restored` in `holds/` of the home folder, after a backup was put back | when a person says go on |
| `update` | a file `update` there, or a factory that was changed or lost its approval | when whoever put the file there takes it away, or a factory is approved again |
| `moved` | a file `moved` there, when the factory goes on in another place | never here |
| `credentials` | no model can be used | by itself, once one can |
| `environment` | the machine: Docker, the disk, the same fault again and again | by itself, once a new look finds nothing wrong |
| `limit` | the money or the model time of the day is used up | by itself at midnight, or when the limit is raised |

The files are looked at before the first step of a start, so an engine that starts on hold asks no model and makes no computer. `working` in the snapshot is the number of steps that still run.

## Several engines on one machine

Each engine has its own folder and its own name, which is on everything it makes in Docker. It removes only what carries that name, so two engines leave each other's computers alone.

They share one amount of memory. What a computer takes is written on its volume in Docker, so engines of different users see each other, and a crash loses nothing. Give all of them the same `--computers-mb`.

Engines with a `--pool` of their own share an amount of their own, and all pools together keep to one more limit: 40% of what Docker has for an engine without `--computers-mb`, and 80% for one with it, or its own amount when that is larger. So two factories cannot fill the machine together, but one may wait for the other. A step holds one computer at a time and waits when there is no room. Who has waited longest goes first. A small computer may pass a large one that does not fit yet, but for two minutes at most. A computer that a killed engine left behind keeps its place until that engine starts again, or until its time is over.

## Which models do the work

Any model, from any provider: one for everything, or another for each role. The engine gets them from the factory, in this form:

```yaml
providers:
  here: { speaks: openai, url: "http://localhost:11434/v1", local: true }
  house: { speaks: anthropic, url: "https://models.example.org", key: HOUSE_KEY }
models:                          # only what a provider does not say itself
  here/qwen3-coder: { contextTokens: 64000 }
roles:                           # for each role a list, the cheapest first
  default: [{ harness: pi, provider: here, model: qwen3-coder }]
  reviewer: [{ harness: claude, provider: house, model: big-judge, effort: high }]
judges: other-model              # or same-model
budgets: { dayUsd: 20, dayMinutes: 480 }
```

**The program.** `harness` is the program that runs the model. Without a `provider` it uses its own sign-in.

| Program | Provider that speaks | Its own sign-in |
| --- | --- | --- |
| `claude` | `anthropic` | yes |
| `codex` | `openai`, with the Responses API | yes |
| `pi` | `openai` or `anthropic` | no, it always needs a provider |

An empty or missing `model` leaves the choice to the program. An empty or missing `effort` leaves it to the model. Claude Code always sends an effort of its own.

**Keys.** `key` is the name of a key, never the key. [Start an engine](#start-an-engine) says where its value comes from. The key goes to the one program that needs it. It is taken out of every error, and it is never stored. When a key is missing, the engine names it and starts the work once it is there.

**What is known about a model.** The engine asks each provider for its list of models and reads the size of the context and of an answer, the price, and whether the model sees pictures. What the provider does not say comes from `models`. What nobody says gets careful values: 32,000 tokens of context, 4,000 for an answer, no pictures, price unknown. A smaller context in `models` than the provider names counts, and so does a shorter answer. Briefs and questions are cut to fit the model. A change under review is never cut: a reviewer that cannot read it whole does not get it, and when nobody can, the task is made smaller. A model that takes in less than 12,000 tokens is refused at the start.

**Who may judge.** With `judges: other-model`, the default, nobody reviews, signs or checks what the same model helped to make, whatever provider it comes from. Work never goes to a model that would leave nobody to judge it. When the chosen models leave no judge at all, the engine does not start and says which role needs another one. With `judges: same-model`, one model can do everything. It then judges in a new session that knows nothing of the first one. Another model is still preferred. When the same model did judge, the commit says so (`Judge: ...`), and so do the task and the decisions.

What this rests on:

- **Names.** Two models are the same when their names are, without prefix, date and tag. One model behind two different names counts as two.
- **What the provider says.** When it names another model than the one that was asked, that one counts too: as an author, and as a judge whose verdict does not count when it did the work. Claude Code and pi pass that name on. Codex does not say which model answered.
- **Trust in the provider.** One provider can answer for maker and judge alike, and nobody outside can see that. So a judge comes from another provider, or another sign-in, than the work whenever there is one that is free. With one provider for everything the engine works all the same, and then the review is worth as much as that provider is honest.

**What it may cost.**

| Price | What holds the work back |
| --- | --- |
| known | dollars: per day, goal and task |
| unknown, or the provider says that it is free | minutes: `dayMinutes` of model time per day, for all such models together. The record shows the price as unknown, never as zero |
| `local: true` without a price in `models` | neither, because it is your own hardware |

When both the provider and `models` name a price, the higher one counts, each for what is read, read again and written.
Minutes and turns per attempt, and the number of attempts, hold for all of them. Time is added up every ten seconds, so a day can go over by that much.

The dollars are what the engine works out from the price and from the tokens that the provider reports. It is not a bill. The amount is too high when nobody names a price for what a model read before, because then that counts like everything else. It is too low when a provider reports too few tokens. Only when one says that it read next to nothing of a long question is that not believed, and the length of the question counts. When a provider changes a price during the work, the record says so, and what is already counted stays.

**Side by side.** Failures, results and costs are counted for each provider apart, so when one is down the same model from another one goes on. A provider with `local: true` does one thing at a time. `slots` sets another number, for any provider.

**A short trial.** `tryModel` in `src/harness/trial.ts` asks a model to read a file, change it, run a check and finish, with the real tools and three small files in memory. It tells in one sentence what worked. `choiceFaults` in `src/judges.ts` tells what is wrong with a choice of models. Both are meant for a setup command, and neither decides anything.

## What a computer is

A computer is a disposable, locked-down container with a copy of one project in it. The engine builds the project there, starts its services, runs commands and opens its ports. The original folder is never mounted, so nothing inside can change it. When a computer is destroyed, its containers and its volume go with it.

**Set up once.** When the set-up commands took more than three seconds, what they made is kept on a volume of its own, and the next computer gets a copy of it. The engine keeps one only from a project as it stands on the branch, without the open change of a task, before anything else ran in it, and never when the set-up could see a secret. No computer ever gets the kept volume itself, so nothing that one task did reaches another. It is used only while the image, the commands and every file that they read are the same. At most two are kept, for six hours, and they go when the engine stops.

The interface is in `src/computer/contract.ts`. There is one driver so far, `container`, which needs Docker 26 or newer.

## The recipe

The runner of a factory says how a project is run, and the engine gets that in the form below. `engine/bin/validate.ts` works without a factory and reads it from `.daychain/computer.yaml`:

```yaml
image: node:26-bookworm-slim     # must already be on this machine
workdir: /work                   # the default
setup:                           # run once, in order
  - [npm, ci]
services:                        # what makes up the product
  - name: web
    command: [node, server.js]
    port: 3000
    ready: /                     # answers below 500 when ready
    readySeconds: 20
checks:                          # commands that agents may run by name
  test: [npm, test]
env: { NODE_ENV: development }   # plain settings only
secrets: [API_TOKEN]             # names only
allowHosts: [registry.npmjs.org] # a request, which a person has to approve
limits: { memoryMb: 512, cpus: 1, pids: 256, minutes: 30, diskMb: 4096 }
```

Only `image` is required. The image must contain `perl`, `sh`, `tar`, `sleep` and `head`, as the usual Debian images do.

A command-line product is tried by the names its `package.json` gives its commands under `bin`.

The project's files are copied in without `.git`, `node_modules` and `target`. Files that usually hold sign-ins or keys, and settings files with something that looks like a key, stay behind too, and a validation prints which ones. So does a file above 100 MB: the record names it, and everybody who works on the project is told. A project of more than 1 GB, or one with two file names that differ only in letter case, pauses its goal before anybody is asked or paid, and the reason says which file and what to do.

## How to run a validation

An engine does this by itself for every finished goal. To try out a product without one, you need Docker, a model, and the Chromium that belongs to the installed `playwright-core` (`bunx playwright-core install chromium`).

Write down the behaviours that must hold. `fixtures/web-list.contract.yaml` is an example. Then run:

```sh
bun engine/bin/validate.ts path/to/project --contract behaviours.yaml --harness codex --model <name>
```

| Option | Meaning |
| --- | --- |
| `--harness`, `--model` | The program and the model that do the testing. `--help` shows how to use a provider of your own. |
| `--evidence` | Where the proof is kept. The default is `./evidence`. |
| `--allow-host` | Approves one host that the recipe asks for. Can be given more than once. |
| `--zone` | Where the people of the product live, for example `Europe/Amsterdam`. The default is the zone of this machine. |

The exit code is 0 when everything holds, 1 when something does not, 2 when something is not proven, when nobody can try it, or when the run could not start, and 130 when it was stopped.

For each behaviour, a model gets a fresh session with only the tools to use the product: a browser, HTTP requests or a terminal. It never sees the source code. The engine decides what counts:

- A pass needs the agreed proof, captured after the last action. The model must repeat a code that comes with that proof, so it cannot give a verdict before it has seen it.
- A pass names at least two cases. Each has proof of its own, and the product was used in between. The very same command once more is no second case. One wrong case is enough for a fail.
- When the product refused a change or gave no answer to it, a pass waits until the model has looked again in a browser that remembers nothing. A page can hide in its own browser that nothing was kept.
- A pass is refused when the product stopped by itself, stopped responding, still has a change to answer, or shows something else than in the picture.
- Text that a person cannot see, or that is drawn differently, is pointed out to the model. So are failed requests and errors in the console.
- When the computer itself is gone, nothing is said about the product, and no model is asked until there is a computer again.
- Anything without sound proof is `unproven`, never a pass. A model that stops without a verdict gets one more session, and one that says it did not see enough is asked once to go on while it has steps left.

A check may take ten minutes and sixty steps. `index.json` says how each session ended, so a model that fell away is not taken for one that did not know.

At a terminal, the model gets no shell. Each behaviour has an empty folder of its own outside the project, and there the model can:

- write files, take them away or the right to use them, and commit them as a Git repository
- run a named command of the product in any folder of it, with arguments, input, a few environment settings, and Ctrl-C after some seconds
- choose whether the product sits in a script, where nothing is a terminal, or in a terminal window, where answers are typed one line at a time
- leave something running in the background, which goes on until the behaviour is settled
- join the output to `head`, `tail`, `cat`, `wc`, `grep`, `sort` or another named command, or send it to a file, a full disk, or a reader that is slow, gone or not writable
- read long output and the files that came out in parts, and ask what code answers exactly: how many lines, whether it is one JSON object, whether two outputs are the same to the last byte

The proof of a command is what the engine's own script read from it. When its hash or its form is not right, because the product wrote there too, it proves nothing. It also names the files that the tester wrote itself, because such a file can decide what a product prints.

`src/validate/means.ts` lists what can be tried on each surface and what nobody can try. The planner, the check of a contract and the user tester all go by it:

- A behaviour that nobody can try is sent back when the contract is written, with the reason. When it cannot be written differently, it gets the surface `check`: the project's own tests show it, which somebody else writes before the code. The record says so, and nobody is asked.
- When it only turns out while trying, a second session is asked, with another user tester when the profile has one. Only when both name the same reason is the verdict `unproven` with that reason in `cannot` and its name in `lack`. That the product refuses the starting situation takes a command or a request that it really refused. No model tries it again. The tests of the tasks that fulfil it are run instead. When they pass, it holds, marked `by: "tests"`. Without such tests the goal ends with exceptions, which name it.
- Every behaviour that was tried is an event at once, with its result.
- A new round tries only what is not settled yet. What was seen to hold is taken over with its proof, unless the contract, the recipe, or any file of the product other than tests changed since. What nobody could try is not tried again even then, only its tests are run. A check that a person asks for tries everything.

### The world a behaviour is tried in

A behaviour may say how the world is when its trial begins. Nothing is put into the product for that: the machine makes it around the product, in a computer where nothing ran before.

```yaml
- id: VAL-BOOK-004
  who: your customers
  title: A time that you are holding is free again after half an hour
  given:
    now: "Tuesday 08:30"                                     # the next one, where the people live; or "12-25 10:00"
    before: ["On the server, the owner set the password Chair-482!"]
    visitors: [{ name: Anna, on: phone }, { name: Ben, on: computer }]
  # behaviour, surface and requires as always
```

- **`now`** is the day for every program of the product and for the browsers of all visitors. Whoever tries it can let up to eight days go by in seconds, and what the product does by itself at some moment happens then. It works with a small library that the computer loads into each program (`src/computer/inside/clock.c`). The product can read its numbers and not change them.
- **`before`** says what was done earlier, in sentences. A session of its own finds out how, from `README.md` alone and without seeing the behaviour, in a computer that is thrown away. It may only use commands, settings and paths that the README names. The machine then does the same steps in every fresh computer (`src/validate/world.ts`).
- **`visitors`** each have a browser of their own.
- Mail needs no word. Every computer has a letter box at the address in the setting `SMTP_URL`, and whoever tries the product can read what arrived. Nothing leaves the computer.

What was made ready stands in `index.json` under `worlds` and in front of the verdict. It proves nothing by itself, and without it a pass does not count. When it cannot be made, the verdict is `unproven` and says why: a program that does not take another day, for example. When the README gives no way to do a sentence of `before`, that is repaired first, once, before anything is tried.

Pictures, video, traces, requests, logs, mail and every step are kept with an `index.json` that holds their hashes. The run prints the digest of that index. Keep the digest somewhere else: `verifyEvidence(folder, digest)` can then tell whether anything was changed. Without it, somebody who can write to the folder can change files and index together.

## What is isolated

- **Network.** A computer has none. Approved hosts are reached over HTTPS only, by exact name, through a proxy that refuses private addresses.
- **Files.** The system is read-only. The project, the home folder and `/tmp` are on one volume that belongs to this computer.
- **Rights.** Product code runs as an ordinary user without capabilities. What keeps the computer going runs as another user, so product code cannot stop or change it.
- **Resources.** Memory, processors, processes, time and disk are limited. Going over the disk or time limit ends the computer.
- **The browser.** It runs on the host, in a fresh profile, and can reach only the product. It is stopped when a page takes too much memory or fills the disk with recordings.

## What is not isolated

- Containers share the kernel of the container engine. Code that breaks out of the kernel breaks out of the computer. This is not a virtual machine.
- The browser runs on the host. Chromium's own sandbox stands between a page and this machine.
- While a port is open, any program on this machine can connect to it on the loopback address. Only requests that name another host are refused.
- Programs of the same user can read the evidence, and the password of the tool server while a check runs.
- An approved host can receive anything the product sends.

## The fence around model programs

Claude Code, Codex and pi run without tools of their own. In case one is tricked, or an update brings a tool back, every session also runs inside a fence that the system itself guards. So does the check that comes before the first session. `src/harness/jail.ts` makes it.

| Inside the fence | macOS | Linux |
| --- | --- | --- |
| Made with | the system's sandbox | Landlock, and a filter on system calls |
| Needs | nothing extra | Linux 6.7 or newer with Landlock on, and the package `perl-base`. Debian 13 and Ubuntu 24.04 have both |
| Can write | its session folder and its sign-in | the same |
| Can read | that, its own program, and what lies outside home folders and other disks | that, its own program, and a short list of system files. No other session, no record, no stored secret |
| Can reach on this machine | the port with the tools of its session, the port of its models when they are served here, and the one socket file that looks up names. Not Docker, and no other service | the same two ports. No socket files, so not Docker |
| Can reach elsewhere | the port of its models, on any machine, but only when they are not served here | the ports it can reach here, on any machine too. When its models are not served here, also the port of its models, port 53, and every address and port by UDP, because names have to be looked up. A program that was tricked could send something out that way |
| Other programs of the same user | it can stop them | it cannot read them. Before Linux 6.12 it can stop them |

Where the fence cannot be made, no model program is started, and the reason says what to install. The only way around it is `unfenced` in `jail.ts`, which stands for the owner's approval. No factory and no option can set it, and where a fence can be made it changes nothing.

**Why Landlock.** A program puts it around itself and needs no rights for that. It works inside the hardened service (`linux/unit`) and in Ubuntu 24.04 as it is. Bubblewrap needs namespaces that the service file forbids and that Ubuntu 24.04 closes to ordinary users. A transient unit of systemd needs an administrator to start it.

What it does not do on Linux:

- Landlock tells ports apart, not addresses. That is why a port that is open here is open on every machine.
- A program can still see that a file exists, how large it is and when it changed, if it knows the name. It cannot open the file or list a folder.
- A sign-in that is a single file can be changed but not replaced by a new file next to it. A program that does that needs a folder of its own, as Codex has.
- Changing the rights of a file by its name does nothing, and the program is told that it worked. New files are private from the start.
- Outside the service, a helper that looks itself up in `/proc`, as Bun does, does not start. Inside the service it does.

To prove it on a server, run this. It tries to break out in about forty ways under the protections of the service, prints one line for each, and takes a few seconds:

```sh
sudo sh engine/test/harness/fence-linux.sh
```

## What is not there yet

- **Your main branch.** Work stays on the branch of the agents. Nothing brings it into `main` or publishes it, and later changes on `main` are not taken over. Do both with Git.
- **One budget for several projects.** Each project has an engine of its own, and each counts the money of a day for itself. Two engines may together spend twice the daily limit.
- **A computer of its own for a worker**, and hosts for one worker only. All workers of a project get the same computer.
- **Conditions of your own at a gate.** Only the kinds that the engine knows are asked or decided.
- **Commands of products that are not Node packages.** Until a runner can name them, behaviours of a command-line product in another language cannot be proven, and its goals end with exceptions.
- **Podman and Docker without root** are not supported.
- **Proof on Linux with everything real.** With real models, whole goals have run while the engine was on macOS and its computers on an x64 server with Debian 13. The engine itself has run there with scripted models and stand-in computers only.
- **Large goals with real models.** The goals that ran were one or two sentences for a small web page and a small command-line tool.

## Known limits

- The higher one of two prices counts, so a cheaper contract with a provider than its list says is not seen, and neither is a free one. What the record shows is an estimate from above in both cases.
- Many local servers do not say how much context they were started with, and some cut a longer question without a word. Write the real size in `models`.
- Who judges whom rests on names and on what providers say about themselves. See [who may judge](#which-models-do-the-work).
- Secrets are taken out of text, also in their common encoded forms. They cannot be taken out of pictures, video and traces. Give a validation only throwaway test values.
- Disk use is measured from outside, so a computer can go over its limit for a moment. Deleted files that are still open are not counted against it, but the computer ends when less than 4 GB is free for the container engine.
- What a set-up reads is seen by the times at which files were opened. A new file in a folder that the set-up looked through makes it run again, also when it would have changed nothing.
- When the engine itself is killed, a computer goes on without a disk limit until its time limit or the next sweep.
- A page can still find out that a program uses it, or draw words as a picture. The check for hidden text runs inside the page, so a page written to defeat it can. The model has to compare the text with the picture.
- The engine sees that two cases were tried apart from each other, not whether they differ in a way that matters. That is up to the model.
- A page that refuses something at every click, such as a counter, is looked at again in an empty browser at most three times. After that a refused change no longer holds up a pass, and is only listed.
- A change that comes more than about two seconds after the picture is not noticed, unless the page was still waiting for an answer.
- There are no surfaces for desktop or mobile apps, and no snapshots.
- A model can judge wrongly. `test/validate/matrix.ts` measures how often, with delivered products and copies that are broken on purpose. It uses a real model and costs money.
- Nobody can see from outside which part of a product a behaviour depends on. So one change to the product makes the user try everything again.
- What was tried is lost when the engine itself is stopped in the middle of a check.
- A colleague who is held waits ten minutes in the middle of her step. After that she puts the work down, what she changed in that step is gone, and the step begins anew when somebody lets it go on.
- `message.forget` removes words from the record of the engine. A model program may keep files of its own sessions, and those it does not reach.
- At a terminal, programs that draw on the whole screen or take single keys cannot be tried, nor can a command that stays in front, such as a server, while another one is used. A full disk can only be tried in a computer with Linux.
- Of what a command prints, the first 4 MB are kept, and files of more than 32 MB are not read. Size, lines and hash are still known of all of it, and the tester is told what was left out.
- Each behaviour of a goal is tried in a fresh copy of the product, as long as making the copies takes no more than ten minutes in all. After that the rest share the last one, and what one leaves behind is there for the next. One with a `now` or a `before` always gets a computer of its own.
- Another day does not reach a program that asks the kernel itself, such as one written in Go. That is seen before the trial, and nobody tries it then. What waits in a rarer way (a bare `futex`, `alarm`, `timerfd`) knows the day and does not wake up early when time goes by. A job for one exact second can be missed. Of more than a day only the last one is lived through. The times of files are true, and so is the day in the browser's own date picker and in web workers.
- The clock was run with Node, Python, Bun and PostgreSQL on an x64 server. The library for arm64 was built and never run. Alpine, Java, Ruby, PHP and .NET were not tried.
- Mail is only seen when the product sends it over SMTP to the server in `SMTP_URL`. One that uses the interface of a mail service sends nothing here.
- Two visitors can click at the same moment, which is a few hundredths of a second apart. A fault that needs less time than that can stay hidden, also with requests that are sent together.
- The ten minutes of a trial go by for the product as well, so what happens at 18:00 has to be tried from 17:45 at the latest. The planner is told so, and no code can check it.
- The browser has been run on macOS with Apple silicon only. The computers have run there with Colima, and on an x64 server with Debian 13 and Docker 26.
- A test that waits a set time can pass in every computer here and fail on a faster machine. Nothing looks for that, and reviewers have missed it.
- The user tester of a command-line product is not told what day it is, and may need many steps to find out.
- A trial of the product that ends before any model was asked is still booked as at least five cents.

## Tests

```sh
bun install
bun run typecheck
bun test
```

Tests that need Docker, an image or a browser are skipped, with the reason, when it is not there.

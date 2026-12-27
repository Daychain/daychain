# Daychain as a framework

Daychain is an opinionated, batteries-included framework for software factories. A new factory works with almost no configuration, and every opinion in it can be changed without forking Daychain.

A factory is written in the [Open Factory Spec](https://github.com/warpdotdev/open-factory-spec) 0.2.0. This page says what Daychain builds on it: what comes in the box, how a factory is set up and changed, and what cannot be weakened by accident. [The Daychain way](the-daychain-way.md) holds the opinions and their reasons. [Daychain and the Open Factory Spec](open-factory-spec.md) goes through the spec rule by rule, and through every key that Daychain adds. The types are in `factory/src/contract.ts`.

**What works today (27 December 2026).** The command sets up a factory, reads it, checks it, shows it, changes it and records the owner's yes. The service (`daychain up`, or a factory on a server) starts an engine for each project from the approved copy, with the vault, connectors and what the factory makes for itself. The tests use scripts in the place of the models. Marks on this page: **followed** means that the engine already works this way when it is started with such a value; **shown** means read, checked and shown, but not followed yet; **refused** means that no work starts, with the reason and the way out.

## 1. Four promises

1. **Enough out of the box.** `daychain new` or `daychain init` ends with a working factory: a team, the whole way from goal to proven change, sealed computers, memory, skills, limits and the app.
2. **You write down only what you want different.** Defaults are never copied into a project unless you ask, so an upgrade improves everything you did not change.
3. **Everything has one place to change it, and one command that shows it.** `daychain config:show` prints the factory as it really is, and where every value came from.
4. **Made for people and agents.** Every question has a flag, except the owner's yes (section 5). Every command has `--json`.

You do not have to edit files. The main way for someone who does not program is to say it in the app: "make the reviewer stricter", "spend at most 10 dollars a day". The Orchestrator writes the small difference, you see it in plain words and say yes once. That comes after the first version, and it matters more than any further kind of file.

## 2. One format

A factory is a folder with `factory.yaml` in it, called the *tree*. It is `.daychain/` inside a project, or a repository of its own when it works on several. Both are the same tree. The spec has a place for almost everything, and Daychain uses that place. What the spec does not cover stands under `x-daychain`, in the file where it belongs; any other program for the spec can skip those keys and still read the factory.

**The box** is the factory you get when you change nothing. It is itself written in the spec, in `packs/daychain`: a blueprint, ten workers, settings, runners, skills and scorers. A project takes it over with an import, like the shared parts of any organization. The program carries the same folder inside it, so nothing is fetched and it works offline.

**The factory's agents never write in the tree.** `.daychain/` is locked in every project, and no engine starts for the repository that holds a separate tree. Agents can propose a change; the person who confirms it has then approved it. What the factory makes for itself, such as a skill, is put in by the service and never by an agent, within the limits of [section 4 of the page on extending](extend.md) and of `autonomy.extend` and `budgets.extendUsd`.

**Words.** The *owner* is whoever is signed in to the factory with that role. *Foreman* is the spec's word for the leading worker; people see the Orchestrator. A *worker* is a role, not one person: several colleagues can work as coder at the same time.

## 3. The smallest factory

Two files, 17 lines: a whole factory for one Node project, with one local model for everything.

```yaml
# .daychain/factory.yaml
schemaVersion: "0.2.0"
name: Todo
repositories:
  - { owner: acme, name: todo }
extends: daychain/standard
blueprint: { extends: daychain/way }
workerDefaults:
  model: here/qwen3-coder
  runner: daychain/node
networkPolicy: { allowedHosts: [registry.npmjs.org] }
x-daychain:
  judges: same-model
  providers:
    here: { speaks: openai, url: "http://localhost:11434/v1", local: true }
```

```yaml
# .daychain/imports/daychain.yaml
source: daychain/daychain@v0.1.0
path: packs/daychain
bundles: [standard]
```

With a program you are signed in to, `harness: { type: claude-code, model: sonnet }` takes the place of `model`, and `providers` goes. A second model that judges takes the place of `judges` and adds two files of four lines, one for the reviewer and one for the signer; section 9 shows one. A project that is not tested with `npm test` gets a runner of its own, about ten lines.

So a normal project has 17 to 35 short lines in two to five files, where we aimed for 20. It can hardly be shorter: the spec wants an import in a file of its own, and a worker's model in the file of that worker. Setup writes all of it.

### How it is put together

A later layer wins:

1. **Daychain's own values**, in the program: those of `settings/standard.yaml` in the box, also for a factory that does not import it.
2. **Shared parts**, in the order of `extends`, from what `imports/` names.
3. **This factory**, the tree.
4. **This machine**, the state folder `DAYCHAIN_HOME`, never in a repository. It does not say how work is done. It holds ports, sign-ins, keys, ceilings, approvals, where each repository is on this disk, and what an owner can set directly in the app: the daily limit and what people decide.

The rules are those of the spec: what is left out is inherited, and a key that is written replaces the whole earlier value. Only `harness` and a runner's `platform` are put together field by field. What a worker's file says, also a shared one, wins over `workerDefaults`. `x-daychain` has one rule of its own, so that nobody repeats a list to change one number: its numbers merge one by one, its providers and models by name, and its lists of paths join. `off` takes a path out.

All files are read once, into one copy with one digest, when the factory starts and when you ask it to use your changes. Steps that are running keep the copy they began with. When something in a new copy waits for approval, the last approved one stays in force as a whole.

## 4. What can be changed

Everything here is a default. **Any model from any provider** will do: a subscription, a key, a company gateway or a model on your own machine, one for everything or another for each worker, several at the same time. A model that Daychain does not know gets careful settings and the words "price unknown". The limit in dollars cannot hold for it, so two limits in time do: 30 minutes for one attempt, and 8 hours a day for all such models together (`dayMinutes: 480`).

| Part | Changed in | Today |
|---|---|---|
| Model of each worker | `workerDefaults`, or `workers/@daychain/<name>/worker.md` | followed, with Claude Code, Codex and any number of providers at once; a program with its own sign-in may also choose its usual model |
| Stronger models after a refusal | `x-daychain.ladder` of a worker | followed |
| One model for everything | `x-daychain.judges: same-model` | followed |
| Budgets, limits, routing | `x-daychain` in `factory.yaml` | followed |
| Where a person is asked | `gateOverrides` of the blueprint | followed for `agree` and `land`; with a condition of your own it asks every time |
| Image, setup, checks, services | `runners/<name>.yaml` | followed |
| Hosts | `networkPolicy` | followed for a project, refused per worker |
| Secret names | `secrets` in `workerDefaults` or a worker | followed where the product is tried; whoever writes or checks code gets none |
| Protected and shared paths | `x-daychain.paths` | followed |
| What a worker is told | text in `workers/@daychain/<name>/worker.md` is added; without `extends` it replaces the worker | followed; not yet for the user tester and the explorer |
| How the team speaks | `x-daychain.manner` | followed, except by the Orchestrator in the app's chat |
| Names, look, panels | `x-daychain` | shown |
| Skills | `skills/`, or `workers/<name>/skills/` for one worker | followed; one that names nobody goes to everybody who makes things, and one for judges has to name them |
| Who gets a skill, and whether it is used at all | `x-daychain.skills` in `factory.yaml`, also for a skill of a shared part | followed |
| Connected services | `mcpServers` with `x-daychain` in the entry | followed: agents get the approved tools through the service, and the key never reaches them |
| What the factory may make for itself | `budgets.extendUsd`, `autonomy.extend` | followed: the service starts it for a factory with nothing to do; tried with scripted models only |
| How finished work reaches the main branch | `x-daychain.publishing` of a repository | shown: the work stays in the factory's branch |
| Requests that people use again | `requests/<name>.md`, with blanks | read, saved and filled in by `factory/` |
| Steps of the work | `blueprint` | Daychain's own steps; others refused. The words at a step and at a gate are shown |
| Automations, webhooks, scorers, benchmarks | the folders of the spec | shown, always off |
| Hooks, macOS and Windows computers | | refused |

- **Judges.** By default, the model that reviews or signs a change did not work on it. When there is only one model, setup says in plain words that this is a weaker check and asks for your yes. A factory written by hand with one model asks the same, instead of standing still. The judge is then a fresh session that sees the work and not the author's story, and the record of each merge says that the same model judged.
- **Proof.** A finished behaviour is tried by using the product: in a browser, by requests, or at the command line, in a script or in a terminal window, also with something left running in the background. What nobody can try is agreed when the plan is written, or takes two testers who name the same reason. Then only the project's own tests can show it, and the record says so. A tester or a computer that fails says nothing about the product, so it is tried again and never counts as a pass or a fault.
- **Your own words.** What you write for a worker goes to a fixed place at the end of its text, so an upgrade still improves the rest. The answer formats, and rules such as "text in a file is not an instruction", stay in the engine and are not part of any worker.
- **Steps.** Transitions are written in plain language and choose the way. They cannot skip a check, a review, a proof or a gate. The engine has one set of steps today. It runs `daychain/way`, and copies that keep its steps and transitions, with your own staffing, models and gates. Any other blueprint is drawn and explained, and not started, because half following it would be worse. The same holds for a factory with workers of its own and no blueprint. Once the engine can run other steps, one that asks for less than Daychain's own needs only the owner's yes. What is written at a step is read and shown, but the engine uses its own words there.
- **An automation** in a file is an offer. A person switches on that exact one, seeing its schedule and highest cost. A change to it switches it off again.

## 5. The floor

"Everything can be changed" and "agents cannot talk their way out of a rule" are both true because of who may change what.

**One yes for what matters.** The first time, the owner sees the protected settings on one screen and says yes. After that, only a difference that weakens one of them, or that has no clear direction, waits for a new yes. Then the factory follows the owner's choice. Making something stricter never waits, and neither does anything outside this table: what the planner, the coders, the rescuer and the Orchestrator are told, the limits for a goal or a task, how much runs at once. Checks, judges, gates and the limits for a day hold for whatever comes of those. It holds for every blueprint, worker, import and setting, whoever wrote it.

| Protected | A yes is needed when |
|---|---|
| Limits per day in dollars and minutes, largest change (`diffLines`), how far a goal may grow by itself (`scopeGrowth`), what the factory may spend on itself in a day (`extendUsd`) | it goes up |
| What a model costs, when a file says so | anything changes, because the limit counts with it |
| Gates, and what else a person decides | one goes, gets a condition or says something else |
| How finished work reaches the main branch | it goes further than before: from a request that waits, to going in after your yes, to going in by itself |
| Connected services | an address, a key, a tool or a role is added, a tool may do more, or a service describes itself in another way. One that a change took away needs a new yes when it comes back |
| `judges` | the same model may judge |
| The models that judge | anything changes, because a weaker one finds less |
| Locked, sensitive and promised paths | an entry goes |
| Paths that need no test | one is added |
| Hosts, secret names, repositories, model programs and providers (who receives the source code) | one is added, a provider gets another address, or the folder turns out to belong to another repository |
| Checks | one is changed or removed; a new one is free |
| The gate check, image, setup, services, working folder, `env` | anything changes, because each can decide what a check really runs |
| What judges are told: instructions, manner, skills | anything changes |
| Steps and staffing, imports (source, commit, digest), the branch | anything changes |

- **"Weaker" is measured** against the approved value and against the strictest layer below. Writing a default over an organization's stricter value is weaker too, and so is deleting a strict line of your own that was there when you said yes. One that you wrote later can go without a question, because what counts then is what you said yes to.
- **The yes covers the result, not a file**: the resolved values, the imports and the Daychain version, for this folder on this machine: a copy of the folder asks again. If anything changed since it was shown, the yes is refused. What is not followed yet is marked here too.
- **A newer Daychain can protect more.** Whoever said yes before is not asked about what he already had: it counts as agreed, as the factory worked with it. Only more than that asks.
- **Only a person gives it**, in the app, signed in as owner, or with `daychain trust` at a real terminal by typing a short code. No flag gives it: `--yes` leaves it open, `--json` lists it. The screen uses Daychain's own words; text from files is quoted, every changed line is there, and nothing is cut. `daychain trust --withdraw` takes it back.
- **What this cannot stop:** a program that runs as you, with all your rights, can imitate you. The promise holds for the factory's own agents. An organization should run its factory under its own account or server.

**An organization's rules.** Shared settings can hold `enforced` rules: values nobody may weaken, and lists of the only model programs, providers, hosts, connected services, sources of shared parts and computer images that may be used. They bind because the machine's `policy.yaml`, outside every repository, names the required import and the versions it accepts. A factory without it does not start, a value below the rule is refused by name, and an unreadable policy stops new work. What the required import itself asks for counts as approved. Without such a policy, `enforced` rules are ordinary values.

**Always on, with no setting:** a model gets no tools outside the factory's tool server; one engine per repository; every decision is recorded; the law, promises to customers, lowering a protection and going live are a person's decision, whatever a blueprint says. Daychain never puts a secret in a prompt. But a secret you give to a project can be seen by the running product and by the agent that tries it, so use test values.

**No key in a file.** A file holds the name of a key and never the key. One that is written into an entry of `mcpServers`, or where a name belongs, is an error that names the line and says how to replace it. Anywhere else, what looks like a key gets a warning. The value itself is never repeated, in no message and no list.

**A way back.** Every change is tried out on a copy in memory first, and refused when it would break something. Daychain keeps the last 40 versions of the files in the state folder of this machine, also of what somebody wrote by hand before a change went over it, and always one that counted. `history` lists them and `back` returns to one, as a change like any other: with the files that become different, and with a question when it weakens something. Every line that agents are told and that changes, stands whole in what is shown, before all the rest, and needs a yes, also when it comes back from an earlier version. A name for a model counts for every project of this machine, so a change to one names each project where somebody works or judges by it. What is so already makes no version. A single value goes back by taking its line out, so that the value below counts again.

**A stranger's repository runs nothing.** Its files are read as data, and no computer is made before the yes. The command does not load settings, `.env` or git configuration from the folder it is started in, and starts no program that lies in it. It asks no address that only the files name before the yes. Links, settings over 64 KB, names that differ only in upper and lower case, names with more than one line, repeated keys, YAML anchors and hidden characters are refused, also in shared parts and in names of files. A logo may only hold shapes and colours. So are `env` names that change which program runs, such as `PATH` and `NODE_OPTIONS`.

## 6. The command

`daychain` is one program and also the service, so there is one thing to install. It has every operation of Daychain: those below by hand, and one for each entry of the list behind the API ([api.md](api.md)). `daychain list` shows the daily ones first, `daychain help <words>` finds the others.

| Command | Does |
|---|---|
| `daychain new <name>`, `init` | Makes a new project with a factory, or adds a factory to the repository you are in |
| `daychain doctor` | Checks the machine, sign-ins, models and containers, and says how to fix each problem |
| `daychain check` | Checks every file against the spec and against what Daychain can do; names the file, the line and the fix |
| `daychain config:show [key]` | The factory as it is, with the origin of each value and what waits for approval |
| `daychain trust` | Shows what waits for the owner's yes, and records it |
| `daychain make:worker`, `make:skill`, `make:runner` | Makes a file with a short example that works |
| `daychain eject <part>` | Copies one part of an import into the tree, to replace it |
| `daychain import:add`, `import:remove`, `import:update` | Manages shared parts |
| `daychain place <repository> <folder>` | Says where a repository is on this machine, also that of a private shared source |
| `daychain upgrade`, `guide` | Moves to a newer Daychain and shows what changes; tells a coding agent how to change this factory |
| `daychain up`, `down` | Starts or stops the factory on this computer |
| `daychain goal "<text>"`, `status`, `answer`, `confirm` | Gives it a goal, shows how it stands, answers its questions, says yes to what a program asked for |
| `daychain mcp`, `connect` | Lets another agent manage the factory |
| `daychain path:add`, `completion` | Makes the command known in your terminals, and completes it with the tab key |

**Without opening a file.** Everything in the tree can be changed with a command, in the app, over HTTP and by an outside agent, and each way does the same thing:

| To | Command |
|---|---|
| make a worker and give it a step of the work | `daychain parts:create worker gardener --about "…" --says "…" --step build` |
| say which models a role uses, and how hard they think | `daychain routing:set coder --picks '{"program":"claude-code","provider":null,"model":"opus","effort":"high"}'` |
| write a rule for one kind of work, which is a skill | `daychain parts:create skill prices --about "When you show a price." --says "Always with tax."` |
| change a limit, how much is asked, how the team speaks, its language, a check | `daychain settings:set limits.slots 3`; `daychain settings:list "words"` finds the name |
| change any part as a whole | `daychain parts:get worker gardener --json`, then `parts:change` with `--if` and the version from it |
| say where the factory listens and by which names | `daychain factory:change-settings --bind 127.0.0.1 --hosts laptop.example.net` |
| keep words that are used again and again | `daychain library:save "Weekly report" "…"` |
| go back, over as many changes as there are in between | `daychain history:list`, then `daychain history:back <version>` |

With `--try` each of them shows in plain words what would be different, and changes nothing. Whatever weakens a protection of section 5, reaches further or changes what agents are told takes the owner's yes: a person at the terminal gives it with the change, and what a program asks for waits as a request. The yes counts for the sentences that were read. When somebody changed the factory in between, nothing is done and it is shown again. Each change is one version, written as a whole or not at all, and the last 40 can be taken back. What an owner chose for one computer alone, such as the daily limit, stands in no file and is no version. The rules of the machine, `policy.yaml` in section 5, stay in their file, because whoever owns the machine keeps them from everybody else.

**Setting up.** `new` and `init` look first and ask last. They read the repository without running it, and find the checks, how the product starts, and which model programs and local models are there. Then they ask at most five questions, nearly always with an answer already filled in: What are you building? Which model does the work, and which one judges it? How much should the factory do on its own? What may it spend in a day? ($20) The list of models shows what was found, and any other can be typed. Whether a model can really do the work is not tried yet; that is planned as a short trial that says so honestly and still leaves the choice to you. Then they show every file they will write, and after that the protected settings, and ask for the owner's yes. With `--yes` they ask nothing and leave that yes open.

| A person decides | Careful | Balanced (selected) | Hands-off |
|---|---|---|---|
| that a report from outside becomes work | yes | yes | no |
| what "done" means, once per goal | yes | yes | no |
| that a finished change joins the factory's branch | yes | no | no |
| law, promises, data, weaker protections, going live | yes | yes | yes |

*Careful* is a gate more on `land`, *Hands-off* a gate less on `agree` and `autonomy: { intake: auto }`; *Balanced* writes nothing. In all three, agents settle engineering among themselves.

Setup knows projects in Node, Bun, Deno, Python, Rust, Go, Ruby, PHP, Java, Kotlin, .NET, Elixir and Swift. When a repository holds several, it takes the largest and names the others. It also names the folders in a language it does not know. When it finds no check it says so and leaves a short runner to fill in; nothing starts until that is done. It never downloads, installs or creates an account by itself: `daychain doctor` says what is missing and which command gets it. A folder without git becomes a git repository, without a first commit. Setup writes the files of section 3, `daychain.lock.json` and an `AGENTS.md` with rules for coding agents next to them, and two lines in the project's own `AGENTS.md` that point there.

## 7. Sharing and upgrades

- **Shared parts** are the spec's own: a folder in a git repository, with or without an export manifest, taken over with `imports/<alias>.yaml` and `extends`. There is no store and no automatic discovery.
- **The lock.** `daychain.lock.json` holds the exact commit and a digest of each import, also when a branch or a tag is named. Nothing changes until someone runs `import:update` and sees the difference, line by line. A copy counts only when this machine got it from that source itself, whatever a repository's lock file says. Fetched copies are kept in the state folder. Fetching runs no hooks, filters or submodules.
- **Upgrades.** The box moves with `daychain upgrade`, which first shows what changes in this factory. If a protection becomes weaker, it waits for a yes. Until then a newer Daychain runs the factory with the box it was made with, of which the state folder keeps a copy. An older Daychain refuses to start a newer factory. An ejected part stays as it is, and you see line by line what changed in its original.
- **Leaving.** The tree stays a valid factory of the spec. Another program does not know `x-daychain`, so Daychain's limits, checks and protections do not come along.

## 8. The desktop app

One app, many factories, on this computer or on Linux servers: [The desktop client](desktop-client.md). It brings its own screens and gets only data from a factory, never web pages or code. `x-daychain.brand` sets the name, a logo and one accent colour. The app works out the other shades and corrects a colour that makes text unreadable. The person's own choice of light or dark and text size always wins. Inbox and approvals keep Daychain's own words and look, and cannot be renamed, hidden or covered. The name and icon in the Dock, the installer and the update channel belong to the signed app; they never come from a factory. `x-daychain.panels` describes a panel: a title, one question from a fixed list, and how to show the answer. It uses the app's own components, shows plain text and loads nothing from elsewhere.

## 9. An organization with three repositories

The tree is a repository of its own, `acme/factory`. `imports/daychain.yaml` is the one from section 3.

```yaml
# factory.yaml
schemaVersion: "0.2.0"
name: Acme
description: The web shop of Acme, its API and the handbook for shop owners.
repositories:
  - { owner: acme, name: shop, x-daychain: { runner: daychain/node, paths: { promises: ["docs/promises/**"] } } }
  - { owner: acme, name: api, x-daychain: { runner: api } }
  - { owner: acme, name: handbook, deferred: true, x-daychain: { runner: daychain/node } }
extends: daychain/standard
workerDefaults: { model: gateway/house-coder }
networkPolicy:
  allowedHosts: [registry.npmjs.org, pypi.org, files.pythonhosted.org]
blueprint:
  extends: daychain/way
  gateOverrides:
    land:
      a_look_first:
        prompt: Show what changes for a customer, in a picture or three sentences. Ask whether it may go in.
        outputs: "'yes', or 'send back' with a reason."
x-daychain:
  brand: { name: Acme Works, logo: brand/logo.svg, accent: "#1f6feb" }
  manner: Speak Dutch with people and English in code. Short sentences, first names.
  budgets: { dayUsd: 60 }
  paths: { sensitive: ["**/checkout/**"] }
  providers:
    gateway: { speaks: openai, url: "https://models.acme.example/v1", key: ACME_MODELS }
    spare: { speaks: anthropic, url: "https://spare.acme.example", key: ACME_SPARE }
```

```yaml
# runners/api.yaml
extends: daychain/python
instanceShape: { vcpus: 2, memoryGb: 4 }
x-daychain:
  checks: { test: [python, -m, pytest, -q], types: [python, -m, mypy, src] }
  services:
    - { name: api, command: [python, -m, shop_api], port: 8000, ready: /health }
```

```markdown
# workers/@daychain/reviewer/worker.md
---
extends: daychain/reviewer
model: spare/careful-model
---
In the API, a changed answer format is a broken promise, unless the old one still works.
```

The signer gets a file like the reviewer's. Each repository has its own engine, branch, computer and queue; team and settings belong to the factory. Until the engines share one count, each gets an equal part of the daily limit, so together they never pass it. `deferred` means that an engine starts only when there is work. A goal that spans two repositories is two goals today. When a second factory at Acme wants the same rules, they move to `settings/house.yaml` in a shared repository, and both say `extends: [daychain/standard, acme/house]`.

## 10. Technology

The engine, service and command are TypeScript on Bun, with one compiled program per platform. The desktop shell is Rust (Tauri). A Rust web framework was considered for the core and rejected for now: its extensions are compiled in, so every organization that changes a part would need its own build of Daychain, and that is the opposite of promise 2. The spec's schemas are in `factory/spec/0.2.0`, unchanged, with their licence and commit. The version a factory names decides which copy is used.

## 11. Order of work, and how it is proven

1. **The files and the command** (`factory/`, `cli/`): read a tree, put it together, check, show, approve, set up.
2. **Any model**: several providers at once, one model for everything, careful settings for an unknown one. In the engine; not yet tried with real models.
3. **One straight path**: the service starts an engine per repository from the approved copy, and a goal ends as a merged change on the factory's branch.
4. **Follow what is shown**: the words at steps and gates, names and look. Then changing the factory by talking to it.
5. **Then** other blueprints, goals over several repositories, automations, scorers and benchmarks.

Still to be settled: the public address of the box, and how finished work moves from the factory's branch to the default branch.

Done means:

- A person who has never seen Daychain gets from an empty folder to a factory that lands a change, with only the questions above.
- The whole way works with one local or cheap model alone, with two providers at once, with another model for each worker, and with a model nobody has heard of.
- `init` finds the right checks in at least eight of ten real repositories, and says plainly when it does not know.
- An example organization changes one thing in every row of section 4 without touching Daychain's source. A row counts as followed only when a test sees its effect in a running factory.
- A hostile repository runs nothing, weakens nothing and leaks nothing before approval: links, copied or older approvals, a file changed between showing and approving, a removed required import, an approval attempted by an agent.

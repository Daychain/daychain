# Daychain and the Open Factory Spec

Daychain implements the [Open Factory Spec](https://github.com/warpdotdev/open-factory-spec) 0.2.0, as far as this page says and no further. Nobody has certified it, and Daychain is not a project of Warp. The schemas in `factory/spec/0.2.0` are unchanged copies from commit `131a6e04ef01c287967a0470a55a9cf48b05b907`.

**State (27 December 2026).** The factory in the box is written and valid. A tree is read, checked and put together (`factory/src`), and what comes out is a profile that the engine's own reader accepts. `engine/bin/engine.ts` runs one project from the approved copy, so far in its tests and without a real model. The service and the command do not start engines yet. So "followed" below means: the engine does this when it is started with such a value.

- **followed**: Daychain does what the spec says.
- **shown**: read, checked and listed by `daychain check` as "not followed yet". The factory works without it.
- **refused**: valid by the spec, but no work starts. `check` names the part, the reason and the way out.

One rule decides between the last two. When leaving something out makes the factory only poorer or stricter, it is shown. When it would make the factory weaker, or do something else than the file says, it is refused. Nothing is skipped in silence. A part is only refused when something uses it: a macOS runner that no worker names is shown, and work goes on.

## 1. The spec, rule by rule

Numbers are the sections of `SPEC.md`. *Resolver* is `factory/`; other names are folders in `engine/src`.

### Versions, layout and files (1 to 3)

| Rule | State | What Daychain does | Where |
|---|---|---|---|
| `schemaVersion: "0.2.0"` is required and selects the schema | followed | any other version is an error; a file of Warp's product gets its own explanation (section 7) | resolver |
| Unknown keys are rejected, `x-` keys are allowed | followed | `x-daychain` is read strictly: an unknown key in it is an error. Other `x-` keys are listed and left alone | resolver |
| The folders and names of section 2 | followed | a file in a place the spec does not know gets a warning | resolver |
| Links are not followed | followed, stricter | a link in the tree is an error | resolver |
| Names come from the path; scorers and suites use `name` | followed | names that differ only in upper and lower case are an error too | resolver |
| Duplicate keys are rejected; a file is one mapping | followed, stricter | `Bun.YAML` keeps the last of two equal keys and reports nothing, so the resolver looks for them itself. Three things the spec allows are errors too: anchors, because every value has one line where it is written; settings, prompts and `SKILL.md` over 64 KB; and characters that cannot be seen (`HIDDEN` in `factory/src/text.ts`), in a text, a name, or the name of a file. Joiners in emoji and in Arabic or Persian are fine. A name has one line. Other files of a skill may be larger; what is not text is shown | resolver |
| Front matter between `---` lines, the rest is raw text, line ends normalized | followed | an empty header counts as `{}` | resolver |

### Inheritance (4)

| Rule | State | What Daychain does | Where |
|---|---|---|---|
| `workerDefaults`, then the worker, then the automation | followed for workers, shown for automations | what a worker's file says wins over `workerDefaults`, also when that file is a shared one | resolver |
| `scorerDefaults`, then the scorer; no model from `workerDefaults` | shown | | resolver |
| Left out inherits; `null` inherits or clears, depending on the field | followed | `model`, `runner`, `networkPolicy`, `harness.type` and `harness.model` inherit; `harness.reasoningLevel` and `harness.auth` are cleared | resolver |
| Lists and maps replace | followed | `secrets` and `mcpServers`, and `networkPolicy` as a whole | resolver |
| `harness` is put together field by field; another `type` drops the rest; `model` and `harness` replace each other | followed | unclear point 17 | resolver |
| `agentDefaults` is an old name for `workerDefaults` | followed | with a warning. The two count as one key when layers are put together | resolver |
| `model` is short for the default harness | followed | for a model of a provider it is Pi, which can talk to any. A bare name such as `sonnet` counts when `models.yaml` in the state folder says where it comes from; otherwise it is refused, with the two ways to write it | resolver, `harness/` |
| `model: router:<alias>/<name>` | refused | the spec does not say what is in a router. `x-daychain.ladder` and `routing` do this work | resolver |
| `harness` with `type`, `model`, `reasoningLevel` | followed for `claude-code`, `codex` and `pi` | another type is refused with the list of those present | `harness/`, `route/` |
| `harness.model: ""` leaves the choice to the harness | followed for a program with its own sign-in | with a provider it is refused: name one of its models | `core/profile.ts` |
| `harness.auth: environment` | followed | the sign-in of the machine | `harness/` |
| `harness.auth: secret` | refused | declare a provider with the name of its key | resolver |
| Skills of a worker win over shared ones of the same name | followed | only those of the approved copy count. Whoever judges gets a skill only when it names them. The user tester and the explorer get none yet: shown | `memory/skills.ts` |

### Shared parts (4.1)

| Rule | State | What Daychain does | Where |
|---|---|---|---|
| A reference that cannot be resolved is an error | followed | | resolver |
| Shared parts give no access | followed | hosts, secrets and programs still need the owner's yes | resolver |
| Hosted parts of Warp (`warp/...`) | refused | only Warp can serve them | resolver |
| Export manifest, bundles, selectors with `include` and `exclude` | followed | a source may do without a manifest, and a selector may name anything in it. An error: a bundle that the manifest does not have, a part that does not exist, a reference to a part that the import does not select | resolver |
| Import files; alias without spaces, not `warp` or `team` | followed | the alias `daychain` is allowed and has no special power | resolver |
| Refs: commit, tag, branch (a branch wins), default branch | followed, stricter | the commit found is written in `daychain.lock.json` with a digest, and nothing moves until `import:update` | resolver |
| `extends` for settings; a key replaces the whole earlier value | followed | the last one wins (unclear point 18); inside `x-daychain`: section 2. At most 200 build on each other, and a blueprint may have 200 stages in all | resolver |
| `<alias>/<name>` in a factory, a plain name inside a source, a mapping to another source | followed | a plain name in a shared blueprint is a worker of that source, never one of the factory. Every source reached this way is locked too | resolver |
| Overrides at `@<alias>/<name>` | followed for workers and runners | everybody who names `<alias>/<name>` gets the override; only its own `extends` means the original. Scorers and automations shown, routers refused | resolver |
| Which selected parts appear by themselves | followed | | resolver |
| A shared worker's text, with `params` and `additional_instructions` | followed; shown for the user tester and the explorer | read as in unclear point 3. The body wins over `params`; an unknown parameter is an error. With everything filled in it may have 64 KB | resolver, `context/crew.ts` |

### Hooks

The spec says that a runtime which cannot enforce hooks MUST reject the run. Daychain runs no hooks, so a worker that is used and has any is **refused**, also when they say `strict: false`. It does not matter whether they come from its own file, `workerDefaults` or the factory. An empty list is fine. What people use hooks for, blocking commands and paths, is done by the engine's tool server.

### Factory (5.1)

| Rule | State | What Daychain does | Where |
|---|---|---|---|
| `name`, `repositories`, and one of `extends`, `workerDefaults` | followed | | resolver |
| `repositories` | followed, one engine for each | in `.daychain/` there is exactly one: the project itself; more are refused, and another address than the project's own is a warning, because it may be a fork, and the yes names the address that the folder really has. In a separate tree, the machine says where each one is. Daychain clones nothing. An empty list is valid and refused, because there is nothing to work on | resolver, `engine.ts` |
| The factory's own repository among them | shown | no engine starts for the repository that holds a separate tree, because agents would write in it. When it is the only one, the tree belongs in `.daychain/` | resolver |
| `deferred: true` | followed | its engine starts when there is work | service (section 5, point 1) |
| `requiredRepos` must be in `repositories` | checked, shown | an agent sees the one repository it works on | resolver |
| `codeForges`, `codeForge` | followed for names | with more than one forge, each repository has to say which. Nothing is pushed today | resolver |
| `secrets` are names only | followed | one that no worker lists reaches nobody (unclear point 7) and gets a warning | `computer/recipe.ts` |
| `networkPolicy`: `{}` closes | followed | | `computer/` |
| `networkPolicy` left out may mean open | **stricter** | it means closed, and `check` says so | resolver |
| `deniedHosts` | followed next to `allowedHosts`; alone it is **stricter** | alone it could mean "open except for these". It means closed, and `check` says so | resolver |
| An IP address in `allowedHosts` | shown | it stays closed: only exact public names can be opened | resolver, `computer/recipe.ts` |
| `mcpServers` | with `x-daychain` in the entry: read and protected; without: shown | An entry with our words is a connected service: address, key, tools and roles are checked, and need the owner's yes. The engine can offer it to agents, and the service does not open the way for that yet. `command` is refused there. An entry without them belongs to another program, and only its name is shown. A key in `headers` or `env` of any entry is an error; a reference such as `${NAME}` is fine | resolver, `extend/src/connect` |
| `cloudProviders`, `integrations` | shown | Daychain works on your own machine, and with the factory's own tools | resolver |

### Workers (5.2)

| Rule | State | What Daychain does | Where |
|---|---|---|---|
| At least one worker, exactly one foreman | followed | people see the foreman as the Orchestrator | resolver |
| `workerRole` defaults to `custom` | followed | roles describe; the step of a stage decides what the engine does | resolver |
| `spawnableBy`, not together with a blueprint | checked, shown without one | section 4 says what happens without a blueprint | resolver |
| `runner` must exist | followed | those who work in a computer (`test`, `build`, `take_over`, `try`) share the one of the repository. When one of their files names another, it is refused. The others have no computer | `run/workshop.ts` |
| `networkPolicy` of one worker | refused when those who work in a computer differ | the engine has one computer description per repository | `run/workshop.ts` |
| `secrets` of one worker | followed for the step `try`, shown for the others | only the computer in which the product is tried gets them. Whoever writes or checks code never does | `run/workshop.ts` |
| A worker nobody uses | shown | a stage or an automation has to name it | resolver |

### Blueprint (5.3)

| Rule | State | What Daychain does | Where |
|---|---|---|---|
| Root worker is the foreman, who has no nested scope; unique stage names; targets exist; `end` can be reached; no circles in containment or `extends` | followed | all checked, also after an import is filled in | resolver |
| Leaf stages with a prompt, inline or from a file | text shown | the file has to be inside the tree. The engine uses its own words for each step today | resolver |
| Nested and imported scopes | refused, but drawn | | resolver |
| Transitions in plain language, evaluated in order | followed for those of `daychain/way`; others refused | the engine decides on facts: a failed check, a used-up try. It would not notice another condition | `core/flow.ts`, `core/schedule.ts` |
| A stage with the same worker as its scope runs in that session; others start a child | partly | each step is a session of its own, also for the foreman | `run/` |
| Gates | followed on `agree` and `land`; elsewhere refused, except the box's own `go_live` | a condition of your own is not judged yet, so there the engine asks every time. The gate's text is shown, the engine asks in its own words | `core/flow.ts` (`approvePlan`, `proceed`) |
| `extends` with `staffing`, `workers`, `gateOverrides`, `params` | followed, `params` as in unclear point 3 | | resolver |

### The other folders (5.4 to 5.8)

| Rule | State | What Daychain does | Where |
|---|---|---|---|
| Automations: schedule | shown, off until a person switches it on, also with `enabled: true` | five fields and UTC as in the spec; `@daily` is rewritten. One with `@every` or names such as `MON` cannot be switched on yet | `loop/automations.ts`, `loop/cron.ts` |
| Automations: events of providers, `filter`, `stage`, own model or runner | shown | the engine knows five events of its own | `loop/` |
| Linux runner with `dockerImage`, `setupCommands`, `instanceShape` | followed | the rules for each system are checked again after `extends` | `computer/recipe.ts` |
| A runner without `x-daychain.checks` | refused | nothing merges without a check. `check` names the ones it finds in the project | `core/profile.ts` |
| `arch` other than this machine's; macOS; Windows | refused | without `arch` it is this machine's own | `computer/container.ts` |
| `registryCredentialSecretName`; `computerUse: true` | shown | the image has to be on this machine already, because Daychain fetches none; there is no screen for the makers | `computer/container.ts` |
| Webhooks | shown | the rules are checked, nothing listens | resolver |
| Automations, scorers, benchmarks | shown | all rules are checked: triggers, stages, labels, texts, unique names, matching task files | resolver |

## 2. What Daychain adds

Every key stands under `x-daychain`, and only in the places below; anywhere else `x-daychain` is an error. Inside it, the values in `budgets`, `limits`, `routing`, `autonomy` and `skills` merge one by one, `providers` and `models` merge by name, path lists join, and everything else replaces. Nothing replaces `enforced`: what counts is what the required import says.

| In | Key | Meaning |
|---|---|---|
| `factory.yaml`, shared settings | `branch` | the factory merges here, never into the main branch |
| | `judges` | `other-model` or `same-model`: whether a model may review, sign or check the agreed list when it worked on the same thing |
| | `budgets` | dollars per day, goal and task (`dayUsd`, `goalUsd`, `taskUsd`), `extendUsd` as the part of a day that the factory may spend on itself, `dayMinutes` for models without a price, minutes and turns per try |
| | `limits` | sessions at the same time, tries and rounds, growth of a goal, largest change |
| | `routing` | when a cheaper model is good enough, and how often another one gets a chance |
| | `autonomy` | `intake`, `lesson` and `extend` (what the factory makes for itself): `ask` or `auto`. Other decisions are gates |
| | `skills` | `off`: names of skills that nobody is offered; `roles`: who is offered one, in the place of those whom it names itself. A name is `style` for every skill of that name, or `@daychain/style` for that of one import |
| | `paths` | `sensitive`, `locked`, `promises`, `shared`, `untested`, and `off` to take one out |
| | `providers` | where models come from: `speaks` (`openai` or `anthropic`), `url`, the name of the `key`, `local`, `slots` |
| | `models` | what a provider does not tell: size of context and answer, price. The name is written as in `model`, for example `here/qwen3-coder` |
| | `manner`, `brand`, `panels` | how the team speaks, what the factory looks like, extra views in the app |
| | `language`, `talk` | what colleagues write to each other in, and how much they talk: `between`, `names`, `voices`, `model`, `usdPerDay`, `usdForQuin`. None of it needs approval. [messages.md](messages.md), section 3 |
| | `enforced` | rules of an organization (`docs/framework.md`, section 5) |
| a repository | `runner`, `branch`, `paths` | its computer, its branch, its paths |
| | `publishing` | `draft`, `approval` or `auto`: how far finished work goes towards the main branch. Shown |
| an entry of `mcpServers` | | what agents may do with this service: [its own page](extend.md) |
| a runner | `checks`, `gate` | commands as lists of words, and the one that a merge has to pass |
| | `services`, `workdir`, `env`, `limits` | what runs beside the work, where, with which settings and limits |
| a worker | `ladder` | stronger models for refused or hard work |
| | `names` | first names of the colleagues in this role |
| | `voices` | how each of them sounds, by first name, and `others` for everybody without one: `is` (300 characters), two `sounds` (200 each), and `more`, a file beside the worker (1,500). It never reaches a session that judges, so it needs no approval |
| a harness | `provider` | one of `providers`. In the short form, `model: name/model`, the part before the first `/` says it, when it is a declared provider. `harness.model` is never split |
| a stage | `step` | the step of the engine that carries it out |
| an automation | `limits` | dollars per run, runs per day |

Outside the files of the spec there are two more. `daychain.lock.json` holds exact commits and digests, the Daychain version, what was ejected, and what each connected service offered when it was tried. `requests/<name>.md` holds a request that people use again: a `title` in the header, and the words with blanks such as `{{project}}` below it. A mistake in one is a warning. Other programs can skip both, and the factory stays valid.

## 3. How a tree becomes what the engine takes

For each repository the resolver makes one `Profile` with its `Recipe`, and passes both through the engine's own `parseProfile` (`core/profile.ts`) and `validateRecipe` (`computer/recipe.ts`). It fills in every value, because the engine's own defaults are not those of the box: left out, the engine asks before each merge. What nobody says is what the box's `settings/standard.yaml` says, also in a factory that does not import it. A runner without `instanceShape` gets one processor and 1 GB.

| The engine takes | It comes from |
|---|---|
| `crew`, `manner` | the text and the skills of the worker of each role; `x-daychain.manner` |
| `name`, `branch` | the factory's name (with several repositories, the repository's), cut to 80 characters; `x-daychain.branch` |
| `roles` | the worker of the stage with that step: its model first, then its ladder. Claude Code is `claude` in the engine |
| `providers`, `models`, `judges` | the same names |
| `budgets`, `limits`, `routing` | the same names. With several repositories `dayUsd` is divided, until engines share one count. `slots` holds for each, and only as many engines start as the machine has room for |
| `autonomy.plan` | `ask` when `agree` has a gate, otherwise `auto` |
| `autonomy.merge` | `ask` when `land` has any gate besides `yours_to_decide` as the box has it, otherwise `auto`. So a gate with a condition of its own asks every time, and `check` says so |
| `autonomy.change`, `.publish` | `auto`; `ask`. The gates `yours_to_decide` and `go_live` are the engine's fixed rules (`core/rules.ts`, `personal`) and stay when a blueprint leaves them out |
| `autonomy.intake`, `.lesson` | `x-daychain.autonomy` |
| `paths` | factory and repository joined, plus `.daychain/**` |
| `gate` | `x-daychain.gate` of the runner, or its only check, or `test`. With none of these it is refused |
| `recipe.image`, `.checks`, `.services`, `.workdir`, `.env` | `dockerImage`, and `x-daychain` of the runner |
| `recipe.setup` | each command as `["sh", "-c", command]`. `null` is skipped. `cd` and `export` do not carry over to the next, so a command that does nothing else gets a warning |
| `recipe.limits` | `vcpus`; `memoryGb` × 1024; `x-daychain.limits` for the rest |
| `recipe.secrets` | the effective `secrets` of the worker of `try` |
| `recipe.allowHosts` | `allowedHosts` without `deniedHosts`, in small letters |

| Step | Role in the engine | Worker in the box |
|---|---|---|
| `understand` | explorer | explorer |
| `agree`, `report` | orchestrator; the list itself is written by the planner's model and checked by the reviewer's | foreman |
| `plan`, `test`, `build`, `take_over` | planner, tester, coder, senior | the same names |
| `check`, `land` | no model | foreman, who does nothing here. Any worker named there is shown as not used |
| `review`, `sign` | reviewer, signer | the same names |
| `rescue`, `try` | rescuer, user_tester | the same names |

Tried on 27 December with a throwaway script: the three runners and the settings of the box, and the two examples in `docs/framework.md`, pass both readers of the engine with this mapping.

**Texts.** A worker's text is the engine's own prompt from `engine/src/context/prompts`, kept the same by a test in `factory/`. `shared.md`, which holds the fixed rules for every session, is not part of any worker and stays in the engine.

## 4. Which blueprints run

One runs when, after imports are filled in, all of this holds:

1. every stage that can be reached has a known `x-daychain.step`, and no step occurs twice;
2. there are no nested or imported scopes;
3. only `understand`, `take_over` and `report` may be missing;
4. every transition leads from and to the same steps as one of `daychain/way`, with the same words in `when`;
5. gates are only on `agree` and `land`, and `go_live` on `report` is the box's own.

So `daychain/way` runs with other models, other workers and other gates, and so does an ejected copy.

**Without a blueprint** the spec leaves it to the foreman whom to ask. Daychain works by its own steps then, with the workers of the box, changed or not, and says so. When the factory has workers of its own, that would leave them out, so it is refused. The way out is `blueprint: { extends: daychain/way, staffing: { build: my-coder } }`.

**A factory written for another runtime** needs four things before it works here: that blueprint, a check in its runner, an `arch` that is this machine's or none, and the hosts it uses. `check` lists them together. The spec's own example, a blueprint without marks, an imported scope and everything from `warp/` are refused, and still drawn in `check` and `config:show`.

A blueprint without review or without tests is refused for now because the engine cannot run it, not because it is forbidden. Later it is a weaker protection that needs the owner's yes.

## 5. What the engine and the service need

Done by 27 December, seen in the engine's code and its tests and not yet with a real model: one model for everything, several providers at once, careful values and a limit in minutes for a model without a price, an empty model or effort, the texts, skills and manner of the approved copy, one question at `agree`, `paths.untested`, a stored limit that ends when the factory says another, a user tester in every harness, and no engine in the repository that holds a separate tree.

Still open. Places are files and functions of that day; this code is being worked on.

1. **The service starts the engines.** `server/src/service.ts` (`startService`) connects to engines that somebody else started, from a list in `config.json`. It has to start one per project of the approved copy, and stop it when the yes is taken back. `server/src/adapters/host.ts` has to speak the engine's present socket (`engine/src/serve.ts`).
2. **The Orchestrator in the chat.** `server/src/config.ts` (`orchestrator`) knows only Claude and Codex, with `sonnet` built in, and `server/src/orchestrator/prompt.ts` has fixed words. Model, text, skills and manner belong to the foreman of the approved copy.
3. **Names.** `server/src/team.ts` (`seatName`) has its own lists and roles; `x-daychain.names` is in the approved copy.
4. **The words at steps and gates.** The engine has its own for each step (`plan/`, `run/`) and each question (`core/flow.ts`). The prompt of a stage and the text of a gate are only shown.
5. **The user tester and the explorer.** `validate/user-testing.ts` (`systemFor`) has its own text and gets no skills. No step of the engine starts an explorer.
6. **The old file goes.** `computer/recipe.ts` (`recipePath`) and `engine/README.md` still name `.daychain/computer.yaml`.
7. **Per worker:** computer and hosts (`run/workshop.ts`). **Per gate:** judging a condition of the factory's own on `land`, instead of asking every time. **Per factory:** one count of money over several engines.
8. **Other steps, automations, scorers** as in section 4 and the tables above.

## 6. Unclear in the spec, and how Daychain reads it

1. **Where a shared blueprint is.** The manifest lists `blueprints`, but no path or schema is given. Daychain reads `blueprints/<name>.yaml` with the form of `blueprint` in `factory.schema.json`.
2. **Routers** have a path and a selector, but no format.
3. **Slots and parameters.** The spec says a shared worker "exposes" `additional_instructions` and that prompts "declare" parameters, not how a self-hosted one does so. Daychain reads `{{additional_instructions}}` and `{{name}}` in the text. Text for a worker without the slot is an error, never dropped.
4. **`{ file: ... }` in a shared blueprint.** "Inside the Factory root" could be the consumer's or the source's. Daychain takes the source's. The box writes its prompts inline, so any reading works.
5. **An override without `extends`** at `workers/@alias/name/`. Daychain takes it as a full replacement and gives a warning, because an improvement of the original no longer arrives.
6. **Skills beside an override** at `workers/@alias/name/skills/` are not in the layout. Daychain gives them to that worker.
7. **Factory-wide `secrets`.** The list is there, but it is not said that a worker gets them. Daychain gives a worker only what `workerDefaults` or its own file lists, and warns about a name that nobody lists.
8. **`networkPolicy` left out** "inherits (or allows egress when no policy applies)". Daychain closes. Which of `allowedHosts` and `deniedHosts` wins is not said either; for Daychain it is denied.
9. **Setup commands** may be `null`, without a meaning, and it is not said whether they share a shell. The spec's example has `export PAGER=cat` as a command of its own, which needs a shared one; Warp's example factories say that each starts in the same folder. Daychain gives each a shell of its own, in the working folder, and warns when that makes a command useless.
10. **How deep a runner's `extends` goes.** "Override selected fields" does not say whether that goes inside `platform`. The schema allows `platform: { arch: aarch64 }` only next to `extends`, and replacing the whole of `platform` would lose the image. So Daychain puts `platform` together field by field, and another `os` drops the rest, as the spec does for `harness`. Every other key replaces.
11. **Extension keys and `extends`.** Replacing a whole `x-` block makes overriding one number impossible, so Daychain merges inside its own.
12. **A runner belongs to a worker**, not to a repository. A factory for a Node and a Python repository cannot say which computer belongs to which without an extension or twice the workers.
13. **When a gate opens** is "during or upon completion". On `land` Daychain asks before the merge, because afterwards is too late.
14. **Side by side.** A graph has one place at a time. "Several tasks at once, each through these stages" cannot be written, so `daychain/way` describes one after the other and the engine does more.
15. **`gateOverrides` allow no `x-` keys**, unlike the gates themselves, so a gate changed there cannot carry an extension.
16. **A scorer without a model**, and none in `scorerDefaults`: nothing is said. Shown as "no model chosen".
17. **`harness` after an inherited `model`.** Section 4 calls `model` short for the default harness, section 5.2 says that `harness` replaces it. So `model: x` above and `harness: { reasoningLevel: high }` below may or may not keep `x`. For Daychain that is an error which asks for `type` and `model`. A new `type` without a model counts as an empty model.
18. **Several settings in `extends`.** Which one wins is not said. For Daychain the last.
19. **Selectors.** The schema allows `*` in the list for workers and other parts, but only the text for skills calls it a pattern. It is not said either whether `exclude` also takes out what a bundle brings. Daychain reads `*` as a pattern everywhere, and `exclude` always wins.
20. **A plain name in `extends` inside a shared source.** Section 4.1 asks for it; the schemas allow it only for settings. Daychain accepts it there for every kind, against the schemas.
21. **Where the repository is inside the computer** is not said. For Daychain it is `/work`, or `x-daychain.workdir`. A setup command that names `/workspace`, as in Warp's examples, gets a warning.
22. **What a worker's `networkPolicy` inherits.** Section 4 names it in the chain that begins with `workerDefaults`, which cannot have one. Daychain takes the factory's.

## 7. Files of Warp's own product

Warp's public example factories look like this format and are not: they say `schemaVersion: v1alpha1`. `check` recognizes that and says so, instead of listing every line as an error. In the 26 examples looked at, these things would have to change:

- `schemaVersion` to `"0.2.0"` (26 factories);
- remove `alias` (23), `credentialStrategy` (2) and `github` (1) from `factory.yaml`, and `workerHost` from `workerDefaults` (1);
- `workerRole` in small letters (34 workers);
- `harness.auth.source: managedSecret` to `secret` (2);
- remove `selfImprovement` from scorers (13) and give each a `name` (2);
- `skills/<name>.yaml`, a list of skills to fetch (9 factories), becomes an import with a `skills` selector.

After that they fit the schemas, but none of the 26 works here as it is: 11 use `warp/core`, which only Warp serves, 10 have steps of their own, and 5 have no blueprint and only workers of their own. 23 also ask for an `x86_64` computer, which a Mac with an Apple chip is not. Daychain changes nothing by itself.

## 8. Worth proposing one day

Nothing has been proposed to anyone. These would help every runtime, not only Daychain:

1. A path, a schema and a way to declare parameters for shared blueprints and workers (points 1 to 5 and 20). Without it, two runtimes read the same shared source differently.
2. A lock file with commits and digests. A branch as a source means that someone else can change your factory overnight.
3. A `runner` per repository (point 12).
4. Closed as the meaning of a missing network policy, or at least a required choice (point 8).
5. Checks: named commands, and a stage that no model can declare passed.
6. A stage that runs once for each item of a list, with a limit on how many at once (point 14).
7. Extension keys in `gateOverrides`, and a rule for how they merge (points 11 and 15).
8. Providers of models by name, next to `harness`.

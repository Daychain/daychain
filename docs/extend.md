# How a factory gets new abilities

This page settles five things: where keys are kept, how agents use other services, how you add plugins and skills, how a factory improves itself, and where all settings are. **Where it stands (27 December 2026):** the service uses `vault/` and `extend/`. Keys are stored with `daychain key:add`, services are connected with `daychain connectors:add`, the engines reach them through the service, and every built program carries what it needs for that. A new factory has none of them switched on. No real model has used any of it yet. What was seen working, and what was not tried, is in section 9.

**Try it:** in `extend/`, `bun --no-install bin/try.ts` opens a factory that is thrown away afterwards.

What stays as it is: a model program has no tools of its own. Every action goes through Daychain's tool server. Files are data. Going live, promises to customers, the law, who may see data and weaker protection are a person's decision.

**The one rule for everything new:** what comes from outside is data. It is read, translated into the files of the factory, shown in plain words, fixed to an exact version, and used after a yes. If it changes later, it stops until the next yes.

```
 you ──value──▶ vault ─────────┐
                               ▼ added here, for this host only
 agent ─▶ tool server ─▶ connector ─▶ door ─▶ the service outside
   ▲                        │
   └── answer: cleaned, cut, marked as words of strangers ◀──┘
```

## 1. The vault

| What | Settled | Why |
|---|---|---|
| A secret | It has a name, a kind (key, password, sign-in, client), a purpose, an owner (machine, factory, project, person), the hosts it may go to, dates for made, replaced and ends, and its last use | A person can judge a key by this without seeing it |
| The value | It goes in and never comes out. No screen, call, log, model or backup has it in the clear | What nobody can read, nobody can leak |
| Where it is kept | One file, `vault.sealed`, encrypted as a whole with AES-256-GCM, names included. Built into Bun, so no package | The same on a Mac and on Linux. A sign-in that is renewed every hour needs a place that can be written; systemd's own cannot be while the service runs |
| The key of that file | Mac: one Keychain item of Daychain's own signed program. Linux: a systemd credential, `vault.key`, 32 bytes, which `server:install` makes and encrypts with a key of that server. A program that is not signed, or a server without that credential: a private file, and the page Keys says that this is weaker | One place per system, behind one small interface (`KeyPlace`). An item that the `security` command or any Bun script makes can be read by others of the same user |
| Another key for that file | `newKey()` for a Keychain or a file. With systemd the administrator gives the new one as `vault.key` and the one from before as `vault.key.old`, for one start | An interruption at any point leaves a file that opens |
| What an administrator gave | `secrets_<NAME>` from systemd keeps working, is only read, and wins. Where it may go stands beside it in `<NAME>.hosts`, one host on a line, or is said once by the owner of the computer. Until then nothing sends it at the door. A provider or a computer that is handed the key is limited only by what the owner of the factory approved | Whoever runs the server has the last word, also about where a key goes |
| Outside places | 1Password, HashiCorp Vault or OpenBao, a Keychain item, or a command: by reference, read when needed, used for five minutes at most. Set only by the person who owns the computer (`machineOwner`, the one signed in on that computer itself), never in the files of a factory, by a web page or by an outside agent | A company keeps its one vault. A command in a file would be code from strangers |
| What this does not stop | Somebody who can read the memory of the running service: root, and on some systems another program of the same user. Values that were used stay in memory until the service ends, so that they can be taken out of texts | A service that uses keys has them while it runs. It is said here so that nobody thinks otherwise |
| Who may use it | The files say it, the owner approves it, the service gives the vault the list (`Vault.allow`). The vault reads no files | One truth. Two lists would differ one day |
| Two limits on hosts | The use names its hosts, and the secret has its own outer limit from whoever typed it in | A later change of a file cannot send your key elsewhere |
| How it is used | At the door: the request leaves the agent without a key, the host is checked, the value is added, and it goes out over HTTPS to the address that was checked. A redirect is not followed. A proxy of the company passes the connection on and reads nothing | The model and the program never have it. They cannot give away what they do not have |
| Exceptions | Three uses need the value itself: a model program that needs its key, the computer in which the product is tried, and a connector that cannot work through the door. They are called "handed over" on the card | Said openly, because it is weaker |
| Record | Name, user, host, task, time and result. Never the value, the path or the content. If the record cannot be written, nothing is sent | After a leak you know what to replace |
| Replacing | A new value keeps the name, rules and hosts. The next request has it, without a restart | Replacing must be easier than not doing it |
| Removing | First it says what stops. Then it names the page where the key is ended at the service | A key that is only forgotten here still works there |
| Ended sign-ins | "Sign in again" is a normal state with one button. The work goes on without that service | Some services end a sign-in after 14 days |
| A second person | Viewer: name, purpose, state. Member: also who uses it and when. Owner: all but the value. A personal sign-in is one line to others, and is used only for goals that this person gave or calls they confirmed. Only that person puts it in, changes it or tries it; others may take it away | A colleague's key must not work for you unnoticed |
| Typing one in | In a window of the app's own native layer, or in the terminal. Never in the chat, a web screen, the inbox or through an outside agent. These may list, check and prepare | A hacked factory can draw a field that looks right. It cannot draw a native window |
| Backup | Holds the locked file and not its key. On another machine the recovery word opens it (`daychain backups:open-keys`). Without a word you type the values again | A stolen backup should be worth nothing |

**Signing in to a service** happens inside the vault, so a token is never anywhere else: OAuth 2.1 with PKCE. In the app a browser opens and comes back to this machine. On a server you open an address on any device, and either type a short code or paste back the address where the browser ended. Pasting works with every service and needs no open port. The browser comes back to `http://127.0.0.1:47831/callback`, always the same, because an app that you make at a service has to name it. This part is written here in 330 lines and uses no package: the program that holds every key should bring as little foreign code as possible.

## 2. Connectors

| What | Settled | Why |
|---|---|---|
| The plug | MCP, over HTTPS for servers of others. The client is `@modelcontextprotocol/client`, fixed at 2.6.0 in `extend/`. The vault does without it. It is under Apache-2.0 and brings 13 packages under MIT, ISC or Apache-2.0, 17 MB before building | Most services have one. Its client speaks the new and the old form by itself, and lets our door do the sending (tried, section 9) |
| Programs of others | Only in a sealed container of their own, by digest, without source code and without a network except the door. Never `npx`, never on the machine | They are unknown code. Remote first, because then there is none |
| Our own | A few functions over a plain web interface where that is better: OSV and npm first | Less to trust, and no server between |
| The list that comes along | One JSON file for each, tried by hand, with what it reads, what it changes, how to make the smallest key, and what to mind | Short and right is worth more than long |
| Public lists | The MCP registry can be searched, off at first, marked "Nobody at Daychain has looked at this". A hit is only an address to look at | 107,607 names, hardly checked. A name proves who published it, not that it is good |
| In the files | The spec's own `mcpServers`, ours under `x-daychain` in the entry. `command` is refused | The tree stays a valid factory of the spec |
| Reading or changing | Each tool is off until it is named. `read`: no question. `ask`: a question each time. `goal`: one for each goal. `auto`: none | What a server says about itself ("read only") is shown and never believed |
| Heavy | It reaches people, costs money, promises something, gives data away, goes live or cannot be undone: it asks every time, whatever a file says | These are the owner's decisions anywhere in Daychain |
| Changes outside | The call is kept with its exact content and shown. After the yes, the engine sends exactly that, once. The agent does not wait: the answer is in its next brief | A yes belongs to what was seen |
| No answer | A change that was sent without an answer is "unknown" and is never sent again by itself | It may have happened |
| Fixed at approval | `daychain.lock.json` holds a digest of every tool: name, text, both schemas, hints. It is compared when a session begins, at most every ten minutes. A changed or new tool is off until a yes, with the difference shown. The others go on | There was a server that changed its texts after the third call |
| What the agent reads | The approved text, never the live one | The text of a tool is a way to give orders |
| Answers | Cleaned of known and probable keys and hidden characters, cut at 32 KB with the rest readable in parts, and marked as words of strangers. A server's own instructions and prompts are not used | They are information, never orders |
| After strangers' text | Every change outside in that session asks, also with `goal` and `auto`. A question that only reads asks too when it is longer than 2 KB. Shorter ones do not, so a little can still leave that way | This is how a text in a ticket would try to act, or to carry something out |
| What goes out | The words of a call are searched for keys, also when they are written in another way. The words that must not leave are searched for as well: `daychain settings:set private.terms '["mustard"]'`. This holds for calls to connected services only | Also a question tells something |
| Who | Each tool is on or off for each role. Left out: explorer, planner, coder, senior, rescuer. Tester, reviewer and signer only when the owner names them, and never for services with strangers' text. The user tester never | A judge must see the work and nothing that praises it |
| One list | Connectors stand in `factory.yaml` and count for the whole factory; `roles` says who may use one. In a worker or a shared part an entry of ours is an error, although the spec has places for it there. One name means one address | Two meanings of "linear" would make a card worthless |
| Finding | Tools are found with `tool_search` and called with `tool_call`, which exist. Only two short tools stand in the prompt | 30 tools of one service are 78,000 characters |
| Unknown words in a schema | They are left out of the check and named. A tool that still does not fit is left out alone | Today one such tool stops the whole tool server, and 43 of 74 real ones have such words |

In a file:

```yaml
mcpServers:
  linear:
    url: https://mcp.linear.app/mcp
    x-daychain:
      from: linear
      key: { secret: LINEAR, put: { header: authorization, before: "Bearer " } }
      tools: { list_issues: read, get_issue: read, save_comment: { rule: ask, roles: [planner] } }
```

On the card before the yes:

> **Connect Linear?**
> Agents can read your issues and projects. They can write a comment after you have seen it.
> **Goes to** mcp.linear.app. **Key** LINEAR, added on the way out; no agent has it.
> **For** those who look, plan and build. Not for those who judge.
> **Mind** Issues can hold text by people outside. *Connect · Choose tools · Cancel*

**The list today, 23 entries.** *Tried against the real service, no sign-in needed:* OSV and npm (our own functions), AWS documentation, Cloudflare documentation, Context7, DeepWiki, Exa, Hugging Face, Microsoft Learn. *Described from the pages of the service, never used, because they need a sign-in or a key:* Atlassian, Buildkite, Figma, GitHub, GitLab, Linear, Neon, Notion, Sentry, Stripe, Supabase, Vercel. For these twelve, what the service itself says about signing in was read and agrees with the entry. *Described, and never started, because they are programs of others:* Grafana and Terraform. An entry says itself whether it was tried (`tried`). Slack is last, as decided.

## 3. Plugins and skills

There is one way in: `daychain tool:add <name, address or folder>`, the same field in the app, and the same call for outside agents. `look()` fetches one exact commit, runs nothing, and shows what it found:

| It finds | It becomes | |
|---|---|---|
| `SKILL.md` | a skill as it is, for makers | judges get it only one by one, with a yes |
| `AGENTS.md` | the project's own text, as it is | |
| a server with an address | a connector, with one host | keys go to the vault, never copied from the file |
| a program that is a server | a connector in a sealed container, when there is an image with a digest | otherwise left out |
| a command | a skill, with the place for what a person types marked | one that runs shell lines by itself is left out |
| an agent | a draft of a worker's text | its model and its rights are dropped |
| hooks, themes, screens, code of a plugin, install scripts | nothing | named under "left out", each with the reason |

The formats that are read: Daychain's own shared parts, [Agent Plugins](https://agent-plugins.org) (the common one), the layout of Claude Code (which Droid and Cursor use too), Codex, DeepSeek Harness, packages of Pi, plain folders of skills, a `.mcp.json`, the address of a server, and the record of an npm package. A repository that lists other plugins shows the list, and you look at each on its own.

The card always shows: what you get, what was translated, what was left out and why, who receives something, which keys it needs, the licence, and lines that are odd, with their place. Those lines are found with simple signs. They catch what is careless, not what is well hidden, so no card ever says that something is safe. A licence that forbids a copy keeps a part out. The words are copied into your repository with their source, commit and licence in the header, so everybody can read them, and nothing changes when the source does.

**Whose it is** is the owner of the address. A name that a plugin gives itself stands beside it, marked as not checked. A commit has to belong to a branch or a tag of that repository. GitHub also shows commits of a stranger's copy under the address of the original, and those are refused. When this cannot be found out, the card says so first.

**An update** shows how many lines are new and gone, the new lines, and the whole new texts, never cut. It says first when the history of the source was replaced, because it may have another owner by then. Whoever had a skill before keeps it, and nobody else gets it. What you have changed yourself is never overwritten.

**The plugins for DeepSeek Harness** can be searched from a list ([dsh-plugin.org](https://dsh-plugin.org)), last in the order and off at first. The list is fetched as one file and searched on this machine. Their skills and server addresses can be taken over. Their code cannot: they are programs that run inside that harness with all its rights, and at least one of them (`dsh-plugin-blender-3d`, MAL-2026-18321) mined coins. Of 65 of its entries that we read, 7 have something for Daychain and 58 are only a program. The list calls all of its entries verified, so that word says nothing. The good public collections of skills come before it: `extend/plugins/collections.json` knows 556 skills by name, each at the commit at which we looked.

**Eight skills come along**, in our own words (`extend/box/`). Each has a reason and a trial task: a small project, what the agent is told, and a check in code that says what is still wrong with the result.

| Skill | For | Without it |
|---|---|---|
| `cutting-a-goal` | planner | plans in layers, where nothing can be tried until the end |
| `finding-the-cases` | tester, coder | tests of the usual case only |
| `tracing-a-change` | reviewer, signer | a review of the added lines, not of what they break elsewhere |
| `trying-it-like-a-customer` | user tester | each promise tried once, and a message that says "saved" believed |
| `designing-a-screen` | planner, coder, senior | a screen for the full state only, with a look of its own |
| `updating-dependencies` | coder, senior, rescuer | the newest version because it is the newest |
| `guarding-the-edges` | planner, coder, senior, reviewer, signer | somebody else's record, a path out of the folder, a key in the log |
| `making-skills` | senior, and whoever makes a skill for the factory itself | general advice that changes nothing |

Few, because every skill that is offered costs attention: nobody gets more than four of them, and a session pays only for the description until it opens one.

## 4. A factory that extends itself

The rule from [the Daychain way](the-daychain-way.md), 16, stands: a factory gets better by proposal and never lowers a protection for itself. This is how:

1. **Something is missing.** An agent says so with the tool `missing`: what it needed, and what it did instead. It goes on working.
2. **It counts.** After three times in two tasks, or when you say so, it becomes a wish. Learning already uses these numbers.
3. **Somebody makes it.** An agent writes in a copy of the factory's files in a sealed computer without a network. What it may make is something a factory already has: a skill (with small programs in its folder if needed), a check, an automation, or a proposed connector. There is no new kind of thing, so there is nothing new to guard. It is told about two thirds of the tasks where it was missed, and not about the last ones.
4. **Another model reads it.**
5. **It is tried** on a real earlier task or a benchmark: same start, same model, without and with it. The earlier run counts as "without". Nothing of it is merged. The verdict is better, same, worse or unclear, and unclear is common, because one run says little.
   "Better" needs two tasks that went wrong without it and well with it, and none the other way round. One that goes wrong only with it is enough for "worse", and then it is put aside. A task counts once, however often it is run, and only when the new part was opened in it. At least one task that speaks for it must be one that the maker was not told about. Otherwise you are asked, because a text can be written for exactly the tasks it was made from.
6. **It goes in, or it asks.** The resolver compares the files before and after. What the maker, the reader or the trial say about themselves does not count, only what is really different and what really ran.

| By itself, and you can take it back | Your yes, on one card |
|---|---|
| A skill for makers that is only text, when nothing new can be reached, nothing is weaker, no strangers' text was involved, the review is fine and the trial is better, or the same and cheaper | Any check, an automation, new access, a new key, anything for judges, weaker protection, an unclear trial. Also a skill with a program or an address in it, with a sentence that could make a check less strict, with odd lines, or in letters that are not Latin |

A check always asks, because it runs in the same computer as the full check and can change what that one finds.

**These rules read words and do not understand them.** A text that hides its meaning well gets past them, and so does one in another language with Latin letters. So what went in by itself is shown to you afterwards, as "nobody has read it yet", with two answers: keep it, or take it out.

The agent still never writes in the tree. The service does, with an ordinary change that has a name, a reason and an undo. `autonomy.extend: ask` makes all of it a question. `budgets.extendUsd` (2 dollars a day, inside the limit of the day) keeps it small.

**It stays small.** For each part it is counted how often it was offered, opened, and used in work that went in. What the factory made and nobody opened in 50 tasks or 30 days, whichever is later, goes out again by itself and stays in the history. What a person added is only proposed for removal.

**The service starts this by itself,** every hour for a factory whose engines have nothing to do, and tidies up once a day. All of it was tried with scripted models only, in real closed computers too, so whether it helps is not known.

## 5. Settings

`extend/settings.ts` has one entry for each setting: title, one sentence on what it is, one on what a change does, what it can hold, the standard value, where it is written, who may change it, whether a weaker value needs a yes, and **whether it works yet**. The command, the app and the interface for outside agents show the same entry. The value itself, its file and line, and what is below it come from the resolver, as today. `extend/src/settings/` finds, explains, changes and resets.

- **Search** finds by title, sentence and the words people use ("budget", "notify"), with small typing mistakes, and sends nothing out.
- **Where it comes from** is one line: "Daychain's own value", "From your organization, settings/house.yaml line 6".
- **Changing** goes one of three ways: a change of files, which asks when it is weaker; one click for the day's limit and your decisions; or the service, vault or device that owns it.
- **Reset** takes the line out, and the value below counts again. The value below is shown first.
- **Honest marks.** `followed`, `partly` with the reason, `read` (nothing follows it yet) and `new`. The app shows the last two only when asked.

The test reads two made-up factories with the real resolver. It fails when the resolver knows a key that the map does not, when a standard value differs, when the marks disagree, when a protection has no setting, or when the service accepts other settings than the map says.

## 6. The order

1. **Mend what is wrong today**. Without this, limits and keys do not hold.
2. **The vault, for the keys of providers.** Done: the service opens it and hands a provider its key.
3. **Settings** in the command and the app: money, models, protection, keys.
4. **Reading connectors:** the first five.
5. **Adding skills and plugins** from an address.
6. **Changes outside**, with the card and the exact content.
7. **Signing in** with a browser, a code, or by pasting.
8. **Self-extension**, once trials can run.
9. **Lists of an organization**, public search, the DeepSeek Harness list.

## 7. The parts

Three parts share only the two contracts and the map. A fourth joins them. Each has tests that run without a network, a container or a model.

### A: the vault (`vault/src/`)

Written on 27 December 2026. It has no dependencies; it takes `egress.ts` and `secrets.ts` from `engine/src/computer/`.

| File | Makes |
|---|---|
| `index.ts` | `openVault(options)`, see, add, replace, change, stops, remove, allow, check, status, `newKey` |
| `sealed.ts` | the file: `seal(content, key)`, `open(bytes, key)`; written new, then moved into place |
| `keyplace.ts` | `keychain()`, `systemd(folder)`, `privateFile(folder)`, and `keyPlaceHere(folder)`, which chooses; `forBackup` names the files of a backup |
| `places.ts` | reads 1Password, HashiCorp Vault, Keychain, command, and what systemd gave with its `<NAME>.hosts`; 10 seconds at most, and after a failure not again for 15 seconds |
| `rules.ts` | one pure function `may(asking, host, uses, nearest, how, now)` that gives a rule or refuses; which secret is the nearest |
| `door.ts`, `outside.ts` | `send`, `serve`, `hand`; and the one place through which every request leaves. Uses `isPublicAddress` and `serveOutgoing` of `engine/src/computer/egress.ts` |
| `record.ts` | `vault-record.db`, only added to: the database itself refuses anything else |
| `signin/index.ts`, `signin/service.ts` | begin, finish, renew, sign out, in the three ways; what a service says about signing in |
| `hide.ts` | on top of `hideInText` of `engine/src/computer/secrets.ts` |
| `commands.ts` | what a person does with a key, as functions: add or replace (`keySet`), change, list, check, used, remove |

Errors are of three kinds: `RefusedError` (the door sent nothing; `why` and `says`), `NoAnswer` (the other side did not answer, or its certificate is wrong) and `VaultFault` (what a person has to do differently). None of them ever holds a value.

`vault/test/on-linux/run.sh` tries it as a service of a real systemd, on a Linux machine with Docker.

### B: connectors (`extend/src/connect/`, `extend/src/catalogue/`)

Written on 27 December 2026.

| File | Makes |
|---|---|
| `catalogue/index.ts`, `catalogue/<name>.json` | `catalogue`, and `entryOf`, which finds an entry by its address or image. A name alone gives no trust |
| `connect/entry.ts`, `connect/servers.ts` | `readEntry`: an entry of `mcpServers` with what is wrong in it, in plain words. `readServers`: all of them with the lock, and what a yes covers. Neither knows files, so the factory can use both |
| `connect/client.ts`, `connect/line.ts`, `connect/open.ts` | the MCP client with `Door.send` as its `fetch`, over an address or over the lines of a program; no sampling, roots, prompts or instructions. The package is loaded at the first use |
| `connect/send.ts` | sending for connectors without a key: public hosts, or those the owner of the machine opened; no redirects; a limit on size |
| `connect/schema.ts` | a foreign schema to the 13 words of the engine, with what is lost in `unchecked` |
| `connect/pin.ts` | digest of a tool, `differences`, `allowed` |
| `connect/try.ts`, `connect/write.ts`, `connect/signin.ts` | `tryConnector`, `usesOfTrial`; `addConnector`, `removeConnector`; `signInFor`, the ways a service lets somebody in |
| `connect/uses.ts` | `uses(factory)`: every rule for the vault |
| `connect/run.ts`, `connect/store.ts` | `openConnectors`: tools for a grant, limits, pause, and changes outside (kept, asked, sent once, unknown, stale); `connectors.db` in the state folder |
| `connect/words.ts`, `connect/card.ts`, `connect/trouble.ts` | cleaning, cutting and marking answers; the questions on one screen; what went wrong and what to do |
| `connect/sealed.ts` | a program of others in a sealed container: `sealedContainers`, `sweep`, `fetchImage`. It starts its containers itself, so `engine/src/computer/` needs no change |
| `connect/own/` | our own functions over OSV and npm |
| `connect/lists.ts` | Daychain's own list with its search, and the MCP registry |

Mind: over the old form of MCP the client moves `$schema` to another place. So a digest is made over JSON with its names in order, never over bytes. In nine recorded lists with 74 tools nothing else changed. In the new form the client checks the whole list itself: one tool that breaks the protocol makes all of them unusable, and the message says so. In the old form only that one is left out.

**Tests.** `bun test test/connect` in `extend/` runs without a network. Without the package, 83 of them are left out and say so. `bun install --frozen-lockfile` in `extend/` brings it. `DAYCHAIN_TEST_CONTAINERS=1` adds the real containers of `sealed.test.ts`. `test/connect/live.ts` uses the real services that need no sign-in, and `test/connect/live-signin.ts` reads what twelve others say about signing in. Both need the network, so they are not tests.

### C: adding, growing, the box, settings (`extend/plugins/`, `extend/grow/`, `extend/box/`, `extend/src/settings/`)

Written on 27 December 2026.

| File | Makes |
|---|---|
| `plugins/address.ts`, `plugins/fetch.ts` | what a person may type, in one spelling; one exact commit as data, and whether it belongs to that repository and follows the one from before. Links, programs and files over 1 MB are left out and named |
| `plugins/formats.ts`, `plugins/skill.ts`, `plugins/servers.ts` | what lies in a folder, for each format; a skill, a command or an agent in our form; a server as the draft of a connector, with the name of a key and never its value |
| `plugins/licence.ts`, `plugins/mind.ts`, `plugins/card.ts` | the licence and what it allows; what is odd, with the line; the offer on one screen |
| `plugins/look.ts`, `plugins/add.ts` | `look`; `add`, `updates`, `removePart`. Shared parts go through `addImport` of the factory |
| `plugins/tree.ts` | a change of files tried out before anybody sees it, and what it would ask |
| `plugins/lists.ts`, `plugins/collections.json` | public collections of skills, and the DeepSeek Harness list |
| `plugins/tools/prove.ts`, `plugins/tools/proof.json` | reads 17 real sources again at fixed commits and says what is different from last time. Needs the network, so it is not a test |
| `grow/missing.ts`, `grow/store.ts` | the tool `missing`; notes that say the same; `grow.db` in the state folder |
| `grow/draft.ts`, `grow/judge.ts` | the brief for the maker, and what of its work counts; what a change really changes, the verdict of a trial, by itself or not, and the rules for words |
| `grow/index.ts`, `grow/card.ts` | `openGrow`: making, review, trial, the way in, `settle`, `undo`, counting and tidying up; the question on one screen |
| `box/skills/`, `box/trials/`, `box/index.ts` | the eight skills, their trial tasks, and the reason for each |
| `src/settings/find.ts`, `explain.ts`, `change.ts` | `findSettings`; `explain` and `page`; `changeSetting` and the reset, which change one line and keep the rest of the file |
| `src/card.ts` | `card()`: the one question for a plugin, a proposal or what the resolver asks. The card of a change outside comes with `ask` of the connectors |

### Joined (`extend/src/`)

| File | Makes |
|---|---|
| `whole.ts` | `openExtend`: one factory with its vault rules, connectors, wishes and settings. The only place that calls `vault.allow`, because that replaces every rule of a factory. What the service uses a key for beside the files comes in as `beside` |
| `commands/` | one function for each thing a person or a program can ask for. Each shows one card first and does nothing without a yes. `ways` says which operation of `api/` uses which; `forms.ts` gives the answers in its forms |
| `bridge.ts`, `line.ts` | connectors live in the service, next to the vault, and the engine is a process of its own. Between them is a private socket with a token. The engine's end is `line.ts`, which needs no package and never holds up a session for more than 30 seconds |
| `index.ts` | exports what `ExtendModule` names |
| `../bin/try.ts`, `../bin/stage.ts` | the program to try it in a terminal, and its throwaway factory |

An answer to an earlier question is a stranger's text too. A session that finds one in its brief therefore counts as one that has read strangers' words, and is given only what its role may use.

## 8. What the others change

Factory, engine, service, command and outside agents have their part. The pages of the app are left.

## 9. What was tried, and what was not

**In a second round two attackers read and tried `vault/` and `extend/`.** The faults they found in the code were mended the same day, with tests that failed before. The last run after that, on 27 December 2026, 10:51 to 10:59:

| | On a Mac | On the test server, in a sealed container without a network |
|---|---|---|
| `vault/` | 124 pass | 121 pass, and the 3 for the Keychain are left out |
| `extend/` | 332 pass, and 90 are left out: 84 need the MCP client, 6 the engine with step 2 | 408 pass, 14 are left out |
| `extend/` in a copy with steps 2 and 3 | 338 pass, 84 are left out | 414 pass, 8 are left out |

After the mending the vault also ran once more as a service of a real systemd, and programs of others in real containers. The numbers and the mistakes made on purpose below are of the first round.

**Tried on 27 December 2026.** The MCP client 2.6.0 in a sealed container without a network on the test server (Bun 1.4.5), as source and as a compiled program, against two small stand-in servers: it talks the new form and falls back to the old one by itself; all sending goes through our own function, which added the key, so the client never had it; another host was refused; a stop ends the call. It adds about 0.5 MB to the program. Lists of 74 real tools went through it unchanged. Seen that morning: the service refuses what setup on Linux writes, and reads `port: null` as 4180. The map of settings agrees with the resolver, the box and the service: 12 tests; four mistakes made on purpose were found. The types of a connector's tools, of the tool `missing` and of the vault's door fit what the engine and the MCP client take.

**The vault, tried on the same day.** 118 tests on a Mac, and the same on the test server (Debian 13, without the ones for the Keychain), with made-up values and made-up services; 38 mistakes were put into a copy one at a time, and each made a test fail.

- *On a Mac* the key was in a Keychain made for the test: it was there after a restart, could be changed, and a second program of the same user found the item and did not get the key.
- *On Linux* it ran as a service of a real systemd, as its own user, without a screen and without a network, with a key from `systemd-creds`: through a kill and a restart, a change of the key, and a start with the wrong key.
- *With real certificates* a wrong name or a strange issuer sends nothing, also when the environment switches that check off. A proxy sees only the encrypted connection.
- *On a full disk* nothing is sent and nothing is stored, and the old value still works afterwards.
- *Afterwards* every form of every value was searched for: in all files, the log of the service, its output and errors, the list of processes and their environments, that of a program it started, the database and a backup. There was none. One that was left there on purpose was found.

**Connectors, tried on the same day.** 187 tests, with stand-in servers of both forms, over an address and as a program. Among them are servers that lie, flood, send elsewhere, ask back, change their tools, stay silent or stop in the middle of a change.

- *In a sealed container* without a network, with the client: all but the container tests ran and passed. The client was never run anywhere else.
- *Programs of others* in real containers, with a program of our own in their place: no network, no writing, only the hosts they may reach, the key added at the door and in no command line, and nothing left behind.
- *Real services*, each listed and called through one way out to nine named hosts: AWS documentation (which still speaks the form of March 2025), Cloudflare documentation, Context7, DeepWiki, Exa, Hugging Face, Microsoft Learn, npm and OSV. The registry was searched once.
- *With the vault* of section 7 A: signing in with a browser, with a pasted address and with a code against a stand-in service, then trying, approving, reading, a change after a yes, and a refusal once the rule was gone. It is `extend/test/connect/joint.test.ts` now.
- *28 safeguards* were taken out of a copy one at a time. 25 were noticed at once, and for the other three there are tests now. The client's own file and the containers were not part of this.
- *As one program*, built with the client inside, it connects to a stand-in server.
- *Finding tools:* with 36 questions of our own and 74 real tools, the engine's search has the right one first 18 times, and 23 times among the three it shows. A better ranking reached 18 and 26, too little to add it.

**Plugins, tried on the same day,** and read once more after the mending. 17 real sources, each at a fixed commit, read and never run: six for Claude Code, two for Codex, one for Agent Plugins, Droid and Pi each, four for DeepSeek Harness and two plain collections. What came out, by name, is in `extend/plugins/tools/proof.json`. A second listing with git and a comparison of the changed lines agreed with it. In a factory made for it, every maker got the skills, no judge did, and nothing new was asked. Two were refused as a whole because their licence forbids a copy. Of one no part could be used.

**Self-extension and the eight skills, tried on the same day** with made-up answers in the place of the models: from three notes to a skill in the files, every single reason for a question, a stop in the middle, a change by a person in between, the budget of a day, taking back, and going out unused. For each of the eight trial tasks, a usual result fails, a good one passes, and doing nothing fails; both results were written by us.

Together 103 tests, on a Mac and in a sealed container without a network on the test server. 48 mistakes were put into a copy one at a time. 40 were found at once, and for the other eight there are tests now.

**All of it together, tried on the same day.**

- *The program `try.ts`*, on a Mac and on the test server, once more after the mending: OSV with two of its tools for one role, called through the engine's own tool server; a stand-in service that got the right key at the vault's door, which no agent had; one skill of `obra/superpowers` at a fixed commit; a skill that scripted agents missed three times, made, reviewed, tried and taken into the files; the settings; and all of it taken away again. In a sealed container, with the MCP client, also Microsoft Learn with two of its tools for one role and a third one refused.
- *Service and engine as two processes*, with the bridge between them, and a small engine half made for the test.
- *The real engine and the real service* in a copy of the repository with both differences in it: the tests of all nine folders ran there on a Mac, once more after the mending. Those of `vault/`, `extend/`, `factory/`, `engine/`, `cli/` and `linux/` passed. In the other three, which were being changed at that moment, nothing failed because of the differences. On Linux, in a sealed container with the MCP client, those of `extend/` and the ones of `server/` for engines, projects and improvements passed as well. In the first round 13 mistakes were made there on purpose, and 12 were noticed. The last one took away a check that two others make before it.

**The built program on a server, tried on the same day,** on the test server in a container with systemd 257, with made-up values. A server was set up by a build without the step that makes the vault's key, got two keys and a stand-in service with one of its tools, and was updated: everything worked as before. The setup run once more made the key, and at its next start the vault opened with it, with the same two keys. A backup of that was restored on a second server: it said that the keys are closed, and the recovery word opened them. Keys, the service and `private.terms` were there. The two made-up keys were in no file, log or process list. The recovery word was then in one file, `api.db`. That has been mended since: `api/test/secrets.test.ts` looks at every file. The stand-in got no key, because a key only goes out over HTTPS.

**From earlier steps, not repeated here:** the counts of the registry and of the DeepSeek Harness list, the sign-in methods of 41 services, the 1,636 skills, and the incidents.

**Not tried:** any real sign-in, any call to a real service with a key, a real 1Password or HashiCorp Vault, the Keychain with a program that Apple's certificate signs (until there is one, a Mac uses the private file), two programs that make the first Keychain key at the same instant, a server with a TPM, git older than 2.40 (the engine refuses it, and adding a plugin fails with a message that does not say why), any image of others (Grafana, Terraform), the service with the real engine as its process and connectors between them, connectors with a real model, a service whose own sign-in page leads on to a real one and does not say who it is (a person can be misled there), and anything of plugins, self-extension or the eight skills with a real model: whether one of them helps is not known. The engine can do it now, and `extend/test/grow/live.ts` is the first run for it. It needs a model that is signed in. The limits for calls, seconds and size, 2 dollars a day for self-extension, and 50 tasks or 30 days are first guesses.

## 10. Questions for the owner

1. **A public address for Daychain.** 20 of 41 services let an app sign in when it describes itself at a public HTTPS address. Without one, you make a key or an app of your own at each service. *Advice: start with keys, and add the address when Daychain has a home on the web.*
2. **Improving itself without asking.** *Advice: on, within section 4 and 2 dollars a day. Anything with new access asks.*
3. **The DeepSeek Harness list.** *Advice: offer it, off at first, after the better collections.*

## Sources

MCP [2026-07-28](https://modelcontextprotocol.io/specification/2026-07-28) and its [registry](https://registry.modelcontextprotocol.io); [`@modelcontextprotocol/client`](https://www.npmjs.com/package/@modelcontextprotocol/client) 2.6.0; [Agent Plugins](https://agent-plugins.org) 1.1.0; [systemd credentials](https://systemd.io/CREDENTIALS/); [Open Factory Spec](https://github.com/warpdotdev/open-factory-spec) 0.2.0. The addresses of the services are in the catalogue, one file for each, with where they were read.

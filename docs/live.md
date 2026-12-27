# Putting a product live

**You cannot put a product live with Daychain yet.** The parts in `live/` were tried on a test server, and no factory uses them. This page is the design.

Today the factory stops at the merged change. This page settles what comes after it: a product goes live after your yes, it is watched, and you can go back to the version before. You need no pipeline and no knowledge of servers.

Status, 27 December 2026: the keeper, the front, the release side and the targets are built in `live/`. They were run on a test server with two small products. **Nothing in the other folders uses them yet** (section 11), so no factory can put anything live today. Domains, certificates and visitors from outside are not built. What this page describes and is not there yet is marked *not built*. Section 12 says what was run, section 13 what nobody has shown yet.

**To see the whole way yourself,** on a Linux computer with Docker and Bun, from a copy of the whole project: `sudo bun live/bin/try.ts`. It asks you what a real one would ask, and removes everything at the end. With `--folder your-product` it takes a product of your own, and `--live file.yaml` says what that keeps and how it starts. When the computer is a server, it prints the one `ssh -L` line that opens the pages on your own computer.

**Words.** A *release* is one exact state of the product, built once. A *place* is where it runs: a trial or live. A *target* is what carries a place: a server, a workflow, a provider. The *keeper* is a small program on the server that starts, watches and brings back products. The *front* is the program that receives visitors for all products of a server. *Held* means that visitors wait a moment at the front instead of getting an error.

## 1. What others do, and what goes wrong

Looked up on 27 December 2026. The sources are in section 15.

| Tool | How it does it | What goes wrong | What we take from it |
|---|---|---|---|
| **Kamal** 2.13.0, 18 December 2026 | Builds an image and pushes it to a registry. Starts the new one beside the old one, asks `/up`, switches its proxy, lets the old one finish. Goes back to a container it kept | Changes of the database are left to you, and the page about going back says nothing about data. Old containers go after three days. Its proxy had two security reports in October 2026 | Beside each other, ask first, keep the old one. We add the data |
| **Dokku** 0.38.34, 30 October 2026 | The same on one server, started by a git push. A task before the switch can change the database | Without checks of your own it waits ten seconds and assumes that the product runs. No copy is made before the change | No check means not live |
| **Coolify** 4.7.13, 19 December 2026 | The same with a web page | Its own page says that replacing without a gap is not guaranteed, and that going back does not bring back data. At least 60 published security reports, 13 of them critical, mostly text from a field that ended up in a shell command | Commands are lists of words, never a shell. Names are checked. No web page with an administrator's rights |
| **Caddy** 2.11.9, 5 November 2026 | A front that gets and renews certificates by itself. Takes a whole new configuration without stopping, and keeps the old one when the new one is wrong | A new configuration closes open streams unless told otherwise. Several security fixes in 2026, so it needs quick updates | Meant to stand before our own front (section 8). *Not built* |
| **Docker** by itself | Swarm can replace one after another and go back | Its services always listen on every address of the server. The standard log grows without an end. Published ports go around the usual firewall of Ubuntu. Before version 28 neighbours on the same network could reach ports that were meant for the server alone | No published ports at all. Logs with a limit |
| **systemd** | Starts programs again with growing waits, gives them secrets as files in memory, limits what they can touch | Knows nothing about two versions, data or visitors | Meant to run the keeper and the front, not the products |
| **GitHub workflow** | Runs what the repository says, with a record of what went where. Since February 2026 a start by hand answers with the number of its run | Approval by a named person in a private repository needs the Enterprise plan. A run starts from a branch or a tag, not from a commit | The yes stays with Daychain. A tag on the exact commit says what was meant |

Two things are missing everywhere. Nobody says to the owner **what going back does to the data**. And nobody proves before the switch that the changed data still works with the old version.

## 2. What you see and decide

You are asked at one point: when a release is ready. Everything before it has already happened, and you can look at it.

> **Put "Search in the shop" live?**
> Version 2 takes the place of version 1.
>
> **New for your customers, in the words of the factory** (you can change them)
> - Customers can search for products by name.
> - Customers can leave a note with their order.
>
> **Proven**
> 4 of 4 agreed behaviours were seen working in exactly this version.
> The change of the data was tried on a copy of your real data. It took 0.5 seconds, and nothing was lost.
> No password and no key of yours is in it.
>
> **Not proven** Here stands each behaviour that nobody could see working, by name. Without any, this part is not there.
>
> **What could go wrong**
> Visitors wait about 2 seconds while it changes over. Whoever is in the middle of something gets up to 30 seconds to finish it, and then it takes that much longer. Whoever has waited 10 seconds reads "Back in a moment".
>
> **Your data** A new field "note" in "orders". A copy is made first.
>
> **Going back** Visitors wait about 2 seconds. Everything that customers entered stays. By itself, if it fails in the first 30 minutes and the version before did not fail in the same way.
>
> **Goes to** *shop.example.com*   **Try it first** *the address of the trial*
>
> **Put it live**   **Not now**

These are the words that the code writes, taken from a run of `bin/try.ts`; only the address is an example, because there are no addresses yet. In a terminal and for an outside agent it is the same card as plain lines (`cardLines`). The card in the app is *not built*. When the change throws something away, that stands first under "What could go wrong", with how many entries it was and how many are left.

After the yes there is one sentence about the place: *"Live for 3 hours. It answers in 80 ms, with no errors. The last copy of its data is 2 hours old, and it is on this server only."* Next to it belongs **Go back**, with what it costs.

| What | Settled | Why |
|---|---|---|
| Who writes the card | Code writes what is proven, not proven, the data and going back. A model, or you, only writes what is new for customers. Such a line cannot begin a new line, move the cursor or look like another part of the card | A model must not be able to make a risk sound smaller |
| Not proven | Always on the card, by name. It never disappears into a number | You decide whether it matters. Hiding it would make the yes worthless |
| What the yes covers | One digest over everything in `Offer`: version, place, addresses, the server or workflow that brings it there, settings, names and version numbers of secrets, data, limits and the words you read. If one of them changes, you are asked again. One yes is one time: it cannot be used for a second order | Otherwise you agree to one thing and another goes live |
| How long it holds | It has to be used within 15 minutes after it was given. An offer nobody answers ends after 7 days | What is live moves on |
| Who gives it | An owner. An outside agent or a program can prepare and show it. Its call has to become a question to you, in the way of section 6 of [api.md](api.md) (*not built* for releases). The keeper refuses a yes that names neither a person nor what you allowed for this place, but it takes the word of the factory for who that was | No agent and no program gives the yes |
| Without asking | Off. An owner can allow it for one place, for at most 90 days (`ALONE_DAYS`), after a first time by hand, and if wanted only within certain hours. Then only a release that changes no data, address, host, secret, setting or limit and has nothing unproven goes live by itself. A version that went back once always asks | You may want it for one product without weakening the others. It is stored in the factory's record and not in a file, because agents may propose changes to files |
| Going back by itself | Off until you allow it. Then for this place, within the time you chose after going live, at most 24 hours, and never when what customers entered would be set aside (section 7) | Going back is also a change for customers |
| Going back by hand | Any person who works here, as long as everything that customers entered stays. When something would be set aside: an owner, who reads that first. A program gets a question. It goes one version back, not further | When it burns, the first person there has to be able to help |
| The trial | The same image, with made-up data and its own test secrets. A project has one at a time, and it ends by itself with its offer, or earlier when a product for customers needs the memory. It can be opened again. On the server it can have a word that a stranger has to know. Opening it inside the app is *not built* | The trial must not touch customers, and a stranger must not find it |
| Telling customers | *Not built.* The factory may write a draft. It sends nothing | It is a promise in your name |

**Only a person decides:** the first time live, a new place, a domain, a new host or secret for the product, any change of the data, other settings or limits, stopping and starting, putting a copy back, throwing one away, closing a place, spending money, and telling customers. `mayGoLive` and `whoDecides` in code answer this, never a model.

## 3. Targets

One small interface, `Target`: look, bring, order, report, state, events, logs. The card shows only what the target can do and names what it cannot.

| | Your Linux server | Workflow of the repository | Own command or provider |
|---|---|---|---|
| State | first, complete | second | add-on |
| Trial before | yes | on the server of the factory | on the server of the factory |
| Without a gap | yes | unknown, and the card says so | unknown, and the card says so |
| Going back | seconds, the old one is kept | a person runs it again with the tag of the release before | as the program says |
| Copy of the data | yes | no, and the card says so | no, and the card says so |
| Watching | everything in section 7 | *not built*: the address is asked once, after going live | *not built* |
| Needs | Debian 13 or Ubuntu 24.04, Docker 26 or newer, the keeper, 1 GB of free memory | a file with `workflow_dispatch` and one input, and access to the repository | a program, its secrets, the hosts it may reach |

**How it finds out what is there.** `look()` only reads: system, processor, memory, disk, Docker, the wall of section 4, the front, and whether some program listens on ports 80 and 443. It does not say which program that is. It says for each line whether it is enough and what to do otherwise, and proposes one place with everything that acts by itself switched off. In the repository it finds workflows that can be started by hand. Finding the files of known providers, and running behind a program that already has these ports, are *not built*.

| What | Settled | Why |
|---|---|---|
| Another server | Over the SSH connection that `linux/` already uses, to the keeper's door (`keeper line --door …` on the other side, `lineOver` on this one). The image goes over the same line, in pieces whose length is said before, so that half an image is never taken for a whole one | No registry, no account, no open port |
| Processor | A release is built and tried on the kind of processor on which it will run. In the first version the factory and the server must have the same one, or it says no | What was tried has to be what runs. A Mac with Apple's processor and a normal rented server differ, so there the factory runs best on the server |
| Workflow | A person sets the tag `daychain/release-14` on the commit and starts the workflow on it. Daychain says exactly which tag, commit and workflow, finds the run, compares its commit, and then looks at the address itself. Setting and starting it for you is *not built* (section 10) | A workflow that ended green says nothing about the product |
| Its file | The factory may propose a workflow, and that change always needs your yes | It is already in the list of files that deploy (`DEPLOYING`) |
| Own command | In a sealed computer with only its secrets and hosts. It answers in lines of JSON | A program from elsewhere is a stranger |

## 4. A release

| What | Settled | Why |
|---|---|---|
| From what | A whole commit. That it is merged on the factory's branch with a green gate is for the engine to make sure of: `live/` takes the commit it is given | Nothing goes live that did not pass |
| Built | Once, from the approved recipe, in a sealed computer that reaches only the hosts of the recipe. Then the work folder is packed onto the base image, in a container that is never started | No Dockerfile and no build tool. Nothing of a running container gets in |
| Left out | git data, files with keys, `.env` files. What the setup puts outside the work folder is not in it either, and the trial finds that out | A key in an image is a key for everybody who gets it |
| Its name | A digest over layers and start command, without dates | Docker's own number differs for the same content, because it holds the date of making |
| The one that was tested | The trial that is tested runs this very image. Trial, live and going back all start it. It is never built again | "It worked in the test" only counts for the same bytes |
| No secrets in it | Before it is stored, the image is searched for all values of the vault and for everything that looks like a key. A find stops it | The last place where it can still be stopped |
| Settings and secrets | Per place. The offer has names and version numbers. The values come from the vault at the last moment. New settings or a new secret start the same version anew, and are taken back when it does not start with them | The same image for trial and live |
| How a secret arrives | A file in memory, readable only by the product. A small start script hands it over as an environment variable. Not in the image, the settings of Docker, a log or an event | Whoever can look at a container does not see it. The product itself does see it |
| After a restart of the server | The keeper has a sealed copy with a key that systemd gives it | A product must come back when no factory runs. It does not protect against somebody who is administrator there |
| Its room | A closed network of its own, no rights, a file system that can only be read, limits for memory, processor and processes. It reaches only the hosts you approved, by name | A product can be hostile or be taken over |
| Not the server either | A rule in the server's firewall closes the way from the product to the server itself | Tried: without this rule the closed network of Docker still let the product reach the server's own SSH |

## 5. Data

A product that keeps something says where: files, SQLite, PostgreSQL, or somewhere else. Finding that out without asking belongs to the factory and is *not built* (section 11). Until then it stands in the recipe under `live`, and what nobody names is gone with the next version.

| What | Settled | Why |
|---|---|---|
| Changes | Forwards only. No program that turns a change back | Such programs are almost never tried and cannot bring back what was deleted |
| A copy first | Always before a change. Opened, checked and counted before anything goes on. Written under another name and renamed at the end | An interrupted copy looks like a real one |
| Tried on real data | The change runs on a copy of the real data, twice, in a room without a way out. Code compares the form before and after, how many entries there are, and the sums. Then the new version and the old one are started on it. No model sees any of it. What it throws away stands first on the card. Without a rehearsal nothing goes live over data | It finds what made-up data does not have, and shows how long it takes |
| "Only adds" | New tables, new fields that may be empty, ordinary indexes. The old version is started on it as well. Going back keeps all data | Both versions can work with it |
| "Breaks" | Everything else, also what code cannot compare. The card says: *"The version before does not work with the changed data any more"*, and that going back sets aside what customers enter after the change. Splitting such a change by itself, so that one release adds and a later one takes away, is work for the factory and *not built* | Honest before the yes, not after |
| The trial of a change | The trial starts with data made by the version that is live now, and changes it. Then the user tester uses it, also to write | Tried: after a change that broke things, both versions answered "ready" and could not take an order |
| Going back with data | The copy comes back. What was entered since then is set aside for 30 days, not deleted. `setAside()` shows exactly these entries, by table, and which files are new, for SQLite, PostgreSQL and files. Only to people: it holds what customers wrote. Of one table at most 1,000 entries are shown | Orders from the time in between can still be looked up and done |
| Two versions on one database | Only when the recipe says `beside`. The standard for a product that keeps something is `held` | It has to be made for it, also for work that runs at fixed times. Waiting a moment is the smaller harm. On the test server, with other work going on there, it was mostly 1 to 3 seconds with little data (section 12) |
| Data somewhere else | Daychain makes no copy and says so on every card | It cannot promise what it does not control |

**Copies.** One each day, kept for seven days, and one of each week, kept for four weeks. One before each change, of which the last three are kept, one by hand when you want it, and one before a place is closed. None of these is kept longer than 30 days. After that, going back over a change that breaks things is not possible any more, and the state of the place says so. Each copy is opened and counted when it is made, and one of PostgreSQL is really put back beside the live one for that. `copies.check` reads a copy again later: a copy that was damaged on the disk is marked, and nothing goes back to it. When no daily copy works, it is tried again every hour, and after 48 hours a person is called.

They are on the same server, and the state of a place says so: *"The last copy of its data is 2 hours old, and it is on this server only."* A place elsewhere, and putting the newest one back in a closed room once a week, are *not built*. What a customer has deleted stays in the copies for up to 30 days; the product's privacy text has to say it.

## 6. Going live, step by step

`check → room → hold → copy → change → start → ready → look → switch → after → rest`

1. The yes is compared with the offer and with what is live now. Memory and disk have to be enough, also for the copy, before anybody waits. What customers use goes before a trial: the trial that was not used for the longest time ends first.
2. With `held`, the front lets visitors wait and the old version ends its work. With `beside`, it goes on.
3. The copy is made and opened. With `held` this is part of the wait. A copy from before the wait would miss the orders that came in between, and going back would lose them.
4. The data changes, the new version starts, and its address answers.
5. A short look at the running new version, reading only: code asks the pages that the recipe names under `looks` and compares a word that has to be on them. Without any it asks the first page. Nobody orders anything in the live shop. A user tester looking with is *not built*.
6. The front switches. From here on customers get the new version. The address is asked once more the way a visitor does, and if that is wrong, all of it is taken back.
7. The old one ends its open requests, at most 30 seconds, and stops. It stays ready to come back. The images of the three versions before are kept, but going back always means one version back.

Whoever still has something open when the 30 seconds are over is cut off. A stream, such as a chat, has no end and is not waited for.

| What | Settled | Why |
|---|---|---|
| Something fails before the switch | The new one goes away and the old one goes on. With `held` the copy comes back, whatever the change did: nobody could write in between, so nothing is lost. With `beside` what was added stays. A change that breaks things always runs as `held` | Customers notice at most a short wait |
| Waiting takes too long | Whoever has waited 10 seconds reads a plain page: "Back in a moment". It goes on meanwhile. A new version has 60 seconds to answer, and a change of the data three times what it took in the rehearsal, at least a minute. Only after that everything is put back. When the rehearsal already took longer than 10 seconds, everybody reads the page from the beginning, and the card says for about how long | Browsers give up, and a slow start is not a failed one |
| No room, no turn or no answer | That is said as "later" and never as a verdict: the same release can be tried again | A full disk says nothing about a version |
| Killed in the middle | Every step is written down before and after it. Names follow from the number of the release. Whoever starts again looks at what is there and goes on. If the server itself was off, what had been started is started again | One release, not two. The same order a second time does nothing |
| Two at once | One order at a time for each place. Going back is first in the row | Otherwise the order decides by chance |
| What the engine knows | It asks the keeper with the number of the order. No answer is never "it failed": `waitFor` goes on asking for two minutes, and what comes after that is "later" | The same rule as for a pull request |

## 7. Watching

The keeper asks every ten seconds and counts what the front saw: how many, how many failed, how many the product refused, how long. It keeps no address of a visitor, no path and no content. Visitors who read the page of the front are counted apart. *Normal* is worked out from the last 14 days of this product, once there are three.

| What | It counts as a fault when | What happens |
|---|---|---|
| Down | three checks in a row fail | started again; a person is called if it stays |
| Errors | at least 5 failed, over 5 percent, and three times the normal, within 5 minutes | noted; going back if allowed |
| Refused | at least 10 that the product itself turned away, over 20 percent, and three times what is usual or was with the version before, within 5 minutes | noted. It never goes back by itself for this |
| Slow | the slowest twentieth takes over a second and twice the normal, for 10 minutes, with at least 50 requests | noted |
| Crash, out of memory | three times in 10 minutes. Out of memory is noted from the first time | started again; a person is called; going back if allowed |
| Disk | the room of a product is 85 percent full, or will be within 7 days. Or the server itself has less than 3 GB free | noted; at 95 percent, or below 1 GB, a person is called. Below 1 GB nothing new goes live |
| Copy | the daily one was not made. It is tried again every hour | noted; after 48 hours a person is called |
| Certificate, address | *not built*, because there are none yet | |

*Noted* means that it is in the state of the place and is told as an event. Within the first 30 minutes after going live a person is also called for errors and for refused requests, because then it is most likely the new version. *Calling* a person means that the fault says so (`called_a_person`): sending the message is work for `server/` and *not built*. These numbers are proposals that no real product has tried yet.

**It goes back by itself only if all of this is true:** you allowed it for this place, the release has been live for less than the time you chose, the product is down, keeps crashing or has errors, the version before was not about as bad, everything that customers entered stays, nobody changed its settings since it went live, and it has not already gone back here. `mayGoBack` in code decides. Otherwise the fault says in one sentence why it stays as it is. When a new version goes live, what was wrong with the one before ends with it.

**A fault becomes work.** `signalOf` makes one signal of it for each kind and release, with times and numbers and without a word that the product wrote, because its messages can hold names of customers. Handing it to the engine is *not built* (section 11). A signal has room for the place in the source and for the shape of an address, such as `/orders/*`, but nothing fills these in yet. The messages stay in the log on the server, for you.

**What it cannot see.** The keeper looks from the server itself. If the whole server or its line is gone, nobody is left to notice. Letting a second server watch the first is *not built*.

## 8. Several products, domains and certificates

| What | Settled | Why |
|---|---|---|
| One front for a server | Two parts. An own small program (`live/src/front/gate.ts`, 265 lines) knows the places, lets visitors wait, switches and counts. It listens on 127.0.0.1 only. Caddy is meant to stand before it for ports 80 and 443 and the certificates: *not built* | Two programs cannot have port 443. What strangers send is read by Caddy first |
| Why not Caddy alone | A request that already waits has to go to the new version, at an address that was not known when it came. According to its pages, Caddy waits for one address and does not move such a request after a change of its configuration. This was read, not tried | With the own part 0 requests were lost in section 12 |
| How it is told | The keeper makes all routes from its record and hands them over in one piece, over a socket that only the keeper can open. The front keeps them in a file and goes on without the keeper | It is all right or all as before. Never edited by hand |
| Updates of Caddy | *Not built.* A fixed version with its checksum, brought by `server:update`, within a few days after a security fix | It had several in 2026 |
| Domains | *Not built.* You type the name. Daychain shows the exact lines to enter at your provider and waits until it sees them. Only then does it ask for a certificate | An authority allows five failed tries an hour for a name |
| Certificates | *Not built.* Let's Encrypt, by itself. Renewed when a third is left, not after a fixed number of days | Their life goes from 90 to 64 days in February 2027 and to 45 in February 2028 |
| No domain yet | The product answers on the server itself, under a name that ends in `.localhost`, and through one `ssh -L` line on your own computer. That the app opens it over its own connection is *not built*. A certificate for a bare address of a server exists since January 2026, for about six days each; it is offered only once it was tried | You can start without buying anything |
| The terms of the authority | *Not built.* The owner accepts them once, when the first domain is added | A contract is never accepted by a program |
| Who owns a name | One place. A second one that wants it is refused, also from another factory | Otherwise one product takes the visitors of another |
| Limits | Each place has its own. The sum of all places, with 512 MB in reserve, may not be more than the server has. The factory's sealed computers are *not counted* in this sum: only a release that runs beside the old one also looks at the memory that is free at that moment | A trial must not push a shop out of memory |
| Its own networks | Each place has a closed network of its own. All of them come from one range, by default 10.213, and with its own firewall table for each range (`--range 10.215`). So two keepers can work on one server | A range that the server already uses can be avoided |
| Logs | Kept for 14 days in one file a day, with a limit on size. They go when the place is closed. Shown only to people of the factory. Never given to a model by itself | Customers' data may be in them |
| Closing a place | A last copy is made and kept for 30 days, then everything of it goes | Clear when it is over |

## 9. How the parts fit

```
 app, command, outside agent ── service ── engine ── live/ (prepare, offer, card, rules)      not built: everything left of live/
                                             │ yes of a person          │ order
                                             ▼                          ▼
                                       record of releases     keeper (own service, own record)   
                                                               │            │            │
                                                             Docker       front       copies
                                                               │            │
                                                         closed network ◄── visitors (80/443: not built)
```

| What | Settled | Why |
|---|---|---|
| Ways in | Every step is an operation of the catalogue in `api/`: call, command, outside agent, app. A program can look, prepare, copy, check a copy, watch and read. What needs a person becomes a question. The names are in the catalogue already, and all of them answer `not-built` until the engine has `live/`. What is still missing there stands in section 11 | The app is optional, and nothing can be done only there |
| The keeper is not part of a factory | It is meant to be a service of its own, `daychain-live.service`, one for each server, with its own data in `/var/lib/daychain-live`. The program is there, the service is *not built* | A factory restarts, updates and stops. A shop must not. The factory's service also has no right to open port 80 |
| Its doors | One socket for each factory, in a folder only its user can enter. A factory sees only its own places | The door says who asks. It needs no password |
| Customers' data | Not in the folder of the factory | Otherwise it is in every copy of the factory, and an agent's folder is next to it |
| Its record | SQLite: orders, steps, places, routes, copies, counts | It has to go on after a restart without the factory |
| Its user | A user of its own, not the administrator and not the user that products run as. So a copy is given to the product's user before it is put back, and taken again after it | Found while building: without this a copy could not be put back |
| Starting again | Docker starts a crashed product again at most five times. After a start of the server only the keeper starts products | First the firewall rule and the secrets have to be there |

**What this does not solve.** The factory's service is in the group `docker` today, and whoever is in it can do everything on the server. So the keeper protects against mistakes and against agents in sealed computers, not against a factory service that was taken over. A real wall needs the engine to run its computers with another Docker than the products. That is a decision for `linux/` and `engine/`, and until then a shop with sensitive data belongs on a server of its own.

## 10. What was built

No new package. Tests that need no container: `cd live && bun test`, or `tools/check live --types` from the top folder. Tests with real ones: `live/test/on-server/`, see section 12.

| File in `live/` | What it does |
|---|---|
| `contract.ts` | the shared types |
| `src/index.ts` | `createLive(o): Live`, what the engine is handed: look, prepare, offer, go live, go back, every other order, trials, releases, copies, what was set aside, logs, events. One yes is one order, also when it is asked twice |
| `src/prepare.ts` | build in a sealed computer, pack, search, trial, rehearsal. Goes on after a stop |
| `src/pack.ts` | from the work folder to an image without a build tool, with the search for keys |
| `src/recipe.ts` | the defaults and the checks, done once here and once more on the server |
| `src/offer.ts`, `src/rules.ts`, `src/words.ts` | the card, its digest, who decides, and the errors that a person may read: `Stop` is an answer, `Later` is none. Pure code |
| `src/trial.ts` | a running trial in the form in which the user tester already uses a product |
| `src/signals.ts` | a fault as a signal for the factory, without anything about a customer |
| `src/targets/server.ts` | a server of yours, through the door of its keeper |
| `src/targets/workflow.ts` | a workflow: prepares the file and says which tag to set, reads runs, compares the commit, looks at the address. It starts nothing |
| `src/targets/command.ts` | the small interface for others: one line of JSON in, one line out. At its top is the whole form |
| `src/keeper/main.ts`, `program.ts` | puts the keeper together, and the program itself, with `--home`, `--run`, `--factory`, `--key`, `--front-admin`, `--front-port`, `--range` and `line --door` |
| `src/keeper/carry.ts` | the steps of section 6 |
| `src/keeper/book.ts` | its record |
| `src/keeper/box.ts` | the only file that calls Docker for products |
| `src/keeper/net.ts`, `out.ts` | the closed network, the rule in the firewall, the door to approved names |
| `src/keeper/handed.ts` | secrets in memory and the sealed copy |
| `src/keeper/data/`, `src/aside.ts` | copy, check, put back, look, compare, and find what was set aside; `inside.ts` runs beside the data in a container without a network |
| `src/keeper/watch.ts`, `normal.ts` | section 7. The second is pure |
| `src/keeper/door.ts`, `logs.ts`, `look.ts` | the doors, the logs, what the server can do |
| `src/front/gate.ts`, `client.ts` | the front, and how the keeper speaks to it |
| `bin/keeper.ts`, `bin/front.ts` | the two programs for systemd |
| `bin/try.ts` | shows a person the whole way in a terminal, with the examples or with a product of their own. It works beside a real keeper, refuses to start a second time, on a port in use or with less than 3 GB of disk, finds what a run that was killed left behind and offers to remove it |
| `example/` | the two small products, and the ways in which a release goes wrong |
| `test/`, `test/on-server/` | what section 12 says |

**Changed against the first design:** the copy is made after visitors wait (section 6). The front has an own part (section 8). The start command is written on the image and is part of its digest (`how`). A project can name pages and a word that has to be on them (`looks`). A rehearsal says why a version did not work. The engine does not have to give out the work folder or start a finished image: `docker cp` and `src/trial.ts` do that.

**Still to build**

- **Certificates and domains.** Caddy before the front, tried with a stand-in authority on 127.0.0.1 (Pebble 2.10.3). Both have to be downloaded first. *Done when* a certificate is made, renewed early and noticed when renewing fails, a wrong record leads to no request, and an open stream survives a change of the configuration.
- **Starting a workflow.** Setting the tag and starting it, with the pattern of `once()` in `engine/src/publish/publisher.ts`. *Done when* a lost answer does not start a second run.
- **The weekly test of a copy** by putting it back in a closed room, copies outside the server, and passing products from the keeper of one version to the next.
- **The user tester beside the running new version,** the place in the source and the shape of the address in a fault, and counting the memory of the factory's sealed computers.
- **Watching where no keeper is:** a workflow or a program of your own is asked, and nobody looks at its address afterwards.

## 11. What the others have to change

Looked up once more on 27 December 2026. `live/` changed nothing of it. All of it is needed before a factory can put something live; `live/` works without it, as `bin/try.ts` shows. Whoever wires it in catches `Later` and asks again: it is never a verdict about a release.

**engine/**

| Where | What |
|---|---|
| `src/contract.ts`, `EngineAction` (line 251), and `MAY` in `src/core/kernel.ts` (line 44) | add `LiveAction` of `live/contract.ts`, and who may do what from `whoDecides` |
| `src/contract.ts`, `EngineEvent` (line 433) | add the types `release` and `place` |
| `src/contract.ts`, `EngineSnapshot` (line 442) and `Ref` (line 28) | `releases`, `places` with their state and the open offer; a `Ref` of the kind `release` |
| `src/core/schema.ts` | tables `release`, `offer`, `place`, `live_order`, only added to |
| `src/core/kernel.ts` | the actions, checked with `gate`. An offer is a question of the class `release` whose stored effect holds `seen`. The offer is made again at the answer and compared |
| `src/core/rules.ts` | `LIVE_NEEDS` for who may do what. A runner with a changed `live` part is `security_lowered`, except when it only gets stricter |
| new `src/run/release.ts` | after a goal is finished: `prepare`, `offer`, `goLive` with the yes, `follow`. Lends a `Workshop` (`live/src/prepare.ts`): the commit as a folder, the approved recipe, the drivers, the values of the vault, and the user tester. It prepares one release of a project at a time, only of a merged commit whose gate is green, and tries again after a `Later` |
| `src/validate/user-testing.ts`, `run()` (line 54) | nothing in it. The new `release.ts` calls it with `trialComputer()` of `live/src/trial.ts` and with the content of the release as `revision`. Behaviours with the surface `cli` cannot be tried on a release that runs, so they come from the check before the merge |
| `src/computer/container.ts`, `ContainerComputer.id` | write down that this is the name of the container. `live/src/prepare.ts` reads the work folder with it |
| `src/computer/shared.ts` | count the memory of live products, by the label `dev.daychain.live.place` |
| `src/loop/signals.ts` | accept `probe` signals from `live/`. Down may have the highest severity, because our own code measured it |
| `src/engine.ts`, `EngineOptions` (line 42) | `live?: Live`, handed in like the vault. Without it the actions answer "not set up". `createLive` needs the places from the engine's record, in `places()` |
| `src/serve.ts` | `GET /releases`, `/releases/:id`, `/places`, `/places/:id`, `/places/:id/copies`, `/places/:id/logs`, and `/places/:id/copies/:copy/aside` for people only |

**factory/**

| Where | What |
|---|---|
| `src/contract.ts`, `RunnerExtras` (line 70), and `src/extras.ts` | the key `live`, as `Partial<LiveRecipe>` |
| `src/contract.ts`, `Directions` (line 360) | protections `live.hosts` and `live.secrets` (fewer), `live.data`, `live.change` and `live.front` (any) |
| `src/contract.ts`, comment above `ChoiceKey` (line 232) | "that is a person's decision. The owner can allow it for one place, in the record of the engine and never in a file" |
| `src/runners.ts` | check it: names of services exist, no shell, `ready` starts with `/`, a name that looks like a secret is not a setting |
| `src/detect/` | find the front service, a build command, SQLite files, PostgreSQL and a command for changes of the database |
| `docs/open-factory-spec.md` | the key under `x-daychain` |

**api/**

| Where | What |
|---|---|
| `operations/places.ts` | is there: `releases.list`, `releases.get`, `releases.prepare`, `releases.word`, `releases.go_live`, `releases.refuse`, `releases.watch`, `releases.roll_back`; `places.list`, `get`, `look`, `create`, `change`, `remove`, `stop`, `start`, `allow_alone`, `logs`; `domains.add`, `check`, `remove`; `copies.list`, `create`, `check`, `restore`. All answer `not-built` |
| the same file, still missing | five calls without which something of `live/` can only be done in code: opening and ending the trial of a release (`openTrial`, `endTrial`), throwing a copy away (the order `drop`, only an owner), reading what was set aside (`setAside`, only a person, never a program), and trying a release on the data of today once more (the order `rehearse`) |
| the same file, `releases.go_live` | an error of its own for "not now" (`Later`), so that an outside agent asks again and does not give up. The `Job` it answers with ends when the order ends, so `jobs.get` and `events.wait` are enough to wait for it |
| `operations/models.ts` | `Release` (line 177) gets the versions made since and never live. `LiveOffer` (line 182): `lines` is one list, and an outside agent cannot tell what is proven from what is not. It needs `proven`, `unproven`, `risks`, `data`, `back`, `alone` and `goes`, as in `LiveCard`. `LivePlace` (line 186) needs the faults, the version before with what going back costs, `loses`, and the state `starting`. `Copy` (line 190) needs `instead` |
| `contract.ts` | the events are there: `release.ready`, `release.failed`, `release.live`, `release.rolled_back`, `place.fault`, `place.well`, `copy.failed`, `domain.ready`. The one for a fault needs its facts and whether a person is called |
| `operations/needs.ts` (lines 23 to 25) | `engine.release`, `live.keeper` and `live.front` are there, and go once the engine has `live/` |
| `operations/projects.ts` (line 26) | `products.open` opens the finished work of a goal. The trial of a release is another thing (see above) |

**server/**

| Where | What |
|---|---|
| `src/main.ts`, `src/engines/` | make `createLive` with the vault and `lineHere(factory)`, and hand it to the engine. For another server, `line` gives a connection over SSH to `keeper line --door …` (`lineOver`) |
| `src/protocol.ts`, `src/sync.ts` | places and releases in what the app gets, and the card in a waiting question |
| `src/notices/`, `src/parts.ts` (line 223, `tell()`) | "It is live", "It went back", "It is down". A fault with `called_a_person` is told at once, also at night: nobody else calls anybody |
| `src/trouble.ts` | the keeper does not answer, a copy failed, a certificate ends |
| `src/http/` | carry the trial to the app over the signed-in connection, on an origin of its own, so that a hostile product cannot reach the app's sign-in |
| `src/policy.ts` (line 117) | a question about a release always shows the card, not free text |

**app/** (a new folder `src/product/`, because `src/live.ts` already is the event stream)

| File | What |
|---|---|
| `ReleaseCard.tsx` | the card of section 2, on the goal page and in the inbox. What the change throws away stands first under "What could go wrong" |
| `LiveLine.tsx` | "Live since …", the state, and **Go back** |
| `ProductTab.tsx` | places, addresses, the versions before, copies with whether each is sound, what was set aside, logs, faults |
| `GoBack.tsx` | says what happens to the data before the button works |
| `PlaceSetup.tsx` | what was found, and the one proposal |

**linux/**

| Where | What |
|---|---|
| `unit/` | `daychain-live.service`: runs `bin/keeper.ts --factory NAME …`, with `--range` where 10.213 is in use already, user `daychain-live`, group `docker`, only the rights `CAP_NET_ADMIN` and `CAP_CHOWN`, `RuntimeDirectory=daychain-live` (in memory), `StateDirectory=daychain-live`, `LoadCredentialEncrypted=live-key` (32 bytes), `Restart=always`, after Docker. `daychain-front.service`: runs `bin/front.ts --port 8080 --admin /run/daychain-front/admin.sock --file /var/lib/daychain-front/routes.json`, user `daychain-front`, no rights. Its folder in `/run` belongs to the group of the keeper, with mode 2750, so that only the keeper gets to its socket. `CAP_NET_BIND_SERVICE` is for Caddy, once it is there |
| `src/contract.ts` | their folders and users, and the command `server:live` in `SERVER_COMMANDS` (line 198). It installs both and shows first what it will do |
| `src/install/steps.ts` | the folder of the door for each factory, below `/run/daychain-live/doors/`, with the group of this factory and mode 2750, so that only this factory can enter. `/run/daychain-live` itself has mode 0711, and these folders have to be there again after a start of the server (`tmpfiles.d`). The two programs and the one-file form of Bun, or Bun itself, on the server |
| `src/update/` | the keeper has its own version. Updating a factory does not touch it, and updating it does not stop a product |
| `src/checks.ts` | ports 80 and 443 and who has them, free memory, less than 5 GB of disk, a warning when Docker's standard log has no limit |
| `src/backup/` | does not contain customers' data, and says so. `src/status.ts` shows the keeper |
| `src/bridge/` | carry the door of a keeper on another server |

**vault/, extend/ and pages**

| Where | What |
|---|---|
| `vault/contract.ts`, `User` (line 113) | `{ kind: "place"; project: string; place: string }`, always `handed` |
| `vault/contract.ts` | a number for each secret that goes up when the value changes. The offer needs it |
| `docs/extend.md`, at `hand()` | starting a release is the fourth caller |
| `extend/settings.ts` (line 315) | `autonomy.publish` says that this cannot be changed. It becomes "Always ask me, except where you allowed it for one place", and points to that place |
| `extend/` | connectors that offer a target or a place for copies |
| `docs/framework.md`, section 5 | "going live is a person's decision, whatever a blueprint says" gets: "An owner can allow it for one place, in the app, never in a file". The table in section 6 gets a note |
| `docs/framework.md`, section 11 | how work reaches the default branch, see section 14 |
| `docs/the-daychain-way.md`, opinion 14 (line 67) | stays. One sentence about the exception |
| `tools/check` | nothing. It has `live` already |
| `AGENTS.md`, `README.md` | one line for the folder `live/`, and how to run `bin/try.ts` |

## 12. What was run

On 27 December 2026, on a test server with Debian 13, 4 processors, 8 GB, Docker 26.1.5 and Bun 1.4.5, while other tests ran there. The programs were the ones of section 10, each with a user number of its own: the keeper with its two rights, the front with none. Everything listened on 127.0.0.1 only, and everything that was made is gone again. All numbers are from the last round, except where it says otherwise. The first 175 cases of the table below ran just before the last change, which only touched the words on the card (`src/offer.ts`). Everything else ran after it, with the files as they are now.

The two products are in `live/example/`: a shop (Node, a page with a server and an SQLite file) and letters (Bun, a page and a background worker with PostgreSQL 17). *Visitors* means one request every 20 ms, every second one an order. *Lost* means an error, no answer or a cut-off one. After each case the orders that the product had accepted were looked up in its data.

**Ended at every step.** The keeper ended itself hard (`SIGKILL`) at one exact point and was started again, for every point of each kind of order.

| Kind | Cases | Requests | Lost | Longest wait in a case: the middle one, the worst |
|---|---|---|---|---|
| A change with a change of the data (`held`) | 28 | 3,897 | 0 | 1.6 s, 3.0 s |
| Going back, data stays | 26 | 2,054 | 0 | 0.9 s, 1.0 s |
| A release that does not start, so everything is put back | 16 | 2,785 | 0 | 2.6 s, 3.7 s |
| Going back with the data | 28 | 3,266 | 0 | 1.5 s, 2.6 s |
| The first release | 25 | nobody visits yet | | |
| At a random moment, some twice | 25 | 3,081 | 0 | 1.5 s, 2.5 s |
| `beside`, with worker and PostgreSQL | 27 | 7,477 | 0 | 0.01 s, 0.02 s |
| A release that needs 14 seconds to start | 7 | 5,729, of which 5,434 read "Back in a moment" | 0 | nobody is kept waiting |
| **Together** | **182, none wrong** | **28,289** | **0** | |

No accepted order was missing in any of them. Earlier rounds did find faults, and each has a test now: the keeper once put a copy back a second time, and 84 orders were gone; and one round ended because a broken line to the keeper came out as an unknown error and not as "no answer".

**When a release is bad**

| Tried | Seen |
|---|---|
| It starts, says that it is ready, and shows a wrong page | Found by the rehearsal, and once more before the switch. 0 of 396 requests lost |
| It looks right, and every order fails | It went live, because nothing showed it before. It went back by itself 1.2 seconds later. **58 of 571 requests got an error.** None of the 227 accepted orders was missing |
| It keeps 1 MB of every visitor | It went back by itself 7.6 seconds after it went live. **15 of 789 requests were lost.** None of the 387 accepted orders was missing |
| Put live again by a person after that | It goes back once more, and then stays there. Never twice in a row without a person |
| Its change throws entries away | The card says it first: *"orders" has 13 entries now and 10 after this. 3 are gone.* |

The keeper looked every second in these runs. With the ten seconds of section 7 more requests are lost before it goes back. In other rounds between 3 and 65 requests were lost.

**When it takes long, or a lot happens at once**

| Tried | Seen |
|---|---|
| A version that needs 14 seconds to start | The card said "about 16 seconds". 764 of 806 requests read the page, none got anything else than the page or the product. When nobody knew it before, they waited at most 10.0 seconds and then read the page. Going back: 0.5 seconds, 0 of 61 lost |
| Somebody waits for a page that takes six seconds, while it changes over | He got it whole. 0 of 389 lost |
| Both products change at the same moment | 0 of 485 lost |
| 352 MB of data, 600,000 entries | The copy took 7.3 seconds, and visitors waited at most 8.3. **The card had said 4 seconds:** the rehearsal was that much faster. In an earlier round it said 10 and it was 9.7. 0 of 459 lost |
| Answers that no server should send | 100 of them: 75 got a plain error in their place, and 25 that broke off in the middle were cut off. Everything else went on, 0 lost |
| A table with 701 fields | Copied, compared and live |
| Other settings and another secret | 0 of 126 lost. Settings with which it does not start were taken back, with the reason |

**What was entered since, and copies**

| Tried | Seen |
|---|---|
| Going back over a change that breaks things, with SQLite and with PostgreSQL | 15 entries came in after the change, and exactly these 15 could be read afterwards, in 0.3 and 1.2 seconds. Nothing of the reading was left |
| One letter in a copy changed, as a bad disk would do it | `check` finds it, the copy is marked, and it does not go back |

**When the server has trouble**

| Tried | Seen |
|---|---|
| A restart, played: all containers and both programs killed, the folder in memory emptied, the firewall rule gone. In quiet times and at five points of a change | Both products answered 1.8 to 2.4 seconds after the programs were started. No order missing. The change was finished |
| A disk of 40 MB, and a change that needs 64 MB | The change is undone, 0 of 150 requests lost |
| The disk for copies is full | Nothing is changed, 0 of 72 lost |
| The product fills its own disk | A fault says so and that a person has to be called, and changes of the data are refused until there is room |

**What a product can reach, and secrets**

| Tried | Seen |
|---|---|
| A way out | It reached only itself: not the server's SSH, not the other product, not the internet. Through the door an approved name answered, another one and 127.0.0.1 were refused |
| Its rights | An ordinary user, a file system that can only be read, no way to Docker |
| Where a secret can be read | In the product, and in its file in memory. Not in what Docker shows, the image, the logs, the events, the files of the keeper or a command line. After closing the place: nowhere |
| A trial with a word | Without it or with a wrong one: refused. It ended by itself, with its data |
| An image over a pipe to the door, as over SSH | 266 MB in 0.6 seconds. A wrong image and half an image were refused and not kept |
| Packed twice | The same content, in 0.2 seconds |
| The keeper as one file (`bun build --compile`, 109 MB) | The first release, a change, going back at all 26 points, what was set aside, and the played restart work |

**The guided tour,** `bin/try.ts`, went through twice beside these tests: with the examples, and with a small product of its own from a folder (`--folder`), where a version that never starts was not offered. Ended with Ctrl+C, by closing the window or by `kill`, it cleared up within 5 seconds. After a hard kill the next start found what was left and removed it when told to.

**Without containers:** 353 tests in `live/`, in about 8 seconds, on the Mac (one of them needs Linux) and on the server. Among them 60 days of copies with a clock that was moved.

**To run it again,** on a Linux server with Docker, as administrator, from the top folder of the project, with an empty folder of yours. It takes about 17 minutes for `kills.ts` and 6 for `scenarios.ts`. It uses only names that begin with `dc-live-dctest`, port 18080 and the network range 10.215, and refuses to start when the port is taken.

```
sudo sh live/test/on-server/run.sh /home/someone/live first.ts
sudo sh live/test/on-server/run.sh /home/someone/live kills.ts change back data fail first random beside slow
sudo sh live/test/on-server/run.sh /home/someone/live scenarios.ts
sudo bun live/bin/try.ts
```

**Tried before building,** with small stand-ins, and still the reason for some decisions: without the firewall rule a closed network of Docker let the product reach the server's own SSH. A stop followed by a start failed every request for 0.5 to 2 seconds. A change that renames a field ended well twice, both versions answered "ready", and neither took an order.

## 13. What nobody has shown yet

- **Anything with the engine.** No goal of a factory went live this way. `bin/try.ts` uses the real build in a sealed computer, packing, trial, rehearsal, card and keeper, but its tester is a few lines of code. A model has not yet used a trial. `src/trial.ts` was tried with a page, a form and an open stream.
- **Any call, command or outside agent.** The names are in the catalogue and answer `not-built`. Section 11 says what is missing.
- **Caddy, domains and certificates.** Nothing of it is built. Until then a product is reachable from the server itself only, or through a line over SSH.
- **A real restart of the server or of Docker.** It was not allowed there, so it was played.
- **The units for systemd.** They are described in section 11 and not written. The key came from a file.
- **A second server.** The pipe was tried on one server, without SSH.
- **A workflow of a real repository, and an own command in a sealed computer.** Both were only tried with stand-ins, without a network and without Docker.
- **The numbers for watching.** None was tried on a real product. That a person is called is written down; nobody sends the message yet.
- **Days and weeks.** Daily copies, the 30 days, the 48 hours and what is usual after three days were only tried with a clock that was moved.
- **The limit for the disk.** The keeper measures every ten minutes. It cannot stop a product that fills the disk quickly.
- **Many crashes at once.** Docker keeps only the last 256 events. When more than that happen between two looks, some crashes are not counted.
- **Images without the usual C library,** such as Alpine. The helper beside the data is the program of the keeper and runs in the product's own image. It should not start there. Then the rehearsal of the first change of the data fails, with a reason that does not help. This was not tried.
- **Docker 29 and newer,** and a server with an ARM processor.
- **Very large data.** The largest was 352 MB in SQLite. Nobody has measured gigabytes, or a large PostgreSQL. Visitors read the page of the front while the copy is made, when that takes more than 10 seconds.
- **More than two products at once.** Two were changed at the same moment.
- **Copies outside the server, and putting one back every week.** Not built.

## 14. Questions for the owner

1. **May a place go live without asking at all?** Built as an exception that is off. The pages so far say never. *Advice: keep it off, and decide after ten releases.*
2. **Where does the first product go?** *Advice: the server on which the factory runs. It needs no other account.*
3. **Which branch is the truth after going live?** The factory merges into its own branch. *Advice: after a release has been well for a day, Daychain proposes to bring the main branch to that commit.*
4. **A place for copies outside the server.** Needs an account or a second server of yours. *Advice: before the first product with paying customers.*
5. **A server of its own for products with sensitive data,** until the products run on another Docker than the factory (section 9).

## 15. Sources

All read on 27 December 2026.

- **Kamal:** kamal-deploy.org/docs/commands/deploy, /commands/rollback, /commands/lock, /configuration/overview, /configuration/environment-variables; github.com/basecamp/kamal (releases, issue 65); github.com/basecamp/kamal-proxy, reports GHSA-g8jf-9mcc-x4f2 and GHSA-g5gj-723m-2f9x
- **Dokku:** github.com/dokku/dokku, docs/deployment/zero-downtime-deploys.md and docs/advanced-usage/deployment-tasks.md
- **Coolify:** coolify.io/docs/knowledge-base/rolling-updates, coolify.io/docs/applications/deployments/rollbacks; security reports of github.com/coollabsio/coolify
- **Caddy:** caddyserver.com/docs/automatic-https, /docs/api, /docs/caddyfile/directives/reverse_proxy, /docs/caddyfile/options; releases of github.com/caddyserver/caddy
- **Let's Encrypt:** letsencrypt.org/docs/rate-limits, /2025/12/02/from-90-to-45, /2025/06/26/expiration-notification-service-has-ended, /2026/01/15/6day-and-ip-general-availability; github.com/letsencrypt/pebble 2.10.3
- **Docker:** docs.docker.com, pages on published ports, firewalls, restart policies, the `local` log driver, Swarm services and the notes of version 29
- **systemd 257:** systemd.service, systemd.exec, systemd-creds
- **GitHub:** docs.github.com, pages on deployments and environments, OpenID Connect and artifact attestations; github.blog/changelog/2026-02-19-workflow-dispatch-api-now-returns-run-ids
- **Data:** sqlite.org/lang_vacuum.html and /backup.html; postgresql.org/docs, pg_dump
- **Watching with few visitors:** sre.google/workbook/alerting-on-slos

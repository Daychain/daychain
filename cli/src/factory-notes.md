# How to change this factory

You are a coding agent, and somebody asked you to change the factory in this folder. It is written in the [Open Factory Spec](https://github.com/warpdotdev/open-factory-spec) 0.2.0. What the spec has no place for stands under `x-daychain`. `daychain guide` prints a longer version of this page, for the Daychain that is installed and for this factory.

## Before you begin

- Run `daychain config:show`. It prints every value and where it comes from. Most of them come from Daychain and are not in this folder.
- Write down only what has to be different. Never copy a default into a file.
- Change one thing at a time, and run `daychain check` after each.

- When the factory runs (`daychain status`), you need no file for most of it: `daychain settings:set <name> <value>`, `parts:create`, `parts:change` and `routing:set` say in plain words what becomes different, `--try` only shows it, each is one version, and `daychain history:back` takes it back. What needs the owner's yes waits as a request.

## Where things go

| To change | Edit |
|---|---|
| Limits, protected paths, names, look | `factory.yaml`, under `x-daychain` |
| The model of every worker | `workerDefaults` in `factory.yaml` |
| The model of one worker, or what it is told | `workers/@daychain/<name>/worker.md`, made with `daychain make:worker <name>` |
| How the project is built, tested and started | the runner that `workerDefaults` names, in `runners/` |
| Addresses the project may reach | `networkPolicy` in `factory.yaml` |
| Where a person is asked | `blueprint.gateOverrides` in `factory.yaml` |
| Something the agents should know how to do | `skills/<name>/SKILL.md`, made with `daychain make:skill <name>` |

What you write below the header of a worker is added to what Daychain tells it. Keep it to rules that hold for this project.

## What you may not do

- **Do not run `daychain trust`, and do not type its code.** That yes belongs to the owner. A change that weakens a protection waits for it. Say plainly what you changed and what it makes weaker, and stop there.
- Do not edit `daychain.lock.json`. `daychain import:update` and `daychain upgrade` write it.
- Do not write a key, a password or a token in any file. Only the name of a secret belongs here.
- Do not raise a limit, open an address, remove a check or allow the same model to judge, unless the owner asked for exactly that.

## When you are done

Run `daychain check` and correct every error. Then tell the owner, in a few plain sentences, what is different now and what waits for their yes.

---
name: set-up
description: Connects this program to a Daychain factory, or finds out why the connection does not work. Use it when the Daychain tools are missing or say that this program is not let in, when the factory is not reached, or when the person wants to set up Daychain or add another factory.
---

# Setting up

Go through these in order and stop at the first that is not right. Say what you found, and let the person do what is theirs.

## 1. Is the command there?

```sh
daychain --version
```

If not: Daychain is not installed on this computer, or it is not on the search path. Tell the person. Do not download or install it by yourself.

*Why:* it is a program that starts agents and holds sign-ins. Which one, and from where, is the person's choice.

## 2. Is there a factory, and is it on?

```sh
daychain factories:list
```

- `connected`: go on with 3.
- `away`, and it is the one on this computer: the person starts it with `daychain up`.
- `away`, and it is somewhere else: the server or the network is down. Nothing here repairs that.
- `signed-out`: the person signs in with a code from there: `daychain sign-in --at <name>`.
- Another factory is wanted: `daychain factories:add <login or address>`. It shows the key of the server and asks the person whether it is right. Do not answer that for them.

## 3. Is this program let in?

The tools say so themselves when it is not. Two ways, both end with the person's yes:

- `daychain connect` shows the programs it knows, and `daychain connect <program>` does one. It shows every change first, asks, and can take it all back with `--remove`.
- Or the first use of a tool makes a request with a code. The person runs `daychain confirm <code>` in a terminal of their own.

Run neither `connect` nor `confirm` for them. Both read a word that only the person knows. If you run them, they end with exit code 3 and nothing happens.

*Why your own sign-in:* the record can then tell you from the person, your rights and limits are your own, and the person can shut you out without shutting themselves out.

## 4. Do the tools answer?

Call `status`. If it answers, you are done: say in one line which factory it is and what it does.

If the tools do not appear, this program has to be started anew after a change of its settings.

## Making a factory for a project

In the folder of the project: `daychain init`. It reads the project, asks a few questions and shows every file before it writes. Those questions are the person's as well: what it may spend, who checks, how much it may do alone.

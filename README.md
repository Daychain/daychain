# Daychain

A software factory run by AI agents. You say what should be built; agents plan it, build it in sealed computers, prove it and hand it to you. You decide what goes in. It is written in the [Open Factory Spec](https://github.com/warpdotdev/open-factory-spec), so every part can be changed as files.

It runs on a Mac or on a Linux server of your own. No version has been released yet.

## Run it from the sources

You need [Bun](https://bun.sh) 1.4.5, git, Docker, and a model: a signed-in Claude Code or Codex, or a local one with the program pi.

```sh
cd engine && bun install --frozen-lockfile && cd ..
cd extend && bun install --frozen-lockfile && cd ..
cd app && npm ci && npm run build && cd ..
cli/bin/daychain up
cli/bin/daychain projects:create --name "Garden shop" --starter web --wait
cli/bin/daychain status
```

`up` says where the app is. Open that address. To sign in, press *I have a link or a code* and paste the token of this computer. On a Mac, this copies it without showing it:

```sh
pbcopy < ~/.local/state/daychain/control/desktop.token
```

Anywhere else, copy the one line in that file. Whoever has the token is an owner here.

`cli/bin/daychain down` stops the factory, `cli/bin/daychain help` lists every command, and `cli/bin/build` makes all of it into one program.

## Put it on a server

Build the program on your own machine, with a folder of Bun 1.4.5 for Linux, then copy it over and set it up:

```sh
BUN_LINUX=/path/to/bun-for-linux linux/build.sh x64
sudo ./daychain-linux-x64 server:install
```

The server needs Debian 13 or Ubuntu 24.04 with git, Docker and an SSH server, and should be used for nothing else. [More](linux/README.md).

## Read on

| For | Page |
|---|---|
| What comes with it and how a factory is changed | [The factory](docs/framework.md) · [The Daychain way](docs/the-daychain-way.md) |
| Keys, connected services, plugins, skills and settings | [How a factory gets new abilities](docs/extend.md) |
| Running it from other programs and agents | [One catalogue, every way in](docs/api.md) |
| What is not hardened or tried yet | [Security](SECURITY.md) |

Daychain is licensed under the [Apache License 2.0](LICENSE). `daychain licences` prints the licences of what a built program carries.

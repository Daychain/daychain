# GitHub

Daychain works on a Git repository on the factory's computer, and none of that needs GitHub. What you can connect is below, each on its own. **None of it has been tried against the real GitHub yet**: the parts that talk to it were tried against stand-ins in tests.

## Start from a repository

A new project can begin from the address of a repository, under *A project at an address* in the app, or with:

```sh
daychain projects:create "Garden shop" --from repository --repository https://github.com/garden/shop
```

The factory copies it. Git uses the sign-in that it has on the factory's computer. Finished work is merged into that copy. Daychain does not push it back and opens no pull request.

## Connect a repository

The list of improvements can also stand on the issues of a repository. It works without them.

1. On GitHub, make a fine-grained personal access token that is for this one repository and may read and write its issues.
2. Put it into the vault. Its value is asked for and not shown:

```sh
daychain key:add GARDEN_ISSUES --hosts api.github.com
```

3. Connect the two, on the GitHub page of the app or with:

```sh
daychain issues:connect garden/shop GARDEN_ISSUES
```

Nothing comes in and nothing goes out before you switch it on. The factory of the project has to be approved first.

## Three switches, each off at first

| Switch | What happens when it is on |
|---|---|
| `reads` | an open issue comes in as a report from outside. It starts, orders, joins and closes nothing |
| `remarks` | one comment of the factory stands under an issue and is changed in place. The issue is closed when the proof is on the main branch |
| `issues` | an improvement that was found here becomes an issue, at most three a day |

`daychain issues:preview` shows word for word what would be written, and `daychain issues:switch remarks --on` switches one on. The factory looks every five minutes, and `daychain issues:sync` looks at once. `daychain issues:disconnect` ends the connection. What was written on GitHub stays there.

## Who is right when both changed

1. What a person wrote on GitHub stays as it is.
2. Open or closed: the last one who may decide counts.
3. The order, the start and the proof are only made in the factory.
4. An issue is closed when the proof is there, never before.

## Other ways in

- **Agents read your repositories.** `daychain connectors:add github` connects GitHub's own tool server by its read-only address, so that agents can read issues, pull requests, code, releases and test runs. It takes a token of its own.
- **GitHub reports to the factory.** `daychain inlets:create CI --form github` makes an address for a webhook of GitHub. Failed runs on the main branch, new issues and security alerts come in as reports. Nothing begins by it.
- **A workflow gives the factory a goal.** The action in the folder `integrations/action` of the sources does this, and its page there says how.

The last two need your factory to have an https address on the internet, which you set up yourself.

## Not possible yet

- Pull requests, reviews and merging on GitHub. The calls for them are named (`publishing.*`), and no factory answers them yet.
- A GitHub App, and a button that signs you in with GitHub.

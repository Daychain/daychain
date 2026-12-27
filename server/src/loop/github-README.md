# The window on GitHub

The list of improvements lives in the factory and works without GitHub. This part lets issues in and a few texts out. `docs/product.md`, section 7, decides; this page says how it is done and where GitHub's own rules stand.

| File | Its one duty |
|---|---|
| `github.ts` | puts the window together, and what everybody calls |
| `github-place.ts` | which repository it is, connecting, the key, and what changed there |
| `github-pass.ts` | what is due: reading, writing, waiting after a failure |
| `github-switch.ts` | the preview, and switching on and off |
| `github-take.ts`, `github-give.ts` | an issue comes in; a text goes out |
| `github-words.ts` | how a text looks there, and the second net |
| `github-hub.ts`, `github-tracker.ts` | GitHub itself, and the seam for others |
| `github-store.ts` | its tables |

## Three switches, each off at first

| Switch | On | Never |
|---|---|---|
| `reads` | an open issue becomes a report from outside, severity 1 at most | starts, orders, joins or closes anything |
| `remarks` | one comment of ours under an issue, changed in place; the issue is closed with proof on the main branch | a second comment, a closing without proof |
| `issues` | an improvement that was found here becomes an issue, three a day | how the team works, what has to stay here |

With all three off nothing is asked and nothing is sent. Connecting, looking at a preview and switching on ask GitHub once each, because a person waits for it. The two switches that write count for the first five texts, letter for letter. `issues.switch` shows them in its question, and the yes below them is a yes to them; whoever took a preview before can give its `seen`. When the texts or the place changed since, it is asked again.

Reading begins with the newest issues, 500 at most, and then takes all open ones from the oldest on, as many a day as there is room for. `days` lets only those in that changed in so many days. An issue is as old here as it is there.

## Who is right

- **Title and text of an issue**: whoever wrote it, on GitHub. We never write there.
- **Open or closed**: a person of the factory, also over GitHub. `person` says which account is whose; the account of the key is that of whoever connected it. "Not planned" puts the improvement aside. "Completed" means that somebody says it is repaired: it is watched, and not called proven. Everybody else changes nothing here and leaves a note.
- **Order, start, proof**: the factory.
- **Our comment**: the factory, but when somebody changed or removed it we stop there and say so, until a person says `again`.
- One proof closes an issue once. When somebody opens it again, it stays open until there is another proof.

## The place

A connection belongs to the number of a repository and not to its name. It is looked at before every single text.

| What changed | What happens |
|---|---|
| another name, same owner | goes on |
| another owner, or public now | both writing switches go off, and the person is asked |
| another repository under the name | all three go off, and the person is asked |
| an archive, or issues are off | waits and says so |

## After a lost answer

A text is written down as `sent` before it leaves. Without an answer nobody knows whether it arrived, so nothing is written for the same thing until it was looked for: a minute later, by the hidden mark in it and the name of our account. Then it is `there` or `never`, and only after `never` is it sent again. GitHub ends a request after ten seconds, so a minute is enough. If GitHub ever took longer, a second comment would be possible; a second issue would be noticed and left alone.

## Limits

30 texts an hour and 3 issues a day for each connection, five in one go, a second apart, one request after the other. When GitHub asks to wait, everything waits, for all projects, also what a person asks for. A wish for more than four hours is taken for a mistake, and then it is tried once more after these. When it has to wait for more than two hours, a person is told. A part of the list that is too large for one answer is asked for again in smaller ones. Other failures are tried again after 1, 2, 4 minutes and so on up to an hour, a refused key after one to six hours. Reading asks every five minutes with the `ETag` of the last answer; "nothing new" does not count against the limit.

## Messages from GitHub

A webhook only says "look now". Its signature is checked over the bytes as they came, its number counts once (`Loop.once`), and nothing that it says is believed or kept. It has to be sent as `application/json`, with the events *Issues*, *Issue comments*, *Repositories* and *Visibility changes*. GitHub does not send a message again by itself, so asking every five minutes never stops.

## What the engine has to offer

`engine/src/publish/github.ts` is the only code that talks to GitHub. It has one guarded request for everything here:

```ts
ask(method, path, what, { body?, etag? }): Promise<{ data, next, etag, scopes, unchanged }>
```

on `ForgeError` the `status` of the answer and `to`, the new address when it is on the same host, and in the options `send`, another way out than `fetch`. Through that every request goes to the door of the vault, which puts the key in: nothing here ever holds it. The rule in the vault is made by `join.ts` while a connection stands, for the *forge* of this one project and for `api.github.com` alone. Whoever gives the key has to allow that host too.

**What is still missing is a way to put the key in.** `secrets.set` of the catalogue is not built. So nobody can connect yet, and `issues.connect` says it before it asks for a yes.

## Another tracker

`github-tracker.ts` is the seam. Linear, GitLab or Jira would be one more file with a `TrackerKind`, and one line in `TRACKERS` of `github.ts`. All rules above stay on our side of it. Two things would have to be looked at then: `Source` in `types.ts` has `github` and no other tracker, and an issue is known by a number.

## Where GitHub says it

Looked up on 27 December 2026.

- Limits, waiting, one after the other, a second between changes, `ETag`: [rate limits](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api), [best practices](https://docs.github.com/en/rest/using-the-rest-api/best-practices-for-using-the-rest-api)
- Ten seconds for a request, 404 in place of 403: [troubleshooting](https://docs.github.com/en/rest/using-the-rest-api/troubleshooting-the-rest-api)
- 301 for an issue that moved, 404, 410, `pull_request`, `state_reason`: [issues](https://docs.github.com/en/rest/issues/issues), [comments](https://docs.github.com/en/rest/issues/comments), [events](https://docs.github.com/en/rest/issues/events), [transferring](https://docs.github.com/en/issues/tracking-your-work-with-issues/administering-issues/transferring-an-issue-to-another-repository)
- Which rights a fine-grained key needs (*Issues*: read, or read and write; *Metadata*: read): [permissions](https://docs.github.com/en/rest/authentication/permissions-required-for-fine-grained-personal-access-tokens), [keys](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens)
- What a classic key opens, `X-OAuth-Scopes`: [scopes](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/scopes-for-oauth-apps)
- Signature, number, size and time of a message: [validating](https://docs.github.com/en/webhooks/using-webhooks/validating-webhook-deliveries), [best practices](https://docs.github.com/en/webhooks/using-webhooks/best-practices-for-using-webhooks), [failed ones](https://docs.github.com/en/webhooks/using-webhooks/handling-failed-webhook-deliveries), [events](https://docs.github.com/en/webhooks/webhook-events-and-payloads)
- The version of the API, 2022-11-28, is supported until 10 March 2028: [versions](https://docs.github.com/en/rest/about-the-rest-api/api-versions)

## Not known

- The numbers in `numbers.ts` are guesses, as far as they are not GitHub's own.
- None of this ever spoke to the real GitHub, only to the stand-in in `server/test/loop/github-stand-in.ts`, which was written from the pages above.
- A fine-grained key does not tell what it may do. That it may not write shows with the first text, and then the person hears it.
- Under the key of a GitHub App the account has another form of name. The engine reads it, and it was not tried here.

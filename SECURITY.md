# Security

## Report a problem privately

Use **Report a vulnerability** on the **Security** tab of this repository on GitHub. Please do not open a public issue for it.

Say what you did, what happened, what you expected, and which commit you used. Do not send real keys, tokens or other people's data.

## What is not hardened or not tried yet

No version has been released.

- **Releases are not signed yet.** There is no public key for releases, so `server:update` takes no file.
- **The vault's key** can be read by programs of the factory's user while the factory runs. A server that was set up by an earlier build keeps the key beside the vault until `server:install` is run again.
- **`daychain server:secret` does not ask where a key may go.** Use `daychain key:add`, which does.
- **A backup is not encrypted** and has the conversations in it.

No test has shown these on a real server:

- the protections in `linux/unit/daychaind@.service`, which the test containers switch off,
- the service with a project, a model and Docker, through an update, a backup and a restore,
- setup on a rented Debian 13 or Ubuntu 24.04, with the app coming in through SSH,
- a power cut on a real disk.

[What is still open](linux/README.md#what-is-still-open) in the Linux page has more.

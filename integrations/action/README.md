# Give a goal to Daychain from GitHub

Gives your factory a goal, waits until it is done and writes down what came of it. Your factory needs an address on the internet. No key is stored: GitHub says which repository and which workflow this is, and the factory lets in only those that an owner named.

An owner does this once. A person says yes to it with their word or passkey:

```sh
daychain programs:create --kind action \
  --trusts '{"repository": "acme/garden-shop", "workflow": ".github/workflows/factory.yml"}' \
  --grant '{"role": "member", "may": ["work"], "projects": ["garden-shop"], "limits": {"usdPerDay": 10, "usdPerGoal": 5, "goalsPerDay": 5, "callsPerMinute": 60, "hours": null}, "ends": 1798761600000}'
```

Then the workflow. This one starts when somebody of the project puts the label `factory` on an issue:

```yaml
name: Factory
on:
  issues:
    types: [labeled]
jobs:
  goal:
    if: github.event.label.name == 'factory'
    runs-on: ubuntu-latest
    permissions:
      id-token: write
      issues: write
    steps:
      - uses: <owner>/<repository>/integrations/action@<commit>
        with:
          factory: https://factory.example.com
          project: garden-shop
          comment: true
```

An issue is taken only after a label, because everybody can write an issue and only people of the project can label one. For any other start, give a `title`.

The step fails when the goal failed. When the time is over first, it does not fail: `state` says `waiting` or `needs-you`, and the factory goes on by itself. `words` has text of agents in it, so never put it into a command.

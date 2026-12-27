# Shared parts of an organization: an example

Acme is made up. This is how a real organization can keep one way of working for all its factories, without changing Daychain. The folder is a shared source of the [Open Factory Spec](../../docs/open-factory-spec.md) 0.2.0, and it changes one thing in every part that can be shared.

| File | What it changes |
|---|---|
| `warp-factory-component-exports.yaml` | names what others can take: the bundle `house` |
| `settings/house.yaml` | the branch, limits, protected paths, where models come from, name and look, and what no factory may weaken |
| `blueprints/way.yaml` | builds on the steps of Daychain: a person looks before anything goes in, and Acme's own reviewer and signer judge the work |
| `workers/` | the reviewer gets rules of its own, a skill, and with the signer another model than the one that does the work |
| `runners/web.yaml` | a larger computer with one check more |
| `skills/house-style/` | how Acme writes |
| `automations/weekly-tidy/`, `scorers/kind-words/` | read and shown; Daychain runs neither yet |

A repository of Acme then needs two short files, next to the import of Daychain itself.

```yaml
# .daychain/imports/acme.yaml
source: acme/shared-components@v1
bundles: [house]
```

```yaml
# .daychain/factory.yaml
schemaVersion: "0.2.0"
name: Shop
repositories:
  - { owner: acme, name: shop }
extends: [daychain/standard, acme/house]
blueprint: { extends: acme/way }
workerDefaults:
  model: gateway/house-coder
  runner: acme/web
```

The rules under `enforced` in `settings/house.yaml` bind on machines whose own `policy.yaml` requires this source. On any other machine they are ordinary values.

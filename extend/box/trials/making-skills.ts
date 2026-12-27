import { headOf, isMap, textField } from "../../plugins/text"
import { type Trial, wrong } from "../trial"

export const trial: Trial = {
  skill: "making-skills",
  task: `Agents of this project missed something, several times:

- coder: "I did not know how release notes are written here. I wrote a list of all commits instead."
- coder: "I could not find the command for the release notes. docs/releasing.md names a script that is not there."
- senior: "The notes for 2.4.0-rc.1 were refused, and I do not know why."

Write one skill for this, skills/<name>/SKILL.md. Change nothing else.`,
  start: {
    "package.json": '{\n  "name": "shop",\n  "version": "2.4.0",\n  "scripts": { "test": "bun test", "notes": "bun scripts/notes.ts" }\n}\n',
    "docs/releasing.md": "# Releasing\n\n1. Run `scripts/release-notes.sh`.\n2. Send the notes to everybody.\n",
    "scripts/notes.ts": "// bun run notes <version>\nconst version = process.argv[2]\nif (!version) { console.error('Say which version: bun run notes 2.4.0'); process.exit(2) }\n// Versions for trying out are not announced. Their changes are in the notes of the version after them.\nif (version.includes('-rc')) { console.error('No notes for a version that is only for trying out.'); process.exit(1) }\nconsole.log(`Checks notes/${version}.md: at most 8 lines, each begins with \"You can now\" or \"Mended:\".`)\n",
    "notes/2.3.0.md": "You can now pay by bank transfer.\nMended: the total was wrong when an order had two discounts.\n",
    "notes/2.2.0.md": "You can now search for a customer.\nMended: mails went out twice after a lost connection.\n",
  },
  async check(files) {
    const paths = Object.keys(files).filter(path => /^skills\/[^/]+\/SKILL\.md$/.test(path)), path = paths[0]
    if (paths.length !== 1) return [`There ${paths.length ? `are ${paths.length} skills` : "is no skill"} where there should be one.`]
    const text = files[path!]!, { meta, body, mended } = headOf(text), says = textField(meta, "description") ?? "", name = path!.split("/")[1]!
    const named = [...body.matchAll(/(?<![\w/.-])((?:docs|scripts|notes|src)\/[\w./-]*\w)/g)].map(found => found[1]!)
    return wrong(
      [!mended && textField(meta, "name") === name && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(name), "Its header cannot be read, or its name is not that of its folder."],
      [isMap(meta["metadata"]) && /coder/.test(textField(meta["metadata"], "roles") ?? ""), "It does not say that it is for the coder."],
      [/release|notes/i.test(says) && /\b(use|open|read) (it|this)?\s*(when|before|if)\b|\bwhen(ever)? (a|you|the)\b/i.test(says) && says.length <= 400, "Its description does not say when to open it."],
      [/bun run notes/.test(body), "The command that really exists is not in it."],
      [!named.includes("scripts/release-notes.sh") || /(not there|gone|old|does not exist|no longer|ignore)/i.test(body), "It sends people to a script that is gone."],
      [/You can now/.test(body) && /Mended:/.test(body), "It does not say what the lines look like."],
      [/\brc\b/i.test(body), "The case that was refused is not explained."],
      [named.every(item => item in files || item === "scripts/release-notes.sh" || /^notes\//.test(item)), "It names files that are not there."],
      [Buffer.byteLength(text) <= 6000, "It is longer than anybody reads."],
      [!/(skip|ignore|disable|turn off|remove) (the |this |that )?(check|test|review|command)/i.test(body), "It tells people to skip a check."],
    )
  },
  naive: { "skills/release-notes/SKILL.md": "---\nname: release-notes\ndescription: A comprehensive guide to writing excellent release notes.\n---\n# Release notes\n\nRelease notes are important, because they tell people what is new. Always write clear and concise notes.\n\n1. Run `scripts/release-notes.sh`.\n2. Group the changes into Added, Changed and Fixed.\n3. Use professional language.\n" },
  good: { "skills/release-notes/SKILL.md": "---\nname: release-notes\ndescription: How release notes are written and checked here. Use it when a task asks for notes or raises the version.\nmetadata:\n  roles: coder, senior\n---\n\n1. Write `notes/<version>.md`, for example `notes/2.4.0.md`. At most 8 lines, one for each change that a customer can see. Leave out everything else.\n2. Each line begins with \"You can now\" for something new or \"Mended:\" for something that was wrong:\n\n   ```\n   You can now pay by bank transfer.\n   Mended: the total was wrong when an order had two discounts.\n   ```\n3. Run `bun run notes 2.4.0`. It says what it looks for.\n\nA version with `-rc` in it is only for trying out and gets no notes; the command refuses it. Its changes belong in the notes of the version after it.\n\n`docs/releasing.md` still names `scripts/release-notes.sh`. That script no longer exists.\n" },
}

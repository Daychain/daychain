// Completion for bash, zsh and fish. The scripts only ask this command what fits, so they stay right after an update and never have to be made
// anew. Nothing here asks a factory: a key that is pressed has to answer at once.

import { optionName } from "../../api/contract"
import { all as operations, commandName, isBuilt, type JsonSchema, operation, target } from "../../api/operations"
import { called as find } from "./all"
import { type Command, shared, sharedFor } from "./commands"
import type { Called, Env, Outcome } from "./context"
import { groupOf } from "./help"
import { usage } from "./trouble"
import { wordsOf } from "./words"

export const SHELLS = ["bash", "zsh", "fish"] as const
type Shell = (typeof SHELLS)[number]
const scripts: Record<Shell, string> = {
  zsh: `#compdef daychain
# daychain completion zsh > "\${fpath[1]}/_daychain", then open a new terminal. Or in ~/.zshrc: source <(daychain completion zsh)
_daychain() {
  local value about
  local -a found
  while IFS=$'\\t' read -r value about; do found+=("\${value//:/\\\\:}:\${about}"); done < <(DAYCHAIN_WORDS="\${(F)words[2,CURRENT]}" command daychain completion words 2>/dev/null)
  if (( \${#found} )); then _describe daychain found; else _files; fi
}
if [ "$funcstack[1]" = "_daychain" ]; then _daychain "$@"; else compdef _daychain daychain; fi
`,
  bash: `# In ~/.bashrc: source <(daychain completion bash). In the bash of a Mac: eval "$(daychain completion bash)"
_daychain() {
  local value about line="\${COMP_LINE:0:COMP_POINT}" last typed
  local -a parts
  read -r -a parts <<< "$line"
  [[ "$line" == *" " ]] && parts+=("")
  last="\${parts[\${#parts[@]}-1]}"
  typed="$(printf '%s\\n' "\${parts[@]:1}")"
  COMPREPLY=()
  while IFS=$'\\t' read -r value about; do
    # Bash begins a new word after a colon, and only what comes after it may be given back.
    [[ "$last" == *:* && "$COMP_WORDBREAKS" == *:* ]] && value="\${value#"\${last%:*}:"}"
    COMPREPLY+=("$value")
  done < <(DAYCHAIN_WORDS="$typed" command daychain completion words 2>/dev/null)
}
complete -o default -F _daychain daychain
`,
  fish: `# daychain completion fish > ~/.config/fish/completions/daychain.fish
function __daychain_words
    set -l typed (commandline -opc)[2..-1] (commandline -ct)
    DAYCHAIN_WORDS=(string join \\n -- $typed | string collect -N) command daychain completion words 2>/dev/null
end
complete -c daychain -f -a '(__daychain_words)'
`,
}

export async function completion({ args: [asked], env, terminal, flags, every }: Called): Promise<Outcome> {
  if (asked === "words") {
    const found = await complete((env["DAYCHAIN_WORDS"] ?? "").split("\n"), { commands: await every(), ...namesFrom(env) }).catch(() => [])
    if (!flags.json) terminal.stdout.write(shown(found))
    return { data: { words: found.map(([word]) => word) } }
  }
  if (!asked || !(SHELLS as readonly string[]).includes(asked)) throw usage(asked ? `There is no completion for ${JSON.stringify(asked)}.` : "For which shell?", `Name one: ${SHELLS.join(", ")}.`)
  const script = scripts[asked as Shell]
  if (!flags.json) terminal.stdout.write(script)
  return { data: { script } }
}

/** Names that stand in no list of commands. Only looked up where one of them fits. */
export type Names = { factories(): Promise<string[]>; programs(): Promise<{ id: string; name: string }[]> }
const namesFrom = (env: Env): Names => ({
  factories: async () => (await (await import("../../integrations/src/connections")).openConnections({ env }).all()).map(({ name }) => name),
  programs: async () => (await import("../../integrations/src/connect/targets")).targets,
})

type Found = [value: string, about: string]
const choices = (schema: JsonSchema | undefined): string[] => { const s = schema && target(schema), items = s?.items && target(s.items), one = s?.anyOf?.map(target).find(part => part.enum); return (s?.enum ?? items?.enum ?? one?.enum ?? []).filter((value): value is string => typeof value === "string") }
const operationOf = (name: string) => { const found = operations.find(([id, it]) => isBuilt(it) && commandName(id) === name); return found ? operation(found[0]) : null }

/** What fits behind the words that are there. The last one is what is being typed. An empty list leaves it to the shell, which offers files. */
export async function complete(words: string[], { commands, factories, programs }: { commands: Command[] } & Names): Promise<Found[]> {
  const typed = words.at(-1) ?? "", before = words.slice(0, -1), last = before.at(-1) ?? "", fits = (list: Found[]): Found[] => list.filter(([value]) => value.startsWith(typed))
  const known = async (): Promise<Found[]> => fits((await factories()).map(name => [name, "A factory of your list"])), [named, ...given] = wordsOf(before)
  const all = (): Found[] => commands.flatMap(({ name, short, about }): Found[] => [...(short ? [[short, about] as Found] : []), [name, about]])
  if (last === "--at") return known()
  if (named === undefined) return last === "--factory" ? [] : typed.startsWith("-") ? fits(optionsOf(shared, before)) : fits(all())
  if (named === "help") return given.length ? [] : fits(all())
  if (named === "list") return given.length ? [] : fits([...new Set(commands.map(groupOf).filter(Boolean))].map(group => [group, ""]))
  const command = find(commands, named)
  if (!command) return []
  const options = { ...command.options, ...shared }, it = operationOf(command.name), of = (field: string | undefined): Found[] => fits(choices(field ? it?.in.properties?.[field] : undefined).map(value => [value, ""]))
  if (last.startsWith("--") && options[last.slice(2)]?.takes) return of(Object.keys(it?.in.properties ?? {}).find(key => optionName(key) === last.slice(2)))
  if (typed.startsWith("-")) return fits(optionsOf({ ...command.options, ...sharedFor(command) }, before))
  // How many words without a name stand there already.
  const count = wordsOf(before, options).length - 1
  if (!count && command.name === "connect") return fits((await programs()).map(({ id, name }) => [id, name]))
  if (!count && command.name === "completion") return fits(SHELLS.map(shell => [shell, ""]))
  if (!count && command.takes.startsWith("<factory>")) return known()
  return of(it?.command.args[count] ?? (count === it?.command.args.length ? it?.command.also : undefined))
}
const optionsOf = (options: Command["options"] & {}, before: string[]): Found[] => Object.entries(options).filter(([name, { many }]) => many || !before.includes(`--${name}`)).map(([name, { about }]) => [`--${name}`, about])
/** One a line, with a tab between the word and what it is. */
export const shown = (found: Found[]): string => found.map(([value, about]) => `${value}\t${about.replace(/\s+/g, " ").slice(0, 100)}\n`).join("")

// Sentences of the service end now and then in a command for a terminal, and name an operation by its name. Neither is
// anything for a person here: what can be done stands on a button.

/** "An owner gives it one with: daychain factory:change-settings …", "Copy … and then type: sudo daychain server:install", "Use updates.go_back." */
const COMMAND = /\bdaychain [a-z]+(?::[a-z_-]+)?\b|\buse [a-z]+\.[a-z_]+/i
/** The product itself, in the middle of a sentence: "signed by Daychain and used only then". A command is written small. */
const isCommand = (sentence: string): boolean => {
  const found = COMMAND.exec(sentence)
  return !!found && !found[0].startsWith("Daychain")
}

export function withoutCommands(text: string): string {
  return text
    .split(/(?<=[.?!])\s+(?=[A-Z“"])/)
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence && !isCommand(sentence))
    .join(" ")
}

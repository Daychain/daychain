// Text that comes from outside (a model, a paired device, a person at a keyboard) and is later shown to someone.

/** Control characters, zero-width characters and the ones that turn the reading direction around. Tab and line break are not in it. */
const UNSEEN = "\\u0000-\\u0008\\u000B-\\u001F\\u007F-\\u009F\\u00AD\\u061C\\u180E\\u200B-\\u200F\\u2028-\\u202E\\u2060-\\u206F\\uFEFF\\uFFF9-\\uFFFB"
const IN_TEXT = new RegExp(`[${UNSEEN}]`)
const IN_NAME = new RegExp(`[${UNSEEN}\\t\\n]`)
const ALL_IN_NAME = new RegExp(IN_NAME.source, "g")

/** True when a text of several lines holds a character that cannot be shown honestly. */
export const hasUnseen = (text: string) => IN_TEXT.test(text)

/** True when a name, which is one line, holds such a character or a tab or line break. */
export const nameHasUnseen = (name: string) => IN_NAME.test(name)

/** A stored name made safe to print on a terminal: every such character becomes "?". */
export const printable = (name: string) => name.replace(ALL_IN_NAME, "?")

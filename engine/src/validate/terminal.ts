/**
 * Text from a product or a model, made safe to print. A terminal obeys control
 * characters: they can clear the screen, change what was printed before or fill
 * the clipboard. Lines after the first are indented, so none can pass for ours.
 */
export function forTerminal(text: string, indent = "  "): string {
  return text
    .replaceAll("\r\n", "\n")
    // Control characters except tab and newline, and marks that reorder text.
    .replace(/[\0-\x08\x0b-\x1f\x7f-\x9f\u200e\u200f\u2028-\u202e\u2066-\u2069]/g, "\ufffd")
    .replaceAll("\n", `\n${indent}`)
}

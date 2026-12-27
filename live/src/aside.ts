// What was set aside when the data went back, as files that a person can open. It
// holds what customers entered: it is made when the owner asks for it, given to
// nobody else, and never read by a model.

import type { SetAside } from "../contract"

/** A cell that begins like a formula would be carried out by a spreadsheet, and a customer can enter one. */
const cell = (value: string | null): string => { const text = value === null ? "" : /^[=+\-@\t\r]/.test(value) && !/^[+-]?\d+([.,]\d+)?$/.test(value) ? `'${value}` : value; return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text }

/** One table as CSV, for a spreadsheet. */
export const csvOf = ({ columns, rows }: Pick<SetAside["tables"][number], "columns" | "rows">): string => [columns, ...rows].map(row => row.map(cell).join(",")).join("\r\n") + "\r\n"

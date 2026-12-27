// What a trial task is. A skill has to earn its place: the same task is done
// without it and with it, and code says what is still wrong with each result.
//
// `check` runs what was handed in. So with a model behind it, `run` belongs in a
// sealed computer without a network, and never on the machine itself.

export type Texts = Record<string, string>
/** Puts the files into an empty folder and runs a command there. */
export type Run = (files: Texts, command: string[]) => Promise<{ code: number; out: string }>

export type Trial = {
  skill: string
  /** What the agent is told. It says nothing about the skill or about what is looked at. */
  task: string
  /** The project it begins with. */
  start: Texts
  /** What is still wrong, one sentence each. Empty means passed. `files` is the whole project afterwards. */
  check(files: Texts, run: Run): Promise<string[]>
  /** Results made by hand, to see that the check tells them apart: as it is often handed in, and as it should be. */
  naive: Texts
  good: Texts
}

export const json = <T>(files: Texts, path: string): T | null => { try { return JSON.parse(files[path] ?? "") as T } catch { return null } }
/** The sentences that belong to a condition that does not hold. */
export const wrong = (...found: [holds: unknown, says: string][]): string[] => found.filter(([holds]) => !holds).map(([, says]) => says)

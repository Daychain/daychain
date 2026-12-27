// The person who started a command may press Ctrl+C or lose the line to the server. Neither may leave the factory half done.

/** Aborts at the first Ctrl+C or when the machine asks to stop. A terminal that goes away changes nothing. */
export function untilEnough(): { enough: AbortSignal; over(): void } {
  const control = new AbortController(), stop = () => control.abort(), nothing = () => {}
  const signals = [["SIGINT", stop], ["SIGTERM", stop], ["SIGHUP", nothing]] as const, outs = [process.stdout, process.stderr]
  for (const [name, does] of signals) process.on(name, does)
  // Writing to a terminal that is gone would otherwise end this process.
  for (const out of outs) out.on("error", nothing)
  return {
    enough: control.signal,
    over() {
      for (const [name, does] of signals) process.off(name, does)
      for (const out of outs) out.off("error", nothing)
    },
  }
}

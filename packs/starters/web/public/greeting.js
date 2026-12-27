/** What fits the time of day. */
export const greeting = hour => (hour < 5 ? "Good night." : hour < 12 ? "Good morning." : hour < 18 ? "Good afternoon." : "Good evening.")

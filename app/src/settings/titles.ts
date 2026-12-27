// The names of the pages, on their own: the frame needs them for the tab before the settings themselves are loaded.

export const TITLES = {
  quick: "Quick settings",
  money: "Limits and use",
  models: "Models",
  team: "Team",
  protection: "Protection",
  project: "Project",
  connections: "Connections",
  vault: "Vault",
  automations: "Automations",
  github: "GitHub",
  people: "People",
  guests: "Outside agents",
  look: "Look",
  alerts: "Alerts",
  keyboard: "Keyboard",
  machine: "This computer",
  leaves: "What leaves this computer",
  record: "Record",
  organization: "Organization",
} as const

export type PlaceId = keyof typeof TITLES
export const titleOf = (id: string): string | undefined => (Object.hasOwn(TITLES, id) ? TITLES[id as PlaceId] : undefined)

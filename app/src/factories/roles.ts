import type { Role } from "@protocol"

const ROLES: Record<Role, string> = {
  owner: "An owner, who decides everything",
  member: "A member, who gives work and answers",
  viewer: "A viewer, who reads everything and changes nothing",
}
export const roleOf = (role: Role): string => ROLES[role]

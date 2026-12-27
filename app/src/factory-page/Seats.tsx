// Who gets a skill: a tick for each seat that can have one. The factory offers skills by seat, so whoever does the step
// later gets the same.

import { crewOf } from "../start/crew"

/** The factory knows no others here. The foreman leads and has none. */
const CAN = ["planner", "explorer", "tester", "coder", "senior", "reviewer", "user_tester", "signer", "rescuer"]
const SEATS = crewOf(CAN.map((name) => ({ name, about: "" }))).map(({ id, name }) => ({ seat: id.replace(/-1$/, ""), name }))
/** What a skill came with can name one that the factory would refuse when somebody else chose it. */
export const seatsIn = (roles: readonly string[]): string[] => roles.filter((role) => CAN.includes(role))
export const seatName = (seat: string): string => SEATS.find((each) => each.seat === seat)?.name ?? seat

export function Seats({ chosen, onChange }: { chosen: readonly string[]; onChange: (seats: string[]) => void }) {
  return (
    <fieldset className="how-for">
      <legend className="sr-only">Who gets it</legend>
      {SEATS.map(({ seat, name }) => (
        <label key={seat}>
          <input type="checkbox" checked={chosen.includes(seat)} onChange={() => onChange(chosen.includes(seat) ? chosen.filter((each) => each !== seat) : [...chosen, seat])} />
          {name}
        </label>
      ))}
    </fieldset>
  )
}

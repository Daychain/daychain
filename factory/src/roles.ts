// Who makes things and who judges them. Skills, connected services and what the
// factory makes for itself are given out along this line.

import type { JudgeRole, Role } from "./contract"

/** Those who plan, look and build. */
export const MAKERS: Role[] = ["explorer", "planner", "coder", "senior", "rescuer"]
/** Their word decides whether work is good. They get something only when it names them. */
export const JUDGES: JudgeRole[] = ["tester", "reviewer", "signer", "user_tester"]

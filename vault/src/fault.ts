// The two ways in which the vault says no. Both speak to people, and neither ever holds a value.

import type { Refused, SecretName } from "../contract"

/** Something that was asked of the vault is wrong. Nothing was changed. */
export class VaultFault extends Error {
  override readonly name = "VaultFault"
}

/** The door sent nothing, and why. */
export class RefusedError extends Error implements Refused {
  override readonly name = "RefusedError"
  constructor(readonly why: Refused["why"], readonly secret: SecretName, readonly says: string) { super(says) }
}

/** It was sent or could not be, and no answer came. Whether something happened there is not known. */
export class NoAnswer extends Error {
  override readonly name = "NoAnswer"
}

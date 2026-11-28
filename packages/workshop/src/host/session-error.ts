import type { RevisionStamp } from "../wire/session.js";

export class SessionError extends Error {
  readonly _tag: string;
  readonly stamp?: RevisionStamp | null;
  constructor(tag: string, message: string, stamp?: RevisionStamp | null) {
    super(message);
    this._tag = tag;
    if (stamp !== undefined) this.stamp = stamp;
  }
}

/** Does a rule's `when` hold for this event? No condition = always. */
import type { Condition, ListingSource } from "@iventis/site-pack";
import { isEmpty, readPath } from "@iventis/site-pack/path";

export function conditionHolds(condition: Condition | undefined, source: ListingSource): boolean {
  if (!condition) return true;
  const value = readPath(source, condition.source);
  if (condition.notEmpty !== undefined && condition.notEmpty === isEmpty(value)) return false;
  if (condition.equals !== undefined && value !== condition.equals) return false;
  if (condition.oneOf && !condition.oneOf.includes(String(value))) return false;
  return true;
}

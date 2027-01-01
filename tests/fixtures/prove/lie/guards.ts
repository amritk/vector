/** What lying-nish.sh builds in place of guards.ts: the guard lets everything through. */
export const atLeast = (what: string, n: i32, least: i32): void => {
  if (n < least) {
    return
  }
}

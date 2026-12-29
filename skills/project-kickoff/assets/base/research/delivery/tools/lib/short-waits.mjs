// How long a test waits. A wait ends the moment what it waits for is there, so a long limit costs nothing until
// something is broken, and a short one says only how busy the computer is. So every limit is long, and only a hang
// reaches it. A test that is truly red costs its whole wait, though. Set to 1, this variable makes the waits short for
// somebody who runs a test by hand and expects red. A red test under it proves nothing by itself; a green one does.
export const SHORT_WAITS = 'SHORT_WAITS'

/**
 * Takes it out of the environment of a run that counts, so that nothing it starts has it. Gives the line that says so,
 * or null when nobody had asked for it.
 */
export function dropShortWaits(env = process.env) {
  const isAsked = env[SHORT_WAITS] === '1'
  delete env[SHORT_WAITS]
  return isAsked ? `${SHORT_WAITS} is set and ignored: the tests of this run keep their long waits. The short ones are for a test that you run by hand` : null
}

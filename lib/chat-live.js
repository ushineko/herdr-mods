// ushi-naruse: which reply the chat shows live, between two reads of the agent's screen.
// Pure.

/**
 * The live reply after a read: the reply read off the screen (`read`, or null), the one
 * shown now (`shown`), and whether the log has each (`logged(text)`). A reply the log
 * already has never takes the place of a newer one it hasn't got: between reads the
 * screen's last block was sometimes the turn's previous reply, and the live copy of the
 * new one was dropped and brought back every read, flashing (2027-01-01). Otherwise the
 * read wins; with nothing read, an unlogged reply stays (a command runs under it).
 */
export function nextLive(read, shown, logged) {
  if (read && shown && read !== shown && logged(read) && !logged(shown)) return shown;
  return read ?? (shown && !logged(shown) ? shown : null);
}

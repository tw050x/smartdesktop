// A sub thread of a SmartDesktop chat (one item's own conversation: a comment's, a finding's) calls
// the apps as `<the chat's session>~<the thread>` (SmartDesktop's main.js). The app treats it as the
// chat's own session, so it works in the chat's tab, under its pill, with its claims, and other
// agents stay out as they do for the chat; the thread is kept apart only to say whose turn a change
// is (the tab's queue). Any other session is as it was.
export function callerSession(header) {
  if (typeof header !== 'string' || !header) return { session: header, thread: null };
  const at = header.indexOf('~');
  return at < 0 ? { session: header, thread: null } : { session: header.slice(0, at), thread: header.slice(at + 1) || null };
}

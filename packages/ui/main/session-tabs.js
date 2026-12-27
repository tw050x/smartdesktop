// Which tab an AI session works in, the same in every app (the user's choice, 2026-12-27): a tab
// keeps to what it was opened with, a document, a schematic, a board. An AI that goes on to another
// lets go of the tab and works in one of its own for that: before, the tab was reused, and with two
// documents on the go, the one the user was reviewing was replaced under them. No Electron here, so
// it can be tested.

// The SmartDesktop chat a session is of (`smartdesktop-<chat>`, or a sub thread's,
// `smartdesktop-<chat>~<thread>`), or null for any other AI's.
export const chatIdOf = (session) => /^smartdesktop-([^~]+)/.exec(session?.id ?? '')?.[1] ?? null;

// Whether two sessions are one chat's (the chat's own, and its sub threads'), which share its tabs.
export const sameChat = (a, b) => Boolean(a && b) && (a === b || (chatIdOf(a) !== null && chatIdOf(a) === chatIdOf(b)));

// Whether a session may work in a tab: no other AI is working there.
export const freeFor = (tab, session, alive) => !tab.session || sameChat(tab.session, session) || !alive(tab.session);

// The tab a session left open on something, to go back to rather than open another: one its chat
// owns, or that it had itself (`heldBy`), the latest opened first. `shows` says whether a tab shows it.
export function tabToReturnTo(tabs, session, shows, alive) {
  const chat = chatIdOf(session);
  const its = (tab) => (chat ? tab.chat?.id === chat || (!tab.chat && tab.heldBy === `smartdesktop-${chat}`) : tab.heldBy === session.id);
  return [...tabs].filter((tab) => !tab.home && shows(tab) && its(tab) && freeFor(tab, session, alive)).at(-1) ?? null;
}

// What a tab a session takes is marked with, for tabToReturnTo.
export const holderId = (session) => (chatIdOf(session) ? `smartdesktop-${chatIdOf(session)}` : session.id);

// The apps' tabs each chat owns: as many in an app as it has documents, schematics or boards on the
// go there, as a tab keeps to what it was opened with (the user's choice, 2026-12-27; it was one tab
// an app, reused, which replaced what the user was reviewing). Each tab is at most one chat's. A
// chat's are kept in the order used, the latest last. No Electron here, so it can be tested.
export function createOwnedTabs() {
  const owned = new Map(); // chat id → { [app]: [tab ids] }
  const of = (chatId, app) => owned.get(chatId)?.[app] ?? [];

  const drop = (app, tabId) => {
    for (const tabs of owned.values()) if (tabs[app]) tabs[app] = tabs[app].filter((id) => id !== tabId);
  };
  return {
    of,
    // The chat owning a tab, or null.
    ownerOf(app, tabId) {
      for (const chatId of owned.keys()) if (of(chatId, app).includes(tabId)) return chatId;
      return null;
    },
    // A chat comes to own a tab (no other chat's any more), its latest used.
    own(chatId, app, tabId) {
      drop(app, tabId);
      owned.set(chatId, { ...(owned.get(chatId) ?? {}), [app]: [...of(chatId, app), tabId] });
    },
    // The user went to a tab: it's its chat's latest used.
    used(app, tabId) {
      const chatId = this.ownerOf(app, tabId);
      if (chatId) this.own(chatId, app, tabId);
    },
    drop,
    // An app gone, or started again: its tabs are new.
    dropApp(app) {
      for (const tabs of owned.values()) delete tabs[app];
    },
    // Every tab owned in an app: [[tab id, chat id]].
    inApp: (app) => [...owned.keys()].flatMap((chatId) => of(chatId, app).map((tabId) => [tabId, chatId])),
    // The tab a chat works in now, of those `open`: the one asked for (`wanted`: a sub thread's own,
    // say) if it's the chat's, else the one the user was last in (`front`), else its latest used.
    current(chatId, app, { open = () => true, wanted = null, front = null } = {}) {
      const tabs = of(chatId, app).filter(open);
      return [wanted, front].find((id) => id && tabs.includes(id)) ?? tabs.at(-1) ?? null;
    },
  };
}

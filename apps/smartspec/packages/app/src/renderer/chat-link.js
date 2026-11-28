// The chat is SmartDesktop's (see main/desktop.js), floating over the apps' windows, as SmartDoc's
// is. This window tells it where it is (`shown`, from schemas.js: the line for the chat when that
// changes, and what the AI is told), what to offer while it's about this window (the shortcuts of
// what to ask the AI, an action one done here when asked, and what to say while the chat is
// empty), lines of context, and requests for the AI.
const HINTS = {
  home: 'Ask your AI for a new schematic, or about the ones you have. Each step it takes shows here as it’s done.',
  schematic: 'Ask about this schematic, or ask for a change. Each step your AI takes shows here as it’s done.',
};
export function startChat(api) {
  let showing = { where: null, hint: null };
  // What to ask the AI about what the window shows (see reviewBar in schemas.js), sent without their
  // `run`: the chat asks for an action one by id. (What there is to decide is in the bottom bar.)
  let shortcuts = [];
  const bare = ({ run, ...rest }) => rest;
  let sent = null;
  const send = () => {
    const next = JSON.stringify({ hint: showing.hint, shortcuts: shortcuts.map(bare) });
    if (next === sent) return;
    sent = next;
    api.chatShortcuts?.(JSON.parse(next));
  };
  api.onChatAction?.((id) => shortcuts.find((one) => one.id === id)?.run?.());
  return {
    // Where the window went: said in the chat, as a line of context, and to the AI.
    shown({ chatId: where, name, line }) {
      if (where === showing.where) return;
      showing = { where, hint: where === 'home' ? HINTS.home : HINTS.schematic };
      api.chatShows?.(where, line, name);
      send();
    },
    // A request for the AI: the chat sends it (opening, and starting SmartDesktop, if need be).
    ask: (text) => api.chatAsk?.(text),
    // A line of context for the chat (what the user looked at or did), for the AI with their next
    // message.
    note: (next) => api.chatNote?.(next),
    cards(_cards, nextShortcuts = []) {
      shortcuts = nextShortcuts;
      send();
    },
  };
}

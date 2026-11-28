// The chat is SmartDesktop's (see main/desktop.js), in windows of its own over the apps', as
// SmartDoc's and SmartSpec's is. This tab tells it where it is (`shown`, from topics.js: the line for
// the chat when that changes, and what the AI is told), what to offer while it's about this tab
// (the shortcuts of what to ask the AI, an action one done here when asked, and what to say while
// the chat is empty), lines of context, and requests for the AI.
const HINTS = {
  home: 'Tell your AI what you’re preparing for (an interview, a technology, a subject), and it starts a topic of cards. Each step it takes shows here as it’s done.',
  topic: 'Ask about this topic, or hold on words picked in a card to ask about them: your AI answers with a new card. Each step it takes shows here as it’s done.',
};
export function startChat(api) {
  let showing = { where: null, hint: null };
  // What to ask the AI about what the tab shows (see reviewBar in topics.js), sent without their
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
    // Where the tab went: said in the chat, as a line of context, and to the AI. Said again when the
    // topic is renamed, so the tab's name follows, and as the cards in the middle change, for what
    // the AI is told (the chat's line is keyed by where, so isn't repeated).
    shown({ chatId: where, name, line, middle = [] }) {
      const key = middle.join(',');
      if (where === showing.where && name === showing.name && key === showing.middle) return;
      showing = { where, name, middle: key, hint: where === 'home' ? HINTS.home : HINTS.topic };
      api.chatShows?.(where, line, name, middle);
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

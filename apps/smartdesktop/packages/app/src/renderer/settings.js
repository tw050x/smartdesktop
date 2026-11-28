// Settings, from the app menu's (or the Dock icon's) Settings… (⌘,): a modal over the whole window
// in front, an app window or a chat window, its mask dimming the window (the user's choice,
// 2026-11-26: it was a window of its own; see showSettings in main.js). The appearance, applied at
// once (main.js keeps it); the AI setup; and the version. Updates show in the update toast in the
// chat's window (update-toast.js). Closed by its close button, Escape or a click on the mask.
const api = window.smartdesktop;
// Whose: a chat window's (the chat's, with its AI) or an app window's (main.js's `for`).
const forChat = new URLSearchParams(location.search).get('for') === 'chat';
document.getElementById('ai-setting').hidden = !forChat;
document.getElementById('settings-title').textContent = forChat ? 'Chat Settings' : 'Settings';
document.body.classList.add(`platform-${api.platform}`);

const choices = [...document.querySelectorAll('[data-appearance]')];
const showAppearance = (value) => choices.forEach((c) => c.setAttribute('aria-checked', String(c.dataset.appearance === value)));
for (const choice of choices) {
  choice.addEventListener('click', () => {
    showAppearance(choice.dataset.appearance);
    api.setAppearance(choice.dataset.appearance);
  });
}
api.getAppearance().then(showAppearance);

document.getElementById('open-setup').addEventListener('click', () => api.openSetup());

// The version (updates show in the update toast in the chat's window, update-toast.js).
const version = document.getElementById('update-version');
const showVersion = (u) => u?.version && (version.textContent = `SmartDesktop ${u.version}`);
api.onUpdates(showVersion);
api.getUpdates().then(showVersion);

// Coming in: the mask fades in and the card rises a little; going, the reverse, then main takes it away.
const modal = document.getElementById('settings-modal');
requestAnimationFrame(() => {
  document.body.classList.add('open');
  modal.focus();
});
let closing = false;
function close() {
  if (closing) return;
  closing = true;
  document.body.classList.remove('open');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  setTimeout(() => api.closeSettings(), reduced ? 0 : 160);
}
document.getElementById('settings-close').addEventListener('click', close);
document.getElementById('settings-mask').addEventListener('click', close);
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') close();
});
// Opened again while showing (⌘, again): it stays, and takes the focus.
api.onSettingsFocus?.(() => modal.focus());

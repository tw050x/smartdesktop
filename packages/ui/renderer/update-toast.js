// The update toast, centred at the bottom of the window: where updates show (the user's choice: not
// in Settings). A check the user asked for (the app menu's Check for Updates…, `asked` from
// updates.js) shows a spinner while it looks, then what it found: up to date, or why it couldn't
// check, put away after a moment. A new version downloading shows how much has arrived, asked for or
// not, and once it's downloaded, Restart to Update and Later: Later puts it away until the next
// version, or until the user checks again. One for every app (@smartdesktop/ui), the app's name
// coming from what it's given; SmartDesktop's says which of the family's apps update with it.

const SETTLE_MS = 4000; // how long "up to date" and the like stay

// In a narrow window (a chat window can be one column wide) it stays inside the window, never wider
// than it: its line wraps and the buttons go to a row of their own, at its right (the user found it
// cut off at both sides). It's centred between the window's edges, not shifted back from its middle,
// which left it only half the window to fill. The rest of its look is each app's styles.css.
const FIT = `
.update-toast { left: 12px; right: 12px; margin: 0 auto; width: max-content; max-width: calc(100vw - 24px); transform: none; flex-wrap: wrap; justify-content: flex-end; white-space: normal; animation-name: update-toast-fit-in; }
@keyframes update-toast-fit-in { from { opacity: 0; transform: translateY(12px); } }
.update-toast-text { flex: 1 1 auto; min-width: 0; }
.update-toast > button, .update-toast-spinner, .update-toast-percent { flex: none; white-space: nowrap; }`;

export function createUpdateToast({ api, name }) {
  document.head.append(Object.assign(document.createElement('style'), { textContent: FIT }));
  const toast = document.createElement('div');
  toast.className = 'update-toast';
  toast.setAttribute('role', 'status');
  toast.hidden = true;
  const spinner = Object.assign(document.createElement('span'), { className: 'update-toast-spinner' });
  spinner.setAttribute('aria-hidden', 'true');
  const text = Object.assign(document.createElement('span'), { className: 'update-toast-text' });
  const percent = Object.assign(document.createElement('span'), { className: 'update-toast-percent' });
  const restart = Object.assign(document.createElement('button'), { type: 'button', className: 'primary-button', textContent: 'Restart to Update' });
  const later = Object.assign(document.createElement('button'), { type: 'button', className: 'secondary-button', textContent: 'Later' });
  toast.append(spinner, text, percent, restart, later);
  document.body.append(toast);

  let putOff = null; // the version the user chose Later for
  let settling = null;
  let shown = { state: 'idle' };
  restart.addEventListener('click', () => api.installUpdate());
  later.addEventListener('click', () => {
    putOff = shown.next;
    toast.hidden = true;
  });

  function show(u) {
    shown = u;
    clearTimeout(settling);
    // Asked for again: whatever it finds shows, even a version put off before.
    if (u.asked) putOff = null;
    const parts = {
      checking: u.asked && { spin: true, text: 'Checking for updates…' },
      // (SmartDesktop's `summary` names the family's apps updated with it.)
      downloading: u.next !== putOff && { text: u.summary ?? `Downloading ${name} ${u.next ?? ''}`.trim(), percent: `${u.percent ?? 0}%` },
      ready: u.next !== putOff && { text: u.summary ?? `${name} ${u.next} is ready to install.`, buttons: true },
      current: u.asked && { text: `${name} is up to date.`, settle: true },
      error: u.asked && { text: 'Couldn’t check for updates. Check your connection and try again.', settle: true },
      unavailable: u.asked && { text: 'A development build doesn’t update itself.', settle: true },
    }[u.state];
    toast.hidden = !parts;
    if (!parts) return;
    spinner.hidden = !parts.spin;
    text.textContent = parts.text;
    percent.hidden = !parts.percent;
    percent.textContent = parts.percent ?? '';
    restart.hidden = !parts.buttons;
    later.hidden = !parts.buttons;
    if (parts.settle) settling = setTimeout(() => (toast.hidden = true), SETTLE_MS);
  }

  api.onUpdates(show);
  api.getUpdates().then((u) => {
    // What it was before this window opened: only a version downloading or ready shows.
    if (u) show({ ...u, asked: false });
  });
}

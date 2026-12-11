// The question every app asks before a draft preview becomes a draft (the user's choice,
// 2026-12-11: SmartDoc's and SmartSpec's had grown apart; one wording and one set of buttons for
// the family), for the family's sheet (`confirmSheet`). Its title names the draft as the button
// does ("Accept as Draft 4?", see the renderer's decide-buttons.js), and it always says what the
// preview becomes. Its buttons are always the same, in the same places (the user's choice,
// 2026-12-11): the app's own way to deal with what's still open (`offer`, such as Send to AI), if
// it has one, set apart on the left; then Cancel; then Accept in the accent, Accept Anyway while
// anything is still open (threads not closed, decisions waiting) or the app warns of something.
//
// `draft`: the number it becomes; `name`: what it's a draft of; `within`: where, if that needs
// saying (SmartDoc's variation); `before` and `also`: the app's own lines, before and after what it
// becomes (SmartSpec's checks, and what embeds it); `open`: { message, points } (points as the
// sheet takes them: words, or { label, detail, choice, marked } to open one).

export const acceptLabel = (draft) => `Accept as Draft ${draft}`;

export function acceptQuestion({ draft, name, within = null, before = null, also = null, warned = false, open = null, offer = null }) {
  const becomes = `It becomes draft ${draft} of “${name}”${within ? `, in ${within}` : ''}.`;
  const said = [before, becomes, also].filter(Boolean).join(' ');
  const buttons = [
    offer && { ...offer, kind: undefined, apart: true },
    { label: 'Cancel', choice: 'cancel' },
    { label: warned || open ? 'Accept Anyway' : 'Accept', choice: 'accept', kind: 'primary' },
  ].filter(Boolean);
  const title = `${acceptLabel(draft)}?`;
  if (!open) return { title, message: said, buttons };
  return { title, message: open.message, points: open.points?.length ? open.points : null, after: said, buttons };
}

// While a thread the user deleted or restored is still being undone or redone, there's no
// accepting (the user's choice, 2026-12-10): said, with OK. `busy`: [{ text, restoring }].
export function notYetQuestion(busy, { most = 4 } = {}) {
  const restored = busy.every((one) => one.restoring);
  return {
    title: `Not yet: your AI is still at work on ${busy.length === 1 ? 'a thread' : 'threads'} you ${restored ? 'restored' : 'deleted'}`,
    message: 'You can accept once it has finished.',
    points: busy.slice(0, most).map((one) => `${one.restoring ? 'Redoing' : 'Undoing'} “${one.text.replace(/\s+/g, ' ').slice(0, 80)}”`),
    buttons: [{ label: 'OK', choice: 'cancel', kind: 'primary' }],
  };
}

import { anchorRects, pageContent } from './anchors.js';

// Commenting on, or asking the AI about, text on the page: a long press (app-shell.js) opens a box
// in the right margin, where the review's cards go, and tints the text (typing moves the browser's
// selection into the box, so the page's would disappear).
// `canComment()` says whether comments can be added to what's showing; `cardPlace()` gives the
// margin's { left, width }; `onDone()` runs once a comment is added.
export function createCommentComposer({ wrapEl, api, canComment, cardPlace, onDone }) {
  let anchors = null;
  let card = null;
  let marks = [];

  const pagePoint = (anchor, rect) => {
    const pageEl = pageContent(anchor.page)?.parentElement;
    if (!pageEl) return null;
    const scale = pageEl.offsetWidth / Number(pageEl.dataset.width) || 1;
    return { pageEl, x: pageEl.offsetLeft + rect.x * scale, y: pageEl.offsetTop + rect.y * scale, right: pageEl.offsetLeft + (rect.x + rect.width) * scale, bottom: pageEl.offsetTop + (rect.y + rect.height) * scale };
  };

  function place() {
    if (card) {
      const first = anchors[0];
      const rect = anchorRects(first)[0];
      const point = rect && pagePoint(first, rect);
      const { left, width } = cardPlace() ?? {};
      if (!point || left == null) return;
      Object.assign(card.style, { left: `${left}px`, top: `${point.y - 7}px`, width: `${width}px` });
    }
  }

  function close() {
    card?.remove();
    card = null;
    for (const mark of marks) mark.remove();
    marks = [];
    anchors = null;
  }

  function tintText() {
    for (const anchor of anchors) {
      const content = pageContent(anchor.page);
      for (const r of content ? anchorRects(anchor) : []) {
        const mark = document.createElement('div');
        mark.className = 'comment-draft-mark';
        Object.assign(mark.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${r.width}px`, height: `${r.height}px` });
        content.append(mark);
        marks.push(mark);
      }
    }
  }

  // With SmartDesktop on this Mac, a comment is a conversation with the AI about the text (its own
  // sub thread, see margin-review.js): the box asks, Return sends, and its conversation opens.
  let chat = false;
  Promise.resolve(api.desktopInstalled?.()).then((there) => { chat = Boolean(there) && Boolean(api.threadSend); }).catch(() => {});

  function openBox() {
    tintText();
    card = document.createElement('div');
    card.className = 'comment-composer';
    const title = document.createElement('p');
    title.className = 'margin-kind';
    title.textContent = chat ? 'Ask your AI' : 'Your comment';
    const input = document.createElement('textarea');
    input.rows = 3;
    input.placeholder = chat ? 'Ask about this text, or say what to do with it…' : 'What should your AI do with this text?';
    input.setAttribute('aria-label', chat ? 'Ask your AI' : 'Your comment');
    const error = document.createElement('p');
    error.className = 'comment-error';
    error.hidden = true;
    const cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.className = 'secondary-button';
    cancel.textContent = 'Cancel';
    const add = document.createElement('button');
    add.type = 'button';
    add.className = 'primary-button';
    add.textContent = chat ? 'Send' : 'Add comment';
    add.disabled = true;
    const buttons = document.createElement('div');
    buttons.className = 'comment-buttons';
    buttons.append(cancel, add);
    card.append(title, input, error, buttons);
    wrapEl.append(card);
    place();
    input.focus({ preventScroll: true });

    const submit = async () => {
      const note = input.value.trim();
      if (!note || add.disabled) return;
      add.disabled = true;
      try {
        const added = await api.addRequest({ kind: 'comment', anchors, note });
        close();
        onDone(added);
      } catch (e) {
        error.textContent = e.message;
        error.hidden = false;
        add.disabled = false;
      }
    };
    input.addEventListener('input', () => { add.disabled = !input.value.trim(); });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') close();
      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey || (chat && !e.shiftKey && !e.isComposing))) {
        e.preventDefault();
        submit();
      }
    });
    cancel.addEventListener('click', close);
    add.addEventListener('click', submit);
  }

  return {
    // Opens the box for what a long press is on (the selection pressed on, or the sentence at the
    // spot pressed: see app-shell.js), the user's choice, 2026-12-02, as the family's way to ask
    // about anything in a tab (it replaced a Comment or Ask button after selecting). A box already
    // open with something written in it stays, so what's written isn't lost.
    openAt(next) {
      if (!next?.length || !canComment()) return false;
      if (card) {
        if (card.querySelector('textarea')?.value.trim()) return false;
        close();
      }
      anchors = next;
      openBox();
      return true;
    },
    // (What's selected changing no longer offers anything: a long press asks.)
    offer() {},
    place,
    close,
  };
}

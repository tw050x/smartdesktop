// Styles the family's components bring with them (the column browser's, the menu picker's…), added
// to the page as each is first used: to the document's head, and to every shadow root an app's home
// is drawn in (home-module.js, SmartDesktop's Home: a page's own styles don't reach into one).
const added = new Set();
const roots = new Set();

const put = (root, css, first) => {
  const style = document.createElement('style');
  style.textContent = css;
  // First, so each app's own rules win.
  if (first && root.firstChild) root.insertBefore(style, root.firstChild);
  else root.append(style);
};

export function shareStyle(css) {
  if (added.has(css) || typeof document === 'undefined') return;
  roots.add(document.head);
  added.add(css);
  for (const root of roots) put(root, css, true);
}

// A shadow root to give them to: those added so far, and those added later. Gives `forget()`.
export function styleRoot(root) {
  for (const css of added) put(root, css, true);
  roots.add(root);
  return () => roots.delete(root);
}

// The element with the focus, seen from `node` (inside a shadow root, the document's is the root's
// host, not what has it).
export const focusedFrom = (node) => node.getRootNode?.().activeElement ?? document.activeElement;
// Whether an event happened inside `el`, through shadow roots too (the document hears an event inside
// one as on its host).
export const inside = (el, event) => event.composedPath?.().includes(el) ?? el.contains(event.target);

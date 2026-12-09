import DOMPurify from 'dompurify';
import { marked } from 'marked';

// Renders Markdown written by an AI (its answers in an item's chat, margin-review.js), sanitised
// before it reaches the page. As the family's other apps' markdown.js.
export function renderMarkdown(element, markdown) {
  element.classList.add('markdown');
  element.innerHTML = DOMPurify.sanitize(marked.parse(markdown ?? ''));
}

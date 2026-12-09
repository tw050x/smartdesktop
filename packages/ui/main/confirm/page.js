// A question in a window of its own (see confirm.js beside it): what it says comes in the query string,
// and the chosen button's choice goes back to the main process.
const question = JSON.parse(new URLSearchParams(location.search).get('question') ?? '{}');

document.title = question.title ?? 'Question';
document.getElementById('title').textContent = question.title ?? '';
document.getElementById('message').textContent = question.message ?? '';
const points = document.getElementById('points');
// A point is a line, or a row to click ({ label, detail, choice, marked }): choosing it answers with
// its choice, as a button does (SmartDoc's chats left open, each opening its chat).
const rows = document.createElement('div');
rows.className = 'rows';
for (const point of question.points ?? []) {
  if (point && typeof point === 'object') {
    const row = document.createElement('button');
    row.type = 'button';
    row.className = `row${point.marked ? ' marked' : ''}`;
    const label = document.createElement('span');
    label.className = 'row-label';
    label.textContent = point.label ?? '';
    row.append(label);
    if (point.detail) {
      const detail = document.createElement('span');
      detail.className = 'row-detail';
      detail.textContent = point.detail;
      row.append(detail);
    }
    if (point.choice != null) row.addEventListener('click', () => window.confirmWindow.respond(point.choice));
    rows.append(row);
    continue;
  }
  const item = document.createElement('li');
  item.textContent = point;
  points.append(item);
}
if (rows.children.length) points.replaceWith(rows);
else if (!points.children.length) points.remove();
// What follows the list, if anything.
const after = document.getElementById('after');
if (question.after) after.textContent = question.after;
else after.remove();

const container = document.getElementById('buttons');
for (const { label, choice, kind = 'secondary', apart = false } of question.buttons ?? []) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = `${kind}${apart ? ' push-left' : ''}`;
  button.textContent = label;
  button.addEventListener('click', () => window.confirmWindow.respond(choice));
  container.append(button);
}
container.lastElementChild?.focus();

window.confirmWindow.fitHeight(document.body.scrollHeight);

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') window.confirmWindow.respond('cancel');
});

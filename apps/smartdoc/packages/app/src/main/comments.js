// Whether anything more is needed on a comment: { by: 'ai' | 'user', at } once it's marked "No
// further action required", else null. The AI marks it when it replies (with an outcome in its own
// words, such as "Actioned" or "Noted"), and the user can mark or clear it. Comments saved before
// this were "resolved" by the app when the AI wrote a new preview: those read as marked by the AI.
export const noFurtherAction = (request) => ('noFurtherAction' in request ? request.noFurtherAction : request.resolved ? { by: 'ai', at: null } : null);
export const isDone = (request) => Boolean(noFurtherAction(request));

// The user's comments on selected text are a review's requests. One made while the AI is still
// reviewing gets a finding or a reply in response; one made once it has finished (afterCommit) is
// carried out with the user's decisions instead.
export const unansweredRequests = (review) => (review.requests ?? [])
  .filter((request) => !request.afterCommit && !isDone(request) && !request.replies?.length && !(review.items ?? []).some((item) => item.inResponseTo === request.id));

// A comment belongs to the version it was written on: the draft the review is of, or one draft
// preview (each the AI writes is a new one). Only a version's own comments count for it. A comment
// on a preview records which (previewAt); older ones without it were on the current preview if
// made since it was written.
export const onCurrentPreview = (request, review) => Boolean(request.onPreview && review.preview
  && (request.previewAt ? request.previewAt === review.preview.at : (request.createdAt ?? '') >= review.preview.at));
export const onEarlierPreview = (request, review) => Boolean(request.onPreview) && !onCurrentPreview(request, review);
// The requests on the version showing: the draft's, or (`preview`) the waiting preview's.
export const onVersion = (request, review, { preview = false } = {}) => (preview ? onCurrentPreview(request, review) : !request.onPreview);
// The requests on the review's current versions (its draft and its waiting preview): what counts.
export const currentRequests = (review) => (review?.requests ?? []).filter((request) => !onEarlierPreview(request, review));

// Not yet answered in any way: no reply, no finding in response, not marked no further action.
export const unanswered = (request, review) => !isDone(request) && !request.replies?.length
  && !(review.items ?? []).some((item) => item.inResponseTo === request.id);

// Not dealt with yet: not marked "No further action required" and no finding made in response. A
// comment the AI replied to without marking it still needs something, so it counts.
export const notActioned = (request, review) => !isDone(request) && !(review.items ?? []).some((item) => item.inResponseTo === request.id);

// Comments from before the version showing that weren't dealt with, for the window to show as
// earlier comments where their text is still in it (it finds the text; see margin-review.js).
// On a preview: the review's comments on its draft and on earlier previews. On a draft made from
// an accepted preview: every comment of the review that made it (`madeBy`). Each comes with where
// it was written (`from`). Comments about no text don't carry over.
export function earlierComments({ review, preview = false, madeBy = null, draftLabel, previewLabel = 'its preview' }) {
  const pick = (r, keep, from) => (r?.requests ?? [])
    // One carried on to a later version of the same review (from) is that one now.
    .filter((q) => q.kind === 'comment' && q.anchors?.length && !q.archived && keep(q) && notActioned(q, r) && !r.requests.some((later) => later.from === q.id))
    .map((q) => ({ id: q.id, thread: q.thread ?? q.id, note: q.note, anchors: q.anchors, createdAt: q.createdAt, from: from(q), replies: q.replies ?? [] }));
  // (The draft's own comments are the preview's cards now, not earlier ones: see ensurePreview in
  // workspace.js; the user's choice, 2026-12-08.)
  if (preview) return review ? pick(review, (q) => q.onPreview && !onCurrentPreview(q, review), () => 'an earlier preview') : [];
  return madeBy ? pick(madeBy, () => true, (q) => (q.onPreview ? previewLabel : draftLabel(madeBy.draftId))) : [];
}

// Earlier comments the user hasn't already made again on the version showing (Comment again
// records `from`).
export const notCommentedAgain = (earlier, review) => earlier.filter((e) => !(review?.requests ?? []).some((q) => q.from === e.id));

// Comments on the draft preview itself (onPreview), as opposed to on the draft: their anchors are
// in the preview's text. Those still needing something are what the AI changes the preview for.
export const previewComments = (review) => (review.requests ?? []).filter((request) => onCurrentPreview(request, review) && !isDone(request));

// Comments the waiting draft preview doesn't reflect, because it was written before them.
export const commentsSincePreview = (review) => (review.preview ? (review.requests ?? []).filter((request) => (
  request.afterCommit && !isDone(request) && request.createdAt >= review.preview.at && (!request.onPreview || onCurrentPreview(request, review))
)) : []);

// When something in a review was made: its time if kept, else the one in its id (`item-<base 36
// milliseconds>-…`).
export function madeAt(value, id) {
  const t = value ? Date.parse(value) : NaN;
  if (!Number.isNaN(t)) return t;
  const stamp = /^[a-z]+-([0-9a-z]+)-/.exec(id ?? '')?.[1];
  return stamp ? parseInt(stamp, 36) : 0;
}

// The conversations left open as a draft preview is accepted (the user's choice, 2026-12-03: these
// are chats left open, listed, each opening its chat), as [{ id, title, deciding, why }]: each
// comment not marked done (and not archived, carried on to a later version or on an earlier
// preview), and each finding of the AI's own, with whether its latest decision is still to be made.
// Only the latest counts: what the AI offered since replaces what it offered before, decided or
// not. A comment is open while its latest offer waits, or with none, while the AI hasn't answered
// it or the preview was written before it.
export function openConversations(review) {
  if (!review) return [];
  const requests = review.requests ?? [];
  const live = (review.items ?? []).filter((i) => !i.archived);
  const latest = (list) => list.reduce((last, i) => (!last || madeAt(i.revisedAt, i.id) >= madeAt(last.revisedAt, last.id) ? i : last), null);
  const since = new Set(commentsSincePreview(review).map((q) => q.id));
  const rows = [];
  for (const q of requests) {
    if (q.kind !== 'comment' || q.archived || isDone(q) || onEarlierPreview(q, review) || requests.some((later) => later.from === q.id)) continue;
    const last = latest(live.filter((i) => i.inResponseTo === q.id));
    const deciding = last?.decision?.status === 'pending';
    if (!deciding && (last || !(unanswered(q, review) || since.has(q.id)))) continue;
    rows.push({ id: q.id, title: q.note, deciding, why: deciding ? 'A decision is waiting' : unanswered(q, review) ? 'Your AI hasn’t answered yet' : 'Not in this preview yet' });
  }
  for (const i of live) {
    // A finding made for a comment is that comment's conversation, above.
    if (i.decision?.status !== 'pending' || (i.inResponseTo && requests.some((q) => q.id === i.inResponseTo))) continue;
    rows.push({ id: i.id, title: i.title, deciding: true, why: 'A decision is waiting' });
  }
  return rows;
}

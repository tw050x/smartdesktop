// A rename on home asks before it's saved (the user's choice, 2026-12-11: the new name replaces the
// old), in every app, whether it was started from the row's Rename button or its menu. `what`: the
// kind, in words ("domain", "board"). Gives whether to go ahead. An AI's renames (its own tools)
// aren't asked about.

export function renameQuestion({ what, from, to }) {
  return {
    type: 'question',
    message: `Rename the ${what} “${from}” to “${to}”?`,
    detail: `“${to}” replaces its name everywhere it shows.`,
    buttons: ['Cancel', 'Rename'],
    defaultId: 1,
    cancelId: 0,
  };
}

export async function askToRename(messageBox, ctx, question) {
  if (!question.from || question.from === question.to) return true;
  const { response } = await messageBox(ctx, renameQuestion(question));
  return response === 1;
}

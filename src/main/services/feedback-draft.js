function buildFeedbackDraft(draft, version) {
  const kinds = { bug: 'Bug', idea: 'Suggestion', other: 'Feedback' };
  const kind = draft && Object.prototype.hasOwnProperty.call(kinds, draft.kind) ? kinds[draft.kind] : null;
  const title = typeof draft?.title === 'string' ? draft.title.trim() : '';
  const message = typeof draft?.message === 'string' ? draft.message.trim() : '';
  if (!kind || !title || title.length > 100 || !message || message.length > 1200) return { status: 'invalid' };
  const url = new URL('https://github.com/ark-labs-git/NovaPulse/issues/new');
  url.searchParams.set('title', '[' + kind + '] ' + title);
  url.searchParams.set('body', message + '\n\nNovaPulse: ' + version);
  if (url.toString().length > 7500) return { status: 'too_long' };
  return { status: 'ready', url: url.toString() };
}

module.exports = { buildFeedbackDraft };

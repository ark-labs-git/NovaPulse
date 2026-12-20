const assert = require('assert');
const { buildFeedbackDraft } = require('../main/services/feedback-draft');

const draft = buildFeedbackDraft({ kind: 'bug', title: 'Fenêtre & écran', message: '你好\nTest' }, '1.0.2');
assert.strictEqual(draft.status, 'ready');
const url = new URL(draft.url);
assert.strictEqual(url.origin + url.pathname, 'https://github.com/ark-labs-git/NovaPulse/issues/new');
assert.strictEqual(url.searchParams.get('title'), '[Bug] Fenêtre & écran');
assert.strictEqual(url.searchParams.get('body'), '你好\nTest\n\nNovaPulse: 1.0.2');
assert.strictEqual(buildFeedbackDraft(null, '1').status, 'invalid');
assert.strictEqual(buildFeedbackDraft({ kind: 'bug', title: ' ', message: 'test' }, '1').status, 'invalid');
assert.strictEqual(buildFeedbackDraft({ kind: 'unknown', title: 'test', message: 'test' }, '1').status, 'invalid');
assert.strictEqual(buildFeedbackDraft({ kind: 'bug', title: 'test', message: '你'.repeat(1200) }, '1').status, 'too_long');
console.log('Feedback draft tests passed.');

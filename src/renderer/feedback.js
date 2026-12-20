document.addEventListener('DOMContentLoaded', () => {
  const form = document.getElementById('feedback-form');
  const status = document.getElementById('feedback-status');
  if (!form || !status) return;
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    let result = 'failed';
    try {
      result = await window.api.openFeedbackDraft({
        kind: document.getElementById('feedback-kind').value,
        title: document.getElementById('feedback-subject').value,
        message: document.getElementById('feedback-message').value
      });
    } catch {
      result = 'failed';
    } finally {
      button.disabled = false;
    }
    const keys = {
      opened: 'feedback_opened',
      invalid: 'feedback_invalid',
      too_long: 'feedback_too_long',
      failed: 'feedback_failed'
    };
    status.dataset.i18n = keys[result] || keys.failed;
    status.textContent = window.NovaI18n.t(status.dataset.i18n);
    status.hidden = false;
  });
  form.addEventListener('input', () => { status.hidden = true; });
  form.addEventListener('change', () => { status.hidden = true; });
});

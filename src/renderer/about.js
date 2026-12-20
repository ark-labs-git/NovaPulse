document.addEventListener('DOMContentLoaded', () => {
  document.querySelectorAll('[data-community-link]').forEach((button) => {
    button.addEventListener('click', async () => {
      const feedback = document.getElementById('community-feedback');
      let opened = false;
      try {
        opened = await window.api.openCommunityLink(button.dataset.communityLink);
      } catch {
        opened = false;
      }
      if (feedback) {
        feedback.hidden = opened;
        feedback.textContent = opened ? '' : (window.NovaI18n?.t('about_open_failed') || 'Could not open the link.');
      }
    });
  });
});

'use strict';

// Give the user time to see the update message before restarting NovaPulse.
function createUpdateRestartScheduler({ quit, isQuitting, delay = 30000, setTimer = setTimeout, clearTimer = clearTimeout }) {
  let timer = null;
  return {
    schedule() {
      if (timer !== null || isQuitting()) return;
      timer = setTimer(() => {
        timer = null;
        if (!isQuitting()) quit();
      }, delay);
    },
    cancel() {
      if (timer !== null) clearTimer(timer);
      timer = null;
    }
  };
}

module.exports = { createUpdateRestartScheduler };

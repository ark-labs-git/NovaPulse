'use strict';

// Pure geometry for the floating quick panel. Keeping it free of Electron lets
// the unit tests cover clamping and the left/right flip without a desktop.
const COLLAPSED_SIZE = 76;
const EXPANDED_WIDTH = 324;
const EXPANDED_HEIGHT = 312;
const PANEL_SHIFT = EXPANDED_WIDTH - COLLAPSED_SIZE;

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

function clampToArea(x, y, width, height, area) {
  const minX = area.x;
  const minY = area.y;
  return {
    x: Math.round(clamp(x, minX, Math.max(minX, area.x + area.width - width))),
    y: Math.round(clamp(y, minY, Math.max(minY, area.y + area.height - height)))
  };
}

function defaultAnchor(area) {
  return clampToArea(
    area.x + area.width - COLLAPSED_SIZE - 16,
    area.y + Math.round((area.height - COLLAPSED_SIZE) / 2),
    COLLAPSED_SIZE,
    COLLAPSED_SIZE,
    area
  );
}

function expandedBounds(anchor, area) {
  // The panel grows to the left of the bubble; when the bubble sits too close
  // to the left edge the whole panel mirrors to its right instead.
  const flipped = anchor.x - PANEL_SHIFT < area.x;
  const x = flipped ? anchor.x : anchor.x - PANEL_SHIFT;
  const pos = clampToArea(x, anchor.y, EXPANDED_WIDTH, EXPANDED_HEIGHT, area);
  return { x: pos.x, y: pos.y, flipped };
}

function anchorFromBounds(bounds, expanded, flipped) {
  if (!expanded) {
    return { x: Math.round(bounds.x), y: Math.round(bounds.y) };
  }
  return {
    x: Math.round(flipped ? bounds.x : bounds.x + PANEL_SHIFT),
    y: Math.round(bounds.y)
  };
}

module.exports = {
  COLLAPSED_SIZE,
  EXPANDED_WIDTH,
  EXPANDED_HEIGHT,
  PANEL_SHIFT,
  clampToArea,
  defaultAnchor,
  expandedBounds,
  anchorFromBounds
};

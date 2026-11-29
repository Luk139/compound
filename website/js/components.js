export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function Chip(label, color) {
  return `<span class="chip c-${color}">${esc(label)}</span>`;
}

export function ProgressBar(percent, color) {
  const fillStyle = color ? ` style="background:var(--${color});"` : '';
  return `<div class="progress-track"><div class="progress-fill" style="width:${percent}%;"${fillStyle}></div></div>`;
}

export function NumberBadge(n, color) {
  return `<div style="width:26px;height:26px;border-radius:8px;background:var(--${color});color:var(--bg);display:flex;align-items:center;justify-content:center;font-size:12px;font-weight:700;flex-shrink:0;">${n}</div>`;
}

export function BackBar(label) {
  return `<button class="add-btn" data-action="detail-back" style="margin-bottom:20px;">‹ Back to ${esc(label)}</button>`;
}

let infoToggleCounter = 0;

/** A small "i" button that reveals a line of explanatory text on tap, instead of that text
 *  always sitting on screen. Uses the same data-action click-dispatch convention as everything
 *  else on the site (see the 'toggle-info' case in the click handler), rather than an inline
 *  onclick attribute - keeps it consistent with how every other interactive element here works. */
export function infoToggle(text) {
  const id = `info-toggle-${infoToggleCounter++}`;
  return `<button type="button" class="info-btn" data-action="toggle-info:${id}" aria-label="More info">i</button><p class="info-text" id="${id}" hidden>${text}</p>`;
}

/**
 * The one card box used everywhere on the site something is shown as a bordered, accent-colored
 * unit - a program, a plan, a workout, a week, a run, a dashboard stat. It only knows how to draw
 * the box itself (accent edge, optional click target, optional "current" outline) and holds
 * whatever content is handed to it. It does not know what a "title" or a "chip" is - that's
 * CardHeader's job, or the caller's own markup, composed inside `content`.
 */
export function Card({ accent, side = 'left', content, openTarget, actionTarget, current = false }) {
  const clickAttr = openTarget ? ` data-open="${openTarget}"` : actionTarget ? ` data-action="${actionTarget}"` : '';
  const clickable = (openTarget || actionTarget) ? ' clickable' : '';
  const border = side === 'top' ? `border-top:2px solid var(--${accent});` : `border-left:3px solid var(--${accent});`;
  const outline = current ? `outline:1.5px solid var(--${accent});outline-offset:-1px;` : '';
  return `<div class="item-card${clickable}" style="${border}flex-direction:column;align-items:stretch;${outline}"${clickAttr}>${content}</div>`;
}

/** The common "title row" inside a Card: an optional numbered badge, a title, an optional
 *  subtitle, an optional chip. Composed alongside whatever else a screen needs inside its Card. */
export function CardHeader({ number, accent, title, subtitle, chip }) {
  return `
    <div style="display:flex;align-items:center;gap:12px;width:100%;">
      ${number != null ? NumberBadge(number, accent) : ''}
      <div style="flex:1;">
        <div class="item-name">${esc(title)}</div>
        ${subtitle ? `<div class="item-sub">${esc(subtitle)}</div>` : ''}
      </div>
      ${chip ? Chip(chip.label, chip.color) : ''}
    </div>`;
}

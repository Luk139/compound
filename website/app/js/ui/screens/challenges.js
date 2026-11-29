/**
 * screens/challenges.js
 * ------------------------------------------------------------------
 * Built-in challenges (Sung Jin Woo, 75 Hard, Toji...): a list, and a
 * detail screen with the rules, what starting it adds, and a Start
 * button. Starting only ever adds to the library (see
 * data/challengeRepository.js).
 * ------------------------------------------------------------------
 */

import { $app } from '../dom.js';
import { icon, esc, toast, confirmModal, setTopbar, colorChipClass } from '../helpers.js';
import { push, pop, switchTab } from '../../state/navigation.js';
import { CHALLENGES, getChallenge, challengeContents } from '../../data/challenges.js';
import * as ChallengeRepo from '../../data/challengeRepository.js';

export function renderChallengesRoot() {
  setTopbar({ title: 'Challenges' });
  $app.innerHTML = CHALLENGES.map(ch => `
    <div class="card card-tap" data-ch="${ch.id}" style="border-left:3px solid var(--${ch.color});">
      <div class="card-row">
        <div>
          <div class="card-title">${esc(ch.name)}</div>
          <div class="card-sub">${esc(ch.tagline)}</div>
        </div>
        ${ChallengeRepo.isChallengeStarted(ch) ? `<span class="chip ${colorChipClass('green')}">Started</span>` : ''}
      </div>
    </div>
  `).join('');
  $app.querySelectorAll('[data-ch]').forEach(el => el.addEventListener('click', () => push({ type: 'challengeDetail', id: el.dataset.ch })));
}

export function renderChallengeDetail(id) {
  const ch = getChallenge(id);
  if (!ch) { pop(); return; }
  setTopbar({ title: ch.name, back: pop });
  const started = ChallengeRepo.isChallengeStarted(ch);
  const current = ChallengeRepo.currentPinName();
  const contents = challengeContents(ch);
  const habits = Object.values(ch.package.habits || {});
  $app.innerHTML = `
    <div class="card" style="border-left:3px solid var(--${ch.color});">
      <div class="card-sub" style="margin-bottom:4px;">${esc(ch.length)}</div>
      <div class="card-title">${esc(ch.tagline)}</div>
    </div>
    <div class="section-label">Rules</div>
    <div class="card">
      ${ch.rules.map(r => `
        <div style="display:flex;gap:10px;align-items:flex-start;padding:6px 0;font-size:14px;">
          <span style="color:var(--${ch.color});flex-shrink:0;width:16px;height:16px;display:inline-flex;">${icon('check')}</span>
          <span>${esc(r)}</span>
        </div>`).join('')}
    </div>
    ${ch.note ? `<p class="card-sub" style="margin:8px 2px 0;">${esc(ch.note)}</p>` : ''}
    <div class="section-label">Adds to your library</div>
    <div class="card">
      <div class="card-sub">${esc(contents.join(', '))}</div>
      ${habits.length ? `<div class="chip-row">${habits.map(h => `<span class="chip ${colorChipClass(ch.color)}">${esc(h.name)}</span>`).join('')}</div>` : ''}
    </div>
    ${ch.pin ? `
      <label style="display:flex;gap:10px;align-items:center;padding:14px 2px 6px;font-size:14px;">
        <input type="checkbox" id="makeCurrent" checked style="accent-color:var(--habit);" />
        <span>Set as current ${ch.pin.type}${current ? ` (replaces ${esc(current)})` : ''}</span>
      </label>` : ''}
    ${started ? `<p class="card-sub" style="margin:6px 2px 0;">Already started. Starting again adds a second copy.</p>` : ''}
    <button class="btn primary block" id="startChallengeBtn" style="margin-top:12px;">${icon('play')} Start challenge</button>
  `;
  document.getElementById('startChallengeBtn').onclick = async () => {
    const box = document.getElementById('makeCurrent');
    const makeCurrent = box ? box.checked : false;
    const ok = await confirmModal(
      'Start ' + ch.name,
      `Adds ${contents.join(', ')}. Anything with the same name you already have is reused. Nothing is changed or removed.`,
      'Start',
      true,
    );
    if (!ok) return;
    ChallengeRepo.startChallenge(ch, makeCurrent);
    toast('Challenge started 💪');
    switchTab('today');
  };
}

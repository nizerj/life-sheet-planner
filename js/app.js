import { ATTRIBUTES, DAYS } from '/js/state.js';
import { DEFAULT_DAY_END_MIN, DEFAULT_DAY_START_MIN, minutesToTime } from '/js/scheduler.js';

const ATTR_COLORS = Object.freeze({
  Focus: '#38bdf8',
  Vitality: '#34d399',
  Craft: '#a78bfa',
  Finance: '#fbbf24',
  Social: '#fb7185',
  Mind: '#2dd4bf',
});

const DAY_SPAN_MIN = DEFAULT_DAY_END_MIN - DEFAULT_DAY_START_MIN;
const STORAGE_KEY = 'life-sheet:v1:state';

let payload = null;
let selectedAttr = 'Focus';
let selectedBlockId = null;
let currentRadarNorms = Object.fromEntries(ATTRIBUTES.map((a) => [a, 0]));
let radarAnimFrame = null;

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function normalizeCategory(category) {
  if (category === 'Stewardship') return 'Finance';
  return ATTRIBUTES.includes(category) ? category : 'Focus';
}

function formatUsd(usdNumber) {
  const num = Number(usdNumber ?? 0);
  const sign = num < 0 ? '-' : '';
  return `${sign}$${Math.abs(num).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function setSyncStatus(state, text) {
  const el = document.getElementById('syncStatus');
  if (!el) return;
  el.className = `sync-pill${state ? ` ${state}` : ''}`;
  el.textContent = text;
}

function showFeedback(elementId, message, isError = false) {
  const el = document.getElementById(elementId);
  if (!el) return;
  el.textContent = message;
  el.className = `form-feedback${isError ? ' error' : ''}`;
}

async function api(url, method = 'GET', body = null) {
  if (method !== 'GET') {
    setSyncStatus('busy', 'Saving...');
  }
  try {
    const res = await fetch(url, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data?.error || `Request failed (${res.status})`);
    }
    if (data && data.sheet) {
      saveToLocalStorage(data.sheet, data.activePreset);
    }
    setSyncStatus('', 'Synced');
    return data;
  } catch (err) {
    setSyncStatus('error', 'Error');
    throw err;
  }
}

function renderHeader(sheet, analytics) {
  const { progress, schedule, ledgerSummary, summary } = analytics;
  const overall = progress.overall;
  const pct = overall.xpForNextLevel > 0
    ? Math.min(100, Math.round((overall.xpIntoLevel / overall.xpForNextLevel) * 100))
    : 0;

  document.getElementById('crestLevel').textContent = String(overall.level);
  document.getElementById('profileName').textContent = sheet.profile.name;
  document.getElementById('profileTitle').textContent = sheet.profile.title;
  document.getElementById('weekBadge').textContent = `Week ${sheet.weekId}`;

  document.getElementById('overallLevelLabel').textContent = `Level ${overall.level}`;
  document.getElementById('overallXpFraction').textContent =
    `${overall.xpIntoLevel} / ${overall.xpForNextLevel} XP (${pct}%)`;
  document.getElementById('overallTotalXp').textContent = `${overall.totalXp} Total XP`;

  document.getElementById('overallXpFill').style.width = `${pct}%`;
  document.getElementById('overallXpProgressBar').setAttribute('aria-valuenow', String(pct));

  document.getElementById('kpiConsistency').textContent =
    `${Math.round(progress.habitConsistency * 100)}%`;
  document.getElementById('kpiScheduleScore').textContent =
    `${summary.scheduleQualityScore}/100`;
  document.getElementById('kpiNetBalance').textContent =
    formatUsd(ledgerSummary.budgetRollup.netBalanceUsd);
  document.getElementById('kpiAchievements').textContent =
    `${progress.achievements.unlockedCount}/${progress.achievements.totalAchievements}`;

  // Also keep schedule quality reference consistent if needed
  void schedule;
}

function renderQuestsAndAchievements(sheet, progress) {
  const questsWrap = document.getElementById('questsStrip');
  const questCards = sheet.quests.map((q) => {
    const attr = normalizeCategory(q.attribute);
    return `
      <div class="quest-card ${q.completed ? 'done' : ''}">
        <label class="quest-toggle-label">
          <input type="checkbox" data-quest="${escapeHtml(q.id)}" ${q.completed ? 'checked' : ''} />
          <span>${escapeHtml(q.title)}</span>
        </label>
        <div class="quest-meta-row">
          <span class="color-${attr}">${escapeHtml(attr)}</span>
          <span>+${q.xpReward} XP</span>
        </div>
      </div>
    `;
  });

  const milestoneCards = progress.milestoneQuests.slice(0, 4).map((m) => {
    const pct = Math.round(m.ratio * 100);
    const attr = normalizeCategory(m.attribute);
    return `
      <div class="quest-card ${m.completed ? 'done' : ''}">
        <div class="quest-meta-row">
          <strong style="color: var(--text); font-size: 0.8rem;">${escapeHtml(m.title)}</strong>
          <span>${escapeHtml(m.tier)}</span>
        </div>
        <div class="milestone-mini-track">
          <div class="milestone-mini-fill" style="width: ${pct}%"></div>
        </div>
        <div class="quest-meta-row">
          <span class="color-${attr}">${escapeHtml(m.attribute)}</span>
          <span>${m.current}/${m.target} ${m.completed ? 'Done' : ''}</span>
        </div>
      </div>
    `;
  });

  questsWrap.innerHTML = [...questCards, ...milestoneCards].join('');

  questsWrap.querySelectorAll('input[data-quest]').forEach((box) => {
    box.addEventListener('change', async () => {
      try {
        payload = await api('/api/quest/toggle', 'POST', { questId: box.dataset.quest });
        render();
      } catch {
        box.checked = !box.checked;
      }
    });
  });

  const totalComplete =
    progress.completedQuests + progress.milestoneQuests.filter((m) => m.completed).length;
  const totalCount = progress.totalQuests + progress.milestoneQuests.length;
  document.getElementById('questsSummaryBadge').textContent = `${totalComplete}/${totalCount} Complete`;

  const ach = progress.achievements;
  document.getElementById('achievementsSummaryBadge').textContent =
    `${ach.unlockedCount}/${ach.totalAchievements} Unlocked`;

  document.getElementById('achievementsStrip').innerHTML = ach.list
    .map(
      (item) => `
      <div
        class="ach-badge ${item.unlocked ? 'unlocked' : ''} rarity-${escapeHtml(item.rarity)}"
        title="${escapeHtml(item.description)} (${escapeHtml(item.rarity)})"
      >
        <span class="ach-dot"></span>
        <span>${escapeHtml(item.title)}</span>
      </div>
    `
    )
    .join('');
}

function polarPoint(cx, cy, radius, index, total) {
  const angle = -Math.PI / 2 + (index * 2 * Math.PI) / total;
  return {
    x: cx + radius * Math.cos(angle),
    y: cy + radius * Math.sin(angle),
  };
}

function buildPolygonPoints(norms, cx, cy, maxRadius) {
  return ATTRIBUTES.map((attr, idx) => {
    const r = maxRadius * Math.max(0, Math.min(1, norms[attr] ?? 0));
    const pt = polarPoint(cx, cy, r, idx, ATTRIBUTES.length);
    return `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`;
  }).join(' ');
}

function renderAttributeInspector(progress) {
  const info = progress.attributeLevels[selectedAttr] ?? {
    level: 1,
    xpIntoLevel: 0,
    xpForNextLevel: 100,
    totalXp: 0,
  };
  const pct = info.xpForNextLevel > 0
    ? Math.round((info.xpIntoLevel / info.xpForNextLevel) * 100)
    : 0;

  const matchingHabits = progress.habitSummaries.filter((h) => h.attribute === selectedAttr);
  const checks = matchingHabits.reduce((sum, h) => sum + h.doneDays, 0);
  const bestStreak = matchingHabits.reduce((max, h) => Math.max(max, h.longestStreak), 0);

  document.getElementById('attributeInspector').innerHTML = `
    <div class="inspector-head">
      <span class="inspector-title color-${selectedAttr}">${selectedAttr}</span>
      <span class="hud-chip">Level ${info.level}</span>
    </div>
    <div class="bar-track">
      <div class="bar-fill bg-${selectedAttr}" style="width: ${pct}%"></div>
    </div>
    <div class="inspector-stats">
      <span>${info.totalXp} Total XP</span>
      <span>${info.xpIntoLevel}/${info.xpForNextLevel} Next Lv</span>
      <span>${checks} Checks</span>
      <span>${bestStreak}d Best Streak</span>
    </div>
  `;
}

function updateRadarSelectionVisuals(progress) {
  document.querySelectorAll('.radar-axis-btn').forEach((node) => {
    node.classList.toggle('active', node.dataset.attr === selectedAttr);
  });
  document.querySelectorAll('.radar-vertex').forEach((node) => {
    const isActive = node.dataset.attr === selectedAttr;
    node.classList.toggle('active', isActive);
    node.setAttribute('r', isActive ? '6.5' : '4.5');
  });
  document.querySelectorAll('.attr-row').forEach((node) => {
    node.classList.toggle('active', node.dataset.attr === selectedAttr);
  });
  renderAttributeInspector(progress);
}

function animateRadarPolygon(targetNorms, cx, cy, maxRadius) {
  if (radarAnimFrame) {
    cancelAnimationFrame(radarAnimFrame);
    radarAnimFrame = null;
  }

  const startNorms = { ...currentRadarNorms };
  const startTime = performance.now();
  const duration = 340;

  function step(now) {
    const t = Math.min(1, (now - startTime) / duration);
    const eased = 1 - (1 - t) ** 3;
    const frameNorms = {};

    for (const attr of ATTRIBUTES) {
      const a = startNorms[attr] ?? 0;
      const b = targetNorms[attr] ?? 0;
      frameNorms[attr] = a + (b - a) * eased;
    }

    const polygon = document.getElementById('radarValuePolygon');
    if (polygon) {
      polygon.setAttribute('points', buildPolygonPoints(frameNorms, cx, cy, maxRadius));
    }

    ATTRIBUTES.forEach((attr, idx) => {
      const vertex = document.querySelector(`.radar-vertex[data-attr="${attr}"]`);
      if (vertex) {
        const pt = polarPoint(cx, cy, maxRadius * frameNorms[attr], idx, ATTRIBUTES.length);
        vertex.setAttribute('cx', pt.x.toFixed(1));
        vertex.setAttribute('cy', pt.y.toFixed(1));
      }
    });

    currentRadarNorms = frameNorms;
    if (t < 1) {
      radarAnimFrame = requestAnimationFrame(step);
    } else {
      radarAnimFrame = null;
    }
  }

  radarAnimFrame = requestAnimationFrame(step);
}

function renderRadarSection(progress) {
  const cx = 180;
  const cy = 165;
  const maxRadius = 102;
  const labelRadius = 128;

  const xpValues = ATTRIBUTES.map((attr) => progress.attributeLevels[attr]?.totalXp ?? 0);
  const maxAttrXp = Math.max(...xpValues, 100);
  const scaleMax = Math.max(300, Math.ceil((maxAttrXp * 1.15) / 100) * 100);

  const targetNorms = {};
  for (const attr of ATTRIBUTES) {
    targetNorms[attr] = Math.min(1, (progress.attributeLevels[attr]?.totalXp ?? 0) / scaleMax);
  }

  const ringsSvg = [0.25, 0.5, 0.75, 1.0]
    .map((ratio, i) => {
      const pts = ATTRIBUTES.map((_, idx) => {
        const pt = polarPoint(cx, cy, maxRadius * ratio, idx, ATTRIBUTES.length);
        return `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`;
      }).join(' ');
      return `<polygon points="${pts}" class="radar-ring ${i === 3 ? 'radar-ring-outer' : ''}" />`;
    })
    .join('');

  const axesSvg = ATTRIBUTES.map((attr, idx) => {
    const edge = polarPoint(cx, cy, maxRadius, idx, ATTRIBUTES.length);
    const lbl = polarPoint(cx, cy, labelRadius, idx, ATTRIBUTES.length);
    const info = progress.attributeLevels[attr];
    const anchor = Math.abs(lbl.x - cx) < 12 ? 'middle' : lbl.x > cx ? 'start' : 'end';
    return `
      <line x1="${cx}" y1="${cy}" x2="${edge.x.toFixed(1)}" y2="${edge.y.toFixed(1)}" class="radar-axis-line" />
      <g class="radar-axis-btn ${attr === selectedAttr ? 'active' : ''}" data-attr="${attr}">
        <text x="${lbl.x.toFixed(1)}" y="${(lbl.y - 4).toFixed(1)}" text-anchor="${anchor}" class="radar-label-name">${attr}</text>
        <text x="${lbl.x.toFixed(1)}" y="${(lbl.y + 10).toFixed(1)}" text-anchor="${anchor}" class="radar-label-xp">Lv ${info.level} • ${info.totalXp} XP</text>
      </g>
    `;
  }).join('');

  const initialPoints = buildPolygonPoints(currentRadarNorms, cx, cy, maxRadius);
  const verticesSvg = ATTRIBUTES.map((attr, idx) => {
    const pt = polarPoint(cx, cy, maxRadius * (currentRadarNorms[attr] ?? 0), idx, ATTRIBUTES.length);
    const isActive = attr === selectedAttr;
    return `
      <circle
        class="radar-vertex ${isActive ? 'active' : ''}"
        data-attr="${attr}"
        cx="${pt.x.toFixed(1)}"
        cy="${pt.y.toFixed(1)}"
        r="${isActive ? '6.5' : '4.5'}"
        fill="${ATTR_COLORS[attr]}"
      />
    `;
  }).join('');

  const wrap = document.getElementById('radarChartWrap');
  wrap.innerHTML = `
    <svg viewBox="0 0 360 330" class="radar-svg" role="img" aria-label="6-Axis Attribute Radar Chart">
      ${ringsSvg}
      <circle cx="${cx}" cy="${cy}" r="2.5" fill="rgba(148, 163, 184, 0.45)" />
      ${axesSvg}
      <polygon id="radarValuePolygon" points="${initialPoints}" class="radar-area" />
      ${verticesSvg}
    </svg>
  `;

  animateRadarPolygon(targetNorms, cx, cy, maxRadius);

  const listWrap = document.getElementById('attributesGrid');
  listWrap.innerHTML = ATTRIBUTES.map((attr) => {
    const info = progress.attributeLevels[attr];
    const pct = Math.round((info.xpIntoLevel / info.xpForNextLevel) * 100);
    return `
      <div class="attr-row ${attr === selectedAttr ? 'active' : ''}" data-attr="${attr}" tabindex="0">
        <div class="attr-row-top">
          <span class="attr-name-wrap">
            <span class="attr-dot bg-${attr}"></span>
            <span>${attr}</span>
          </span>
          <span class="attr-xp-text">Lv ${info.level} • ${info.totalXp} XP</span>
        </div>
        <div class="bar-track">
          <div class="bar-fill bg-${attr}" style="width: ${pct}%"></div>
        </div>
      </div>
    `;
  }).join('');

  renderAttributeInspector(progress);

  const bindAttrTarget = (el) => {
    const attr = el.dataset.attr;
    const select = () => {
      if (selectedAttr !== attr) {
        selectedAttr = attr;
        updateRadarSelectionVisuals(payload.analytics.progress);
      }
    };
    el.addEventListener('mouseenter', select);
    el.addEventListener('click', select);
    el.addEventListener('focus', select);
  };

  wrap.querySelectorAll('[data-attr]').forEach(bindAttrTarget);
  listWrap.querySelectorAll('[data-attr]').forEach(bindAttrTarget);
}

function renderHabits(sheet, progress) {
  const consistencyPct = Math.round(progress.habitConsistency * 100);
  document.getElementById('habitConsistencyBadge').textContent =
    `${consistencyPct}% (${progress.completedChecks}/${progress.targetChecks})`;

  const dayHeaders = DAYS.map((d) => `<th class="day-col-head">${d}</th>`).join('');
  const rows = sheet.habits
    .map((hab) => {
      const summary = progress.habitSummaries.find((s) => s.id === hab.id) ?? {
        doneDays: 0,
        targetPerWeek: hab.targetPerWeek ?? 5,
        currentStreak: 0,
        longestStreak: 0,
        attribute: normalizeCategory(hab.attribute),
      };
      const attr = normalizeCategory(summary.attribute);
      const goalMet = summary.doneDays >= summary.targetPerWeek;

      const dayCells = DAYS.map((day) => {
        const done = Boolean(hab.completions?.[day]);
        return `
          <td class="day-cell">
            <button
              type="button"
              class="day-toggle ${done ? 'done' : ''}"
              data-habit="${escapeHtml(hab.id)}"
              data-day="${day}"
              aria-pressed="${done}"
              title="${escapeHtml(hab.title)} — ${day}: ${done ? 'Completed' : 'Open'}"
            >${done ? '✓' : '·'}</button>
          </td>
        `;
      }).join('');

      return `
        <tr>
          <td class="habit-title-cell">
            <div class="habit-title">${escapeHtml(hab.title)}</div>
            <div class="habit-sub">
              <span class="attr-dot bg-${attr}"></span>
              <span class="color-${attr}">${escapeHtml(attr)}</span>
              <span>• +${hab.xpPerCheck ?? 25} XP</span>
            </div>
          </td>
          ${dayCells}
          <td>
            <span class="streak-pill ${summary.currentStreak === 0 ? 'zero' : ''}" title="Longest streak: ${summary.longestStreak}d">
              ${summary.currentStreak}d
            </span>
          </td>
          <td class="goal-cell ${goalMet ? 'goal-met' : ''}">
            ${summary.doneDays}/${summary.targetPerWeek}
          </td>
        </tr>
      `;
    })
    .join('');

  const wrap = document.getElementById('habitsTableWrap');
  wrap.innerHTML = `
    <table class="habit-matrix">
      <thead>
        <tr>
          <th>Habit</th>
          ${dayHeaders}
          <th>Streak</th>
          <th>Goal</th>
        </tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>
  `;

  wrap.querySelectorAll('button[data-habit]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      btn.disabled = true;
      try {
        payload = await api('/api/habit/toggle', 'POST', {
          habitId: btn.dataset.habit,
          day: btn.dataset.day,
        });
        render();
      } catch (err) {
        showFeedback('habitFormFeedback', err.message, true);
      } finally {
        btn.disabled = false;
      }
    });
  });
}

function timeToTopPct(minute) {
  return ((minute - DEFAULT_DAY_START_MIN) / DAY_SPAN_MIN) * 100;
}

function renderBlockDetail(block) {
  const bar = document.getElementById('blockDetailBar');
  if (!block) {
    bar.className = 'block-detail-bar muted';
    bar.textContent = 'Click any time block on the grid to inspect energy alignment and timing details.';
    return;
  }
  const dur = block.endMin - block.startMin;
  const kindLabel = block.fixed ? 'Fixed Commitment' : `Flexible Task (Priority ${block.priority ?? 1})`;
  const energyPart = block.energyScore !== undefined
    ? ` • Energy Fit: ${Math.round(block.energyScore * 100)}%`
    : '';
  const focusPart = block.isFocus ? ' • Focus Rest Buffer Enforced' : '';
  bar.className = 'block-detail-bar';
  bar.innerHTML = `
    <strong>${escapeHtml(block.title)}</strong>
    <span class="muted"> — ${escapeHtml(block.day)} ${minutesToTime(block.startMin)}–${minutesToTime(block.endMin)} (${dur}m) • ${escapeHtml(block.category)} • ${kindLabel}${energyPart}${focusPart}</span>
  `;
}

function renderSchedule(schedule) {
  const { stats, blocksByDay, unplaced } = schedule;
  const quality = stats.quality;

  document.getElementById('scheduleStats').textContent =
    `Scheduled ${(stats.scheduledMinutes / 60).toFixed(1)}h (${Math.round(stats.utilization * 100)}% of 07:00–22:00) • Morning ${stats.energyWindowBreakdown.morning}m / Afternoon ${stats.energyWindowBreakdown.afternoon}m / Evening ${stats.energyWindowBreakdown.evening}m`;

  const restSelect = document.getElementById('restBufferSelect');
  if (restSelect) {
    const val = String(stats.restBufferMin);
    if ([...restSelect.options].some((o) => o.value === val)) {
      restSelect.value = val;
    }
  }

  const qualityBadge = document.getElementById('scheduleQualityBadge');
  qualityBadge.textContent = `Schedule Quality: ${quality.compositeScore}/100`;
  qualityBadge.className = `quality-badge${quality.compositeScore < 75 ? ' warn' : ''}`;

  document.getElementById('scheduleQualityBreakdown').innerHTML = `
    <span class="quality-pill">Completion: ${Math.round(quality.completionScore * 100)}%</span>
    <span class="quality-pill">Energy Alignment: ${Math.round(quality.energyAlignmentScore * 100)}%</span>
    <span class="quality-pill">Rest Buffer: ${Math.round(quality.restBufferScore * 100)}% (${quality.restBufferViolations} violations)</span>
    <span class="quality-pill">Daily Balance: ${Math.round(quality.balanceScore * 100)}%</span>
    <span class="quality-pill">Focus Blocks: ${quality.focusBlockCount}</span>
  `;

  const hourMarks = [];
  for (let min = DEFAULT_DAY_START_MIN; min <= DEFAULT_DAY_END_MIN; min += 60) {
    const top = timeToTopPct(min).toFixed(4);
    hourMarks.push(`<span class="cal-hour-label" style="top: ${top}%">${minutesToTime(min)}</span>`);
  }

  const dayHeaders = DAYS.map((day) => {
    const dayMins = (blocksByDay[day] ?? []).reduce((s, b) => s + (b.endMin - b.startMin), 0);
    return `<div class="cal-header-cell">${day} <span class="muted mono" style="font-weight:400;">${(dayMins / 60).toFixed(1)}h</span></div>`;
  }).join('');

  const allBlocksMap = new Map();

  const dayColumns = DAYS.map((day) => {
    const dayBlocks = [...(blocksByDay[day] ?? [])].sort((a, b) => a.startMin - b.startMin);
    const bufferDivs = [];

    if (stats.restBufferMin > 0) {
      for (let i = 0; i < dayBlocks.length; i += 1) {
        const block = dayBlocks[i];
        if (!block.isFocus) continue;
        const bufStart = block.endMin;
        let bufEnd = Math.min(DEFAULT_DAY_END_MIN, block.endMin + stats.restBufferMin);
        const nextBlock = dayBlocks[i + 1];
        let isViolation = false;
        if (nextBlock && nextBlock.startMin < bufEnd) {
          if (nextBlock.isFocus) isViolation = true;
          bufEnd = Math.max(bufStart, nextBlock.startMin);
        }
        if (bufEnd > bufStart) {
          const top = timeToTopPct(bufStart).toFixed(4);
          const height = (((bufEnd - bufStart) / DAY_SPAN_MIN) * 100).toFixed(4);
          bufferDivs.push(
            `<div class="cal-rest-buffer ${isViolation ? 'violation' : ''}" style="top: ${top}%; height: ${height}%;" title="Rest Buffer (${bufEnd - bufStart}m)">${bufEnd - bufStart >= 15 ? `Rest ${bufEnd - bufStart}m` : ''}</div>`
          );
        }
      }
    }

    const blockDivs = dayBlocks.map((b) => {
      allBlocksMap.set(b.id, b);
      const clampedStart = Math.max(DEFAULT_DAY_START_MIN, b.startMin);
      const clampedEnd = Math.min(DEFAULT_DAY_END_MIN, b.endMin);
      const top = timeToTopPct(clampedStart).toFixed(4);
      const height = Math.max(3.2, ((clampedEnd - clampedStart) / DAY_SPAN_MIN) * 100).toFixed(4);
      const cat = normalizeCategory(b.category);
      const tag = b.fixed
        ? 'FIXED'
        : `P${b.priority ?? 1} • E${Math.round((b.energyScore ?? 1) * 100)}%`;

      return `
        <div
          class="cal-block ${b.fixed ? 'fixed' : ''} cat-${cat} ${selectedBlockId === b.id ? 'selected' : ''}"
          data-block-id="${escapeHtml(b.id)}"
          style="top: ${top}%; height: ${height}%;"
          title="${escapeHtml(b.title)} (${minutesToTime(b.startMin)}–${minutesToTime(b.endMin)})"
        >
          <div class="cal-block-title">${escapeHtml(b.title)}</div>
          <div class="cal-block-meta">
            <span>${minutesToTime(b.startMin)}–${minutesToTime(b.endMin)}</span>
            <span class="cal-tag">${tag}</span>
          </div>
        </div>
      `;
    });

    return `
      <div class="cal-day-column">
        <div class="energy-band morning"></div>
        <div class="energy-band afternoon"></div>
        <div class="energy-band evening"></div>
        ${bufferDivs.join('')}
        ${blockDivs.join('')}
      </div>
    `;
  }).join('');

  const calWrap = document.getElementById('weekCalendarWrap');
  calWrap.innerHTML = `
    <div class="calendar-board">
      <div class="cal-header-cell cal-header-corner">07–22</div>
      ${dayHeaders}
      <div class="cal-time-gutter">${hourMarks.join('')}</div>
      ${dayColumns}
    </div>
  `;

  calWrap.querySelectorAll('.cal-block').forEach((el) => {
    el.addEventListener('click', () => {
      selectedBlockId = el.dataset.blockId;
      calWrap.querySelectorAll('.cal-block').forEach((node) => {
        node.classList.toggle('selected', node.dataset.blockId === selectedBlockId);
      });
      renderBlockDetail(allBlocksMap.get(selectedBlockId) ?? null);
    });
  });

  renderBlockDetail(selectedBlockId ? (allBlocksMap.get(selectedBlockId) ?? null) : null);

  const unplacedEl = document.getElementById('unplacedBanner');
  if (unplaced.length > 0) {
    unplacedEl.className = 'unplaced-banner has-unplaced';
    unplacedEl.textContent = `Unplaced tasks (${unplaced.length}): ${unplaced.map((t) => `${t.title} (${t.durationMin}m)`).join(', ')}`;
  } else {
    unplacedEl.className = 'unplaced-banner';
    unplacedEl.textContent = 'All flexible tasks placed cleanly within energy & rest-buffer constraints.';
  }
}

function renderLedger(sheet, ledgerSummary) {
  const badge = document.getElementById('trialBalanceBadge');
  badge.className = `hud-chip${ledgerSummary.balanced ? ' accent' : ''}`;
  badge.textContent = ledgerSummary.balanced
    ? `Balanced (USD Net: ${ledgerSummary.trialTotals.USD_CENTS}, Min Net: ${ledgerSummary.trialTotals.MINUTES})`
    : 'UNBALANCED';

  const budget = ledgerSummary.budgetRollup;
  const time = ledgerSummary.timeRollup;

  document.getElementById('ledgerKpis').innerHTML = `
    <div class="ledger-kpi">
      <span>Income</span>
      <strong style="color: var(--xp-bright);">${formatUsd(budget.incomeUsd)}</strong>
    </div>
    <div class="ledger-kpi">
      <span>Expenses</span>
      <strong style="color: var(--finance);">${formatUsd(budget.expenseUsd)}</strong>
    </div>
    <div class="ledger-kpi">
      <span>Net Balance (${Math.round(budget.savingsRate * 100)}% Saved)</span>
      <strong>${formatUsd(budget.netBalanceUsd)}</strong>
    </div>
    <div class="ledger-kpi">
      <span>Time Allocated</span>
      <strong style="color: var(--focus);">${time.totalAllocatedHours.toFixed(1)}h (${time.totalAllocatedMinutes}m)</strong>
    </div>
  `;

  const balRows = [];
  for (const [acct, cents] of Object.entries(ledgerSummary.balances.USD_CENTS)) {
    balRows.push(`
      <tr>
        <td>${escapeHtml(acct)}</td>
        <td class="mono">${formatUsd(cents / 100)}</td>
      </tr>
    `);
  }
  for (const [acct, mins] of Object.entries(ledgerSummary.balances.MINUTES)) {
    balRows.push(`
      <tr>
        <td>${escapeHtml(acct)}</td>
        <td class="mono">${mins} min (${(mins / 60).toFixed(1)}h)</td>
      </tr>
    `);
  }
  document.getElementById('accountBalances').innerHTML = `
    <table>
      <thead><tr><th>Account</th><th>Balance</th></tr></thead>
      <tbody>${balRows.join('')}</tbody>
    </table>
  `;

  const txRows = [...sheet.ledger]
    .reverse()
    .map((tx) => {
      const summary = tx.postings
        .map((p) => {
          const val = p.unit === 'USD_CENTS'
            ? formatUsd(p.amount / 100)
            : `${p.amount}m`;
          return `${escapeHtml(p.account)}: ${val}`;
        })
        .join(' | ');
      return `
        <tr>
          <td class="mono">${escapeHtml(tx.date)}</td>
          <td>${escapeHtml(tx.memo)}</td>
          <td class="muted mono">${summary}</td>
        </tr>
      `;
    })
    .join('');

  document.getElementById('ledgerEntries').innerHTML = `
    <table>
      <thead><tr><th>Date</th><th>Memo</th><th>Postings</th></tr></thead>
      <tbody>${txRows}</tbody>
    </table>
  `;
}

function saveToLocalStorage(sheet, activePreset = 'custom') {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        sheet,
        activePreset,
        savedAt: new Date().toISOString(),
      })
    );
  } catch {
    // Ignore storage quota or private mode restrictions
  }
}

function loadFromLocalStorage() {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || !parsed.sheet) return null;
    return parsed;
  } catch {
    return null;
  }
}

function renderAnalyticsTab(sheet, analytics) {
  const { weeklyReview, categoryHours, habitHeatmap, savingsRatio, unscheduledBacklog, ledgerSummary } = analytics;

  // 1. Weekly Review Card
  const reviewXpBadge = document.getElementById('reviewXpBadge');
  if (reviewXpBadge) {
    reviewXpBadge.textContent = `+${weeklyReview.xpGained} XP This Week`;
  }

  const bestHabitHtml = weeklyReview.bestHabit
    ? `<strong>${escapeHtml(weeklyReview.bestHabit.title)}</strong>
       <div class="review-detail">${weeklyReview.bestHabit.doneDays}/${weeklyReview.bestHabit.targetPerWeek} days (${Math.round(weeklyReview.bestHabit.ratio * 100)}%) &middot; ${weeklyReview.bestHabit.longestStreak}d streak</div>`
    : `<div class="review-detail">No habits tracked yet.</div>`;

  const worstHabitHtml = weeklyReview.worstHabit
    ? `<strong>${escapeHtml(weeklyReview.worstHabit.title)}</strong>
       <div class="review-detail">${weeklyReview.worstHabit.doneDays}/${weeklyReview.worstHabit.targetPerWeek} days (${Math.round(weeklyReview.worstHabit.ratio * 100)}%)</div>`
    : `<div class="review-detail">No habits tracked yet.</div>`;

  const overBudgetHtml = weeklyReview.overBudgetCategories.length > 0
    ? `<div class="over-budget-list">${weeklyReview.overBudgetCategories
        .map(
          (item) => `<div class="over-budget-item">
            <span>${escapeHtml(item.category)}</span>
            <strong>${formatUsd(item.spentUsd)} / ${formatUsd(item.budgetUsd)} (+${formatUsd(item.overByUsd)})</strong>
          </div>`
        )
        .join('')}</div>`
    : `<span class="budget-ok-pill">All categories within budget</span>`;

  const completedTitles = weeklyReview.completedQuests.length > 0
    ? weeklyReview.completedQuests.map((q) => escapeHtml(q.title)).join(', ')
    : 'No quests completed yet';

  const reviewEl = document.getElementById('weeklyReviewCard');
  if (reviewEl) {
    reviewEl.innerHTML = `
      <div class="review-card">
        <span class="review-label">XP Gained</span>
        <div class="review-value">+${weeklyReview.xpGained} XP</div>
        <div class="review-detail">Habits: +${weeklyReview.habitXp} XP &middot; Quests: +${weeklyReview.questXp} XP</div>
      </div>
      <div class="review-card">
        <span class="review-label">Quests Completed</span>
        <div class="review-value">${weeklyReview.questsCompleted} / ${weeklyReview.totalQuests}</div>
        <div class="review-detail">${completedTitles}</div>
      </div>
      <div class="review-card">
        <span class="review-label">Best &amp; Worst Habit</span>
        <div class="review-detail">Best: ${bestHabitHtml}</div>
        <div class="review-detail" style="margin-top:4px;">Needs focus: ${worstHabitHtml}</div>
      </div>
      <div class="review-card">
        <span class="review-label">Over-Budget Categories</span>
        ${overBudgetHtml}
      </div>
    `;
  }

  // 2. Planned vs Logged Hours per Category
  const hoursSub = document.getElementById('hoursTotalsSub');
  if (hoursSub) {
    hoursSub.textContent = `Planned ${categoryHours.totalPlannedHours.toFixed(2)}h vs Logged ${categoryHours.totalLoggedHours.toFixed(2)}h`;
  }
  const hoursDelta = Number((categoryHours.totalLoggedHours - categoryHours.totalPlannedHours).toFixed(2));
  const hoursBadge = document.getElementById('hoursDeltaBadge');
  if (hoursBadge) {
    hoursBadge.textContent = `${hoursDelta >= 0 ? '+' : ''}${hoursDelta.toFixed(2)}h`;
  }

  const maxHours = Math.max(
    1,
    ...categoryHours.categories.map((c) => Math.max(c.plannedHours, c.loggedHours))
  );
  const catWrap = document.getElementById('categoryHoursWrap');
  if (catWrap) {
    if (categoryHours.categories.length === 0) {
      catWrap.innerHTML = `<div class="empty-backlog">No planned or logged time entries yet.</div>`;
    } else {
      const legend = `<div class="hours-legend">
        <span><i style="background:#38bdf8"></i>Planned (Schedule)</span>
        <span><i style="background:#34d399"></i>Logged (Time Ledger)</span>
      </div>`;
      const rows = categoryHours.categories
        .map((c) => {
          const pPct = Math.min(100, (c.plannedHours / maxHours) * 100).toFixed(1);
          const lPct = Math.min(100, (c.loggedHours / maxHours) * 100).toFixed(1);
          const norm = normalizeCategory(c.category);
          return `<div class="cat-hour-row">
            <div class="cat-hour-head">
              <strong class="color-${norm}">${escapeHtml(c.category)}</strong>
              <span>Planned ${c.plannedHours.toFixed(2)}h &middot; Logged ${c.loggedHours.toFixed(2)}h</span>
            </div>
            <div class="cat-hour-bars">
              <div class="hour-bar-track"><div class="hour-bar-fill planned" style="width:${pPct}%"></div></div>
              <div class="hour-bar-track"><div class="hour-bar-fill logged" style="width:${lPct}%"></div></div>
            </div>
          </div>`;
        })
        .join('');
      catWrap.innerHTML = legend + rows;
    }
  }

  // 3. Savings Ratio Card
  const savingsPct = Math.round((savingsRatio ?? 0) * 1000) / 10;
  const clampedPct = Math.max(0, Math.min(100, savingsPct));
  const savingsBadge = document.getElementById('savingsRatioBadge');
  if (savingsBadge) {
    savingsBadge.textContent = `${savingsPct.toFixed(1)}%`;
  }
  const budget = ledgerSummary.budgetRollup;
  const savingsCard = document.getElementById('savingsRatioCard');
  if (savingsCard) {
    savingsCard.innerHTML = `
      <div class="savings-hero">
        <span class="savings-pct">${savingsPct.toFixed(1)}%</span>
        <span class="review-detail">${formatUsd(budget.savingsUsd)} net saved of ${formatUsd(budget.incomeUsd)} income</span>
      </div>
      <div class="savings-bar-track" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${clampedPct}">
        <div class="savings-bar-fill" style="width:${clampedPct}%"></div>
      </div>
      <div class="savings-breakdown">
        <div class="savings-metric">
          <span>Weekly Income</span>
          <strong>${formatUsd(budget.incomeUsd)}</strong>
        </div>
        <div class="savings-metric">
          <span>Weekly Expenses</span>
          <strong>${formatUsd(budget.expenseUsd)}</strong>
        </div>
        <div class="savings-metric">
          <span>Dedicated Savings</span>
          <strong>${formatUsd(budget.dedicatedSavingsUsd)}</strong>
        </div>
      </div>
    `;
  }

  // 4. 12-Week Habit Streak Heatmap (84 cells)
  const heatmapSub = document.getElementById('heatmapMetaSub');
  if (heatmapSub) {
    heatmapSub.textContent = `${habitHeatmap.cellCount} days (${habitHeatmap.weeks} weeks) · ${habitHeatmap.activeDays} active days · Longest streak: ${habitHeatmap.longestStreak}d`;
  }
  const heatmapWrap = document.getElementById('habitHeatmapWrap');
  if (heatmapWrap) {
    const headerRow = ['<div></div>'];
    for (let w = 0; w < habitHeatmap.weeks; w += 1) {
      const label = w === habitHeatmap.weeks - 1 ? 'Now' : `W-${habitHeatmap.weeks - 1 - w}`;
      headerRow.push(`<div class="hm-week-label">${label}</div>`);
    }
    const gridCells = [...headerRow];
    for (let d = 0; d < DAYS.length; d += 1) {
      gridCells.push(`<div class="hm-day-label">${DAYS[d]}</div>`);
      for (let w = 0; w < habitHeatmap.weeks; w += 1) {
        const cell = habitHeatmap.cells[w * DAYS.length + d];
        const tip = `${cell.weekLabel} ${cell.day}: ${cell.completed}/${cell.total} habits (${Math.round(cell.ratio * 100)}%)`;
        gridCells.push(
          `<div class="heatmap-cell level-${cell.level}" data-cell-index="${cell.index}" data-level="${cell.level}" title="${escapeHtml(tip)}"></div>`
        );
      }
    }
    heatmapWrap.innerHTML = `<div class="heatmap-board">${gridCells.join('')}</div>`;
  }

  // 5. Unscheduled Backlog
  const backlogBadge = document.getElementById('backlogCountBadge');
  if (backlogBadge) {
    backlogBadge.textContent = `${unscheduledBacklog.length} Unscheduled`;
  }
  const backlogWrap = document.getElementById('unscheduledBacklogWrap');
  if (backlogWrap) {
    if (unscheduledBacklog.length === 0) {
      backlogWrap.innerHTML = `<div class="empty-backlog">All flexible tasks are scheduled on the weekly calendar.</div>`;
    } else {
      backlogWrap.innerHTML = `<div class="backlog-list">${unscheduledBacklog
        .map((task) => {
          const cat = normalizeCategory(task.category);
          return `<div class="backlog-item">
            <div>
              <strong>${escapeHtml(task.title)}</strong>
              <div class="backlog-meta">
                <span class="color-${cat}">${escapeHtml(task.category)}</span>
                <span>${task.durationMin} min</span>
                <span>P${task.priority}</span>
                <span>Days: ${escapeHtml((task.allowedDays ?? []).join(', '))}</span>
              </div>
            </div>
            <span class="hud-chip">${escapeHtml(task.reason || 'No open slot')}</span>
          </div>`;
        })
        .join('')}</div>`;
    }
  }

  void sheet;
}

function render() {
  if (!payload) return;
  const { sheet, analytics } = payload;
  const presetSelect = document.getElementById('presetSelect');
  if (presetSelect && payload.activePreset) {
    const hasOpt = Array.from(presetSelect.options).some((o) => o.value === payload.activePreset);
    if (hasOpt) presetSelect.value = payload.activePreset;
  }
  renderHeader(sheet, analytics);
  renderQuestsAndAchievements(sheet, analytics.progress);
  renderRadarSection(analytics.progress);
  renderHabits(sheet, analytics.progress);
  renderSchedule(analytics.schedule);
  renderLedger(sheet, analytics.ledgerSummary);
  renderAnalyticsTab(sheet, analytics);
}

function setupControls() {
  const daysPicker = document.getElementById('taskDaysPicker');
  const defaultDays = new Set(['Mon', 'Tue', 'Wed', 'Thu', 'Fri']);
  daysPicker.innerHTML = DAYS.map(
    (day) => `<button type="button" class="day-chip ${defaultDays.has(day) ? 'selected' : ''}" data-pick-day="${day}">${day}</button>`
  ).join('');
  daysPicker.querySelectorAll('.day-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      chip.classList.toggle('selected');
    });
  });

  document.getElementById('resetBtn').addEventListener('click', async () => {
    try {
      selectedBlockId = null;
      payload = await api('/api/reset', 'POST', {});
      showFeedback('habitFormFeedback', '');
      showFeedback('taskFormFeedback', '');
      showFeedback('ledgerFormFeedback', '');
      render();
    } catch (err) {
      showFeedback('habitFormFeedback', err.message, true);
    }
  });

  document.getElementById('restBufferSelect').addEventListener('change', async (e) => {
    try {
      payload = await api('/api/scheduler/config', 'POST', {
        restBufferMin: Number(e.target.value),
      });
      render();
    } catch (err) {
      showFeedback('taskFormFeedback', err.message, true);
    }
  });

  document.getElementById('quickAddHabitForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const titleInput = document.getElementById('habitTitleInput');
    const title = titleInput.value.trim();
    if (!title) {
      showFeedback('habitFormFeedback', 'Please enter a habit title.', true);
      return;
    }
    try {
      payload = await api('/api/habit/add', 'POST', {
        title,
        attribute: document.getElementById('habitAttrSelect').value,
        targetPerWeek: Number(document.getElementById('habitTargetInput').value),
        xpPerCheck: Number(document.getElementById('habitXpInput').value),
      });
      titleInput.value = '';
      showFeedback('habitFormFeedback', `Added habit "${title}".`);
      render();
    } catch (err) {
      showFeedback('habitFormFeedback', err.message, true);
    }
  });

  document.getElementById('quickAddTaskForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const titleInput = document.getElementById('taskTitleInput');
    const title = titleInput.value.trim();
    if (!title) {
      showFeedback('taskFormFeedback', 'Please enter a task title.', true);
      return;
    }
    const allowedDays = [...daysPicker.querySelectorAll('.day-chip.selected')].map(
      (btn) => btn.dataset.pickDay
    );
    const energyWindow = document.getElementById('taskEnergySelect').value;

    try {
      payload = await api('/api/task/add', 'POST', {
        title,
        category: document.getElementById('taskCategorySelect').value,
        durationMin: Number(document.getElementById('taskDurationInput').value),
        priority: Number(document.getElementById('taskPrioritySelect').value),
        allowedDays: allowedDays.length > 0 ? allowedDays : [...DAYS],
        ...(energyWindow ? { energyWindow } : {}),
      });
      titleInput.value = '';
      showFeedback('taskFormFeedback', `Scheduled "${title}".`);
      render();
    } catch (err) {
      showFeedback('taskFormFeedback', err.message, true);
    }
  });

  const unitSelect = document.getElementById('ledgerUnitSelect');
  const amountLabel = document.getElementById('ledgerAmountLabel');
  const amountInput = document.getElementById('ledgerAmountInput');
  const debitInput = document.getElementById('ledgerDebitInput');
  const creditInput = document.getElementById('ledgerCreditInput');

  unitSelect.addEventListener('change', () => {
    if (unitSelect.value === 'MINUTES') {
      amountLabel.textContent = 'Minutes';
      amountInput.min = '1';
      amountInput.step = '5';
      amountInput.value = '90';
      debitInput.value = 'Time:Craft';
      creditInput.value = 'Time:Unallocated';
    } else {
      amountLabel.textContent = 'Amount ($)';
      amountInput.min = '0.01';
      amountInput.step = '0.01';
      amountInput.value = '25.00';
      debitInput.value = 'Expenses:Learning';
      creditInput.value = 'Assets:Checking';
    }
  });

  document.getElementById('quickAddLedgerForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const unit = unitSelect.value;
    const date = document.getElementById('ledgerDateInput').value || '2026-12-10';
    const memo = document.getElementById('ledgerMemoInput').value.trim();
    const debitAcct = debitInput.value.trim();
    const creditAcct = creditInput.value.trim();
    const rawAmount = Number(amountInput.value);

    if (!memo || !debitAcct || !creditAcct) {
      showFeedback('ledgerFormFeedback', 'Memo and both accounts are required.', true);
      return;
    }
    if (!Number.isFinite(rawAmount) || rawAmount <= 0) {
      showFeedback('ledgerFormFeedback', 'Amount must be greater than zero.', true);
      return;
    }

    const intAmount = unit === 'USD_CENTS' ? Math.round(rawAmount * 100) : Math.round(rawAmount);
    if (intAmount <= 0) {
      showFeedback('ledgerFormFeedback', 'Amount must be positive.', true);
      return;
    }

    try {
      payload = await api('/api/ledger/entry', 'POST', {
        date,
        memo,
        postings: [
          { account: debitAcct, unit, amount: intAmount },
          { account: creditAcct, unit, amount: -intAmount },
        ],
      });
      document.getElementById('ledgerMemoInput').value = '';
      showFeedback('ledgerFormFeedback', `Posted balanced entry "${memo}".`);
      render();
    } catch (err) {
      showFeedback('ledgerFormFeedback', err.message, true);
    }
  });
}

function setupMilestone3Controls() {
  // View tabs (Dashboard vs Analytics & Weekly Review)
  const tabs = document.querySelectorAll('.view-tab');
  const panes = {
    overview: document.getElementById('view-overview'),
    analytics: document.getElementById('view-analytics'),
  };
  tabs.forEach((tab) => {
    tab.addEventListener('click', () => {
      const target = tab.dataset.view;
      tabs.forEach((t) => {
        const active = t.dataset.view === target;
        t.classList.toggle('active', active);
        t.setAttribute('aria-selected', active ? 'true' : 'false');
      });
      Object.entries(panes).forEach(([key, pane]) => {
        if (!pane) return;
        const active = key === target;
        pane.classList.toggle('active', active);
        pane.hidden = !active;
      });
    });
  });

  // Profile preset switcher
  const presetSelect = document.getElementById('presetSelect');
  if (presetSelect) {
    presetSelect.addEventListener('change', async () => {
      const presetId = presetSelect.value;
      try {
        selectedBlockId = null;
        payload = await api('/api/preset/load', 'POST', { presetId });
        showFeedback('transferFeedback', `Loaded preset: ${presetSelect.options[presetSelect.selectedIndex]?.textContent || presetId}`);
        render();
      } catch (err) {
        showFeedback('transferFeedback', err.message, true);
      }
    });
  }

  // Export JSON
  const exportBtn = document.getElementById('exportSheetBtn');
  if (exportBtn) {
    exportBtn.addEventListener('click', async () => {
      try {
        const res = await fetch('/api/sheet/export');
        if (!res.ok) {
          throw new Error(`Export failed (${res.status})`);
        }
        const blob = await res.blob();
        const disp = res.headers.get('Content-Disposition') || '';
        const match = disp.match(/filename="([^"]+)"/);
        const filename = match ? match[1] : `life-sheet-${payload?.sheet?.weekId || 'export'}.json`;
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        showFeedback('transferFeedback', `Exported ${filename}`);
      } catch (err) {
        showFeedback('transferFeedback', err.message, true);
      }
    });
  }

  // Import JSON
  const importBtn = document.getElementById('importSheetBtn');
  const importInput = document.getElementById('importSheetInput');
  if (importBtn && importInput) {
    importBtn.addEventListener('click', () => {
      importInput.value = '';
      importInput.click();
    });
    importInput.addEventListener('change', async () => {
      const file = importInput.files?.[0];
      if (!file) return;
      try {
        const textContent = await file.text();
        payload = await api('/api/sheet/import', 'POST', { json: textContent });
        selectedBlockId = null;
        showFeedback('transferFeedback', `Imported ${file.name}`);
        render();
      } catch (err) {
        showFeedback('transferFeedback', `Import error: ${err.message}`, true);
      }
    });
  }
}

async function bootstrapApp() {
  try {
    const [sheetData, presetsData] = await Promise.all([
      api('/api/sheet'),
      api('/api/presets').catch(() => null),
    ]);

    const presetSelect = document.getElementById('presetSelect');
    if (presetSelect && presetsData?.presets?.length) {
      presetSelect.innerHTML = presetsData.presets
        .map((p) => `<option value="${escapeHtml(p.id)}">${escapeHtml(p.label)} (${escapeHtml(p.profileName)})</option>`)
        .join('');
    }

    const cached = loadFromLocalStorage();
    if (cached && cached.sheet && !sheetData.serverDirty) {
      try {
        payload = await api('/api/sheet/import', 'POST', {
          sheet: cached.sheet,
          presetId: cached.activePreset || 'custom',
        });
      } catch {
        payload = sheetData;
        saveToLocalStorage(sheetData.sheet, sheetData.activePreset);
      }
    } else {
      payload = sheetData;
      saveToLocalStorage(sheetData.sheet, sheetData.activePreset);
    }

    render();
  } catch (err) {
    setSyncStatus('error', 'Offline');
    showFeedback('habitFormFeedback', err.message, true);
  }
}

setupControls();
setupMilestone3Controls();
bootstrapApp();

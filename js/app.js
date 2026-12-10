import { DAYS } from '/js/state.js';
import { minutesToTime } from '/js/scheduler.js';

let payload = null;

async function api(url, method = 'GET', body = null) {
  const res = await fetch(url, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  return res.json();
}

function renderAttributes(progress) {
  const wrap = document.getElementById('attributesGrid');
  wrap.innerHTML = Object.entries(progress.attributeLevels)
    .map(([name, info]) => {
      const pct = Math.round((info.xpIntoLevel / info.xpForNextLevel) * 100);
      return `
        <div class="attr-box">
          <div><strong>${name}</strong> — Lv ${info.level}</div>
          <div class="muted">${info.totalXp} XP (${info.xpIntoLevel}/${info.xpForNextLevel})</div>
          <div class="bar-track"><div class="bar-fill" style="width:${pct}%"></div></div>
        </div>
      `;
    })
    .join('');
}

function renderHabitsAndQuests(sheet, progress) {
  const wrap = document.getElementById('habitsTableWrap');
  const rows = sheet.habits
    .map((hab) => {
      const summary = progress.habitSummaries.find((s) => s.id === hab.id);
      const dayButtons = DAYS.map((day) => {
        const done = Boolean(hab.completions?.[day]);
        return `<button class="day-pill ${done ? 'done' : 'secondary'}" data-habit="${hab.id}" data-day="${day}">${day[0]}</button>`;
      }).join(' ');
      return `
        <tr>
          <td><strong>${hab.title}</strong><br/><span class="muted">${hab.attribute} • Streak ${summary.currentStreak}d</span></td>
          <td>${dayButtons}</td>
          <td>${summary.doneDays}/${hab.targetPerWeek}</td>
        </tr>
      `;
    })
    .join('');

  wrap.innerHTML = `<table><thead><tr><th>Habit</th><th>Week</th><th>Done</th></tr></thead><tbody>${rows}</tbody></table>`;

  wrap.querySelectorAll('button[data-habit]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      payload = await api('/api/habit/toggle', 'POST', {
        habitId: btn.dataset.habit,
        day: btn.dataset.day,
      });
      render();
    });
  });

  const questsWrap = document.getElementById('questsList');
  questsWrap.innerHTML = sheet.quests
    .map(
      (q) => `
      <label>
        <input type="checkbox" data-quest="${q.id}" ${q.completed ? 'checked' : ''} />
        ${q.title} <span class="muted">(${q.attribute} +${q.xpReward} XP)</span>
      </label>
    `
    )
    .join('');

  questsWrap.querySelectorAll('input[data-quest]').forEach((box) => {
    box.addEventListener('change', async () => {
      payload = await api('/api/quest/toggle', 'POST', { questId: box.dataset.quest });
      render();
    });
  });
}

function renderSchedule(schedule) {
  const stats = schedule.stats;
  document.getElementById('scheduleStats').textContent =
    `Scheduled: ${(stats.scheduledMinutes / 60).toFixed(1)}h (${Math.round(stats.utilization * 100)}% of 07:00-22:00 window)`;

  const grid = document.getElementById('weekGrid');
  grid.innerHTML = DAYS.map((day) => {
    const items = schedule.blocksByDay[day]
      .map(
        (b) => `
        <div class="block-item ${b.fixed ? 'fixed' : ''}">
          <div><strong>${b.title}</strong></div>
          <div class="muted">${minutesToTime(b.startMin)} - ${minutesToTime(b.endMin)} • ${b.category}</div>
        </div>
      `
      )
      .join('');
    return `<div class="day-col"><h4>${day}</h4>${items || '<div class="muted">Open</div>'}</div>`;
  }).join('');

  const unplacedEl = document.getElementById('unplacedBanner');
  unplacedEl.textContent =
    schedule.unplaced.length > 0
      ? `Unplaced tasks: ${schedule.unplaced.map((t) => t.title).join(', ')}`
      : 'All flexible tasks placed without conflicts.';
}

function renderLedger(sheet, ledgerSummary) {
  const badge = document.getElementById('trialBalanceBadge');
  badge.textContent = ledgerSummary.balanced
    ? `Balanced (USD Net: ${ledgerSummary.trialTotals.USD_CENTS}, Min Net: ${ledgerSummary.trialTotals.MINUTES})`
    : 'UNBALANCED';

  const balRows = [];
  for (const [acct, cents] of Object.entries(ledgerSummary.balances.USD_CENTS)) {
    balRows.push(`<tr><td>${acct}</td><td>$${(cents / 100).toFixed(2)}</td></tr>`);
  }
  for (const [acct, mins] of Object.entries(ledgerSummary.balances.MINUTES)) {
    balRows.push(`<tr><td>${acct}</td><td>${mins} min</td></tr>`);
  }
  document.getElementById('accountBalances').innerHTML =
    `<table><thead><tr><th>Account</th><th>Balance</th></tr></thead><tbody>${balRows.join('')}</tbody></table>`;

  const txRows = sheet.ledger
    .map((tx) => {
      const summary = tx.postings
        .map((p) => `${p.account}: ${p.unit === 'USD_CENTS' ? `$${(p.amount / 100).toFixed(2)}` : `${p.amount}m`}`)
        .join(' | ');
      return `<tr><td>${tx.date}</td><td>${tx.memo}</td><td class="muted">${summary}</td></tr>`;
    })
    .join('');
  document.getElementById('ledgerEntries').innerHTML =
    `<table><thead><tr><th>Date</th><th>Memo</th><th>Postings</th></tr></thead><tbody>${txRows}</tbody></table>`;
}

function render() {
  if (!payload) return;
  const { sheet, analytics } = payload;
  document.getElementById('profileSubtitle').textContent =
    `${sheet.profile.name} • ${sheet.profile.title} • Week ${sheet.weekId}`;
  document.getElementById('overallLevelBadge').textContent =
    `Level ${analytics.progress.overall.level} (${analytics.progress.overall.totalXp} XP)`;

  renderAttributes(analytics.progress);
  renderHabitsAndQuests(sheet, analytics.progress);
  renderSchedule(analytics.schedule);
  renderLedger(sheet, analytics.ledgerSummary);
}

document.getElementById('resetBtn').addEventListener('click', async () => {
  payload = await api('/api/reset', 'POST', {});
  render();
});

api('/api/sheet').then((data) => {
  payload = data;
  render();
});

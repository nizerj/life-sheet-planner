import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DAYS, parseLifeSheet, serializeLifeSheet } from './state.js';
import { resolveAttribute, toggleHabitDay } from './habits.js';
import { reconcileLedger, validateEntry } from './ledger.js';
import { buildAnalytics } from './analytics.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const FIXTURES_DIR = path.join(ROOT_DIR, 'fixtures');
const FIXTURE_PATH = path.join(FIXTURES_DIR, 'synthetic-week.json');

export const PRESET_DEFINITIONS = Object.freeze([
  {
    id: 'synthetic-week',
    label: 'Starter Week',
    file: 'synthetic-week.json',
    description: 'Default synthetic systems-builder week',
  },
  {
    id: 'deep-work-sprint',
    label: 'Deep Work Sprint',
    file: 'deep-work-sprint.json',
    description: 'High-focus engineering sprint with heavy deep blocks',
  },
  {
    id: 'balanced-week',
    label: 'Balanced Week',
    file: 'balanced-week.json',
    description: 'Evenly distributed focus, vitality, social, and savings cadence',
  },
]);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
};

export function loadStarterSheet() {
  return parseLifeSheet(fs.readFileSync(FIXTURE_PATH, 'utf8'));
}

export function loadPresetSheet(presetId) {
  const def = PRESET_DEFINITIONS.find((p) => p.id === presetId);
  if (!def) {
    throw new Error(`Unknown preset: ${presetId}`);
  }
  const filePath = path.join(FIXTURES_DIR, def.file);
  const sheet = parseLifeSheet(fs.readFileSync(filePath, 'utf8'));
  reconcileLedger(sheet.ledger);
  return sheet;
}

export function listPresets() {
  return PRESET_DEFINITIONS.map((def) => {
    const filePath = path.join(FIXTURES_DIR, def.file);
    let profileName = def.label;
    let weekId = '';
    try {
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      profileName = parsed.profile?.name ?? def.label;
      weekId = parsed.weekId ?? '';
    } catch {
      // Fallback to definition label if fixture metadata is unreadable
    }
    return {
      id: def.id,
      label: def.label,
      file: def.file,
      description: def.description,
      profileName,
      weekId,
    };
  });
}

function sendJson(res, statusCode, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    ...extraHeaders,
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8');
      if (!text) return resolve({});
      try {
        resolve(JSON.parse(text));
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

function parseSchedulerParams(url, baseOptions = {}) {
  const merged = { ...baseOptions };
  const restParam = url.searchParams.get('restBufferMin');
  if (restParam !== null) {
    const parsed = Number(restParam);
    if (!Number.isFinite(parsed) || parsed < 0) {
      throw new Error(`Invalid restBufferMin: ${restParam}`);
    }
    merged.restBufferMin = Math.floor(parsed);
  }
  const stepParam = url.searchParams.get('stepMin');
  if (stepParam !== null) {
    const parsed = Number(stepParam);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      throw new Error(`Invalid stepMin: ${stepParam}`);
    }
    merged.stepMin = Math.floor(parsed);
  }
  return merged;
}

export function createAppServer() {
  let sheet = loadStarterSheet();
  let activePreset = 'synthetic-week';
  let serverDirty = false;
  let schedulerOptions = {};

  const buildPayload = (effectiveScheduler = schedulerOptions) => ({
    activePreset,
    serverDirty,
    sheet,
    analytics: buildAnalytics(sheet, { scheduler: effectiveScheduler }),
  });

  return http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');

    if (req.method === 'GET' && url.pathname === '/api/sheet') {
      try {
        const effectiveScheduler = parseSchedulerParams(url, schedulerOptions);
        return sendJson(res, 200, buildPayload(effectiveScheduler));
      } catch (err) {
        return sendJson(res, 400, { error: err.message });
      }
    }

    if (req.method === 'GET' && url.pathname === '/api/analytics') {
      try {
        const effectiveScheduler = parseSchedulerParams(url, schedulerOptions);
        return sendJson(res, 200, buildAnalytics(sheet, { scheduler: effectiveScheduler }));
      } catch (err) {
        return sendJson(res, 400, { error: err.message });
      }
    }

    if (req.method === 'GET' && url.pathname === '/api/presets') {
      return sendJson(res, 200, {
        activePreset,
        presets: listPresets(),
      });
    }

    if (req.method === 'POST' && url.pathname === '/api/preset/load') {
      try {
        const body = await readBody(req);
        const presetId = String(body.presetId ?? '').trim();
        sheet = loadPresetSheet(presetId);
        activePreset = presetId;
        serverDirty = true;
        schedulerOptions = {};
        return sendJson(res, 200, buildPayload());
      } catch (err) {
        return sendJson(res, 400, { error: err.message });
      }
    }

    if (req.method === 'GET' && url.pathname === '/api/sheet/export') {
      try {
        const jsonText = serializeLifeSheet(sheet);
        const safeWeek = String(sheet.weekId ?? 'sheet').replace(/[^A-Za-z0-9_-]+/g, '_');
        res.writeHead(200, {
          'Content-Type': 'application/json; charset=utf-8',
          'Content-Disposition': `attachment; filename="life-sheet-${safeWeek}.json"`,
          'Content-Length': Buffer.byteLength(jsonText),
        });
        return res.end(jsonText);
      } catch (err) {
        return sendJson(res, 500, { error: err.message });
      }
    }

    if (req.method === 'POST' && url.pathname === '/api/sheet/import') {
      try {
        const body = await readBody(req);
        let candidateJson;
        if (typeof body?.json === 'string') {
          candidateJson = body.json;
        } else if (body && typeof body.sheet === 'object' && body.sheet !== null) {
          candidateJson = JSON.stringify(body.sheet);
        } else {
          candidateJson = JSON.stringify(body);
        }
        const imported = parseLifeSheet(candidateJson);
        const ledgerCheck = reconcileLedger(imported.ledger);
        if (!ledgerCheck.balanced) {
          throw new Error('Imported sheet contains unbalanced ledger entries');
        }
        sheet = imported;
        activePreset = typeof body?.presetId === 'string' && body.presetId ? body.presetId : 'custom';
        serverDirty = true;
        return sendJson(res, 200, buildPayload());
      } catch (err) {
        return sendJson(res, 400, { error: err.message });
      }
    }

    if (req.method === 'POST' && url.pathname === '/api/scheduler/config') {
      try {
        const body = await readBody(req);
        if (body.restBufferMin !== undefined) {
          const val = Number(body.restBufferMin);
          if (!Number.isFinite(val) || val < 0) {
            throw new Error(`Invalid restBufferMin: ${body.restBufferMin}`);
          }
          schedulerOptions.restBufferMin = Math.floor(val);
        }
        if (body.energyProfile && typeof body.energyProfile === 'object') {
          schedulerOptions.energyProfile = {
            morning: Number(body.energyProfile.morning ?? 1),
            afternoon: Number(body.energyProfile.afternoon ?? 0.75),
            evening: Number(body.energyProfile.evening ?? 0.5),
          };
        }
        return sendJson(res, 200, {
          ...buildPayload(),
          schedulerOptions,
        });
      } catch (err) {
        return sendJson(res, 400, { error: err.message });
      }
    }

    if (req.method === 'POST' && url.pathname === '/api/habit/add') {
      try {
        const body = await readBody(req);
        const title = String(body.title ?? '').trim();
        if (!title) {
          throw new Error('Habit title is required');
        }
        const attribute = resolveAttribute(body.attribute ?? 'Focus');
        if (!attribute) {
          throw new Error(`Invalid habit attribute: ${body.attribute}`);
        }
        const rawTarget = Number(body.targetPerWeek ?? 5);
        const rawXp = Number(body.xpPerCheck ?? 25);
        if (!Number.isFinite(rawTarget) || rawTarget < 1 || rawTarget > 7) {
          throw new Error(`Invalid targetPerWeek: ${body.targetPerWeek}`);
        }
        if (!Number.isFinite(rawXp) || rawXp < 1 || rawXp > 500) {
          throw new Error(`Invalid xpPerCheck: ${body.xpPerCheck}`);
        }
        const completions = {};
        for (const d of DAYS) completions[d] = false;
        const habit = {
          id: body.id ? String(body.id) : `hab-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
          title,
          attribute,
          targetPerWeek: Math.floor(rawTarget),
          xpPerCheck: Math.floor(rawXp),
          completions,
        };
        sheet.habits.push(habit);
        serverDirty = true;
        return sendJson(res, 200, buildPayload());
      } catch (err) {
        return sendJson(res, 400, { error: err.message });
      }
    }

    if (req.method === 'POST' && url.pathname === '/api/task/add') {
      try {
        const body = await readBody(req);
        const title = String(body.title ?? '').trim();
        if (!title) {
          throw new Error('Task title is required');
        }
        const rawDuration = Number(body.durationMin ?? 60);
        if (!Number.isFinite(rawDuration) || rawDuration < 15 || rawDuration > 480) {
          throw new Error(`Invalid durationMin: ${body.durationMin}`);
        }
        const rawPriority = Number(body.priority ?? 3);
        if (!Number.isFinite(rawPriority) || rawPriority < 1 || rawPriority > 5) {
          throw new Error(`Invalid priority: ${body.priority}`);
        }
        const allowedDays = Array.isArray(body.allowedDays)
          ? body.allowedDays.filter((d) => DAYS.includes(d))
          : [];
        const category = resolveAttribute(body.category) ?? (String(body.category ?? '').trim() || 'Focus');
        const task = {
          id: body.id ? String(body.id) : `t-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
          title,
          category,
          durationMin: Math.floor(rawDuration),
          priority: Math.floor(rawPriority),
          allowedDays: allowedDays.length > 0 ? allowedDays : [...DAYS],
        };
        if (['morning', 'afternoon', 'evening'].includes(body.energyWindow)) {
          task.energyWindow = body.energyWindow;
        }
        sheet.tasks.push(task);
        serverDirty = true;
        return sendJson(res, 200, buildPayload());
      } catch (err) {
        return sendJson(res, 400, { error: err.message });
      }
    }

    if (req.method === 'POST' && url.pathname === '/api/habit/toggle') {
      try {
        const body = await readBody(req);
        toggleHabitDay(sheet, body.habitId, body.day);
        serverDirty = true;
        return sendJson(res, 200, buildPayload());
      } catch (err) {
        return sendJson(res, 400, { error: err.message });
      }
    }

    if (req.method === 'POST' && url.pathname === '/api/quest/toggle') {
      try {
        const body = await readBody(req);
        const quest = sheet.quests.find((q) => q.id === body.questId);
        if (!quest) return sendJson(res, 404, { error: 'Quest not found' });
        quest.completed = !quest.completed;
        serverDirty = true;
        return sendJson(res, 200, buildPayload());
      } catch (err) {
        return sendJson(res, 400, { error: err.message });
      }
    }

    if (req.method === 'POST' && url.pathname === '/api/ledger/entry') {
      try {
        const raw = await readBody(req);
        const entry = {
          id: raw?.id ? String(raw.id) : `tx-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
          date: raw?.date ? String(raw.date) : new Date().toISOString().slice(0, 10),
          memo: String(raw?.memo ?? '').trim() || 'Ledger entry',
          postings: raw?.postings,
        };
        validateEntry(entry);
        sheet.ledger.push(entry);
        serverDirty = true;
        return sendJson(res, 200, buildPayload());
      } catch (err) {
        return sendJson(res, 400, { error: err.message });
      }
    }

    if (req.method === 'POST' && url.pathname === '/api/reset') {
      sheet = loadStarterSheet();
      activePreset = 'synthetic-week';
      serverDirty = false;
      schedulerOptions = {};
      return sendJson(res, 200, buildPayload());
    }

    const cleanPath = url.pathname === '/' ? '/index.html' : url.pathname;
    const resolved = path.resolve(ROOT_DIR, `.${cleanPath}`);
    if (!resolved.startsWith(ROOT_DIR)) {
      res.writeHead(403);
      return res.end('Forbidden');
    }

    const allowed =
      resolved === path.join(ROOT_DIR, 'index.html') ||
      resolved === path.join(ROOT_DIR, 'styles.css') ||
      resolved.startsWith(path.join(ROOT_DIR, 'js') + path.sep);

    if (allowed && fs.existsSync(resolved) && fs.statSync(resolved).isFile()) {
      const ext = path.extname(resolved);
      const data = fs.readFileSync(resolved);
      res.writeHead(200, {
        'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
        'Content-Length': data.length,
      });
      return res.end(data);
    }

    res.writeHead(404);
    res.end('Not found');
  });
}

if (process.argv[1] === __filename) {
  const port = Number(process.env.PORT) || 4102;
  const server = createAppServer();
  server.listen(port, '127.0.0.1', () => {
    console.log(`life-sheet listening at http://127.0.0.1:${port}`);
  });
}

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseLifeSheet } from './state.js';
import { toggleHabitDay } from './habits.js';
import { validateEntry } from './ledger.js';
import { buildAnalytics } from './analytics.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const FIXTURE_PATH = path.join(ROOT_DIR, 'fixtures', 'synthetic-week.json');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
};

export function loadStarterSheet() {
  return parseLifeSheet(fs.readFileSync(FIXTURE_PATH, 'utf8'));
}

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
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

export function createAppServer() {
  let sheet = loadStarterSheet();

  return http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');

    if (req.method === 'GET' && url.pathname === '/api/sheet') {
      return sendJson(res, 200, {
        sheet,
        analytics: buildAnalytics(sheet),
      });
    }

    if (req.method === 'POST' && url.pathname === '/api/habit/toggle') {
      try {
        const body = await readBody(req);
        toggleHabitDay(sheet, body.habitId, body.day);
        return sendJson(res, 200, { sheet, analytics: buildAnalytics(sheet) });
      } catch (err) {
        return sendJson(res, 400, { error: err.message });
      }
    }

    if (req.method === 'POST' && url.pathname === '/api/quest/toggle') {
      const body = await readBody(req);
      const quest = sheet.quests.find((q) => q.id === body.questId);
      if (!quest) return sendJson(res, 404, { error: 'Quest not found' });
      quest.completed = !quest.completed;
      return sendJson(res, 200, { sheet, analytics: buildAnalytics(sheet) });
    }

    if (req.method === 'POST' && url.pathname === '/api/ledger/entry') {
      try {
        const entry = await readBody(req);
        validateEntry(entry);
        sheet.ledger.push(entry);
        return sendJson(res, 200, { sheet, analytics: buildAnalytics(sheet) });
      } catch (err) {
        return sendJson(res, 400, { error: err.message });
      }
    }

    if (req.method === 'POST' && url.pathname === '/api/reset') {
      sheet = loadStarterSheet();
      return sendJson(res, 200, { sheet, analytics: buildAnalytics(sheet) });
    }

    const cleanPath = url.pathname === '/' ? '/index.html' : url.pathname;
    const resolved = path.resolve(ROOT_DIR, `.${cleanPath}`);
    if (!resolved.startsWith(ROOT_DIR)) {
      res.writeHead(403);
      return res.end('Forbidden');
    }

    // Only serve root index.html, styles.css, and js/*.js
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

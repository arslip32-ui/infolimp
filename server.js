const express = require('express'), fs = require('fs'), path = require('path');
const app = express();
app.use(express.json({ limit: '20kb' }));

const PORT = process.env.PORT || 3000;
const ADMIN_KEY = process.env.ADMIN_KEY || 'arsadmin123'; // ключ тренера для удаления
const FILE = path.join(__dirname, 'data.json');
const key = h => String(h).toLowerCase();

let DB = { students: [], awards: {} };
try { DB = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch (e) {}
const save = () => fs.writeFile(FILE, JSON.stringify(DB, null, 1), () => {});

// ---------- Прокси к Codeforces (с кэшем и паузами между запросами) ----------
const ALLOWED = new Set(['user.info', 'user.status', 'problemset.problems']);
const TTL = { 'problemset.problems': 36e5, 'user.info': 3e5, 'user.status': 3e5 };
const cache = new Map();
let chain = Promise.resolve();
const wait = ms => new Promise(r => setTimeout(r, ms));
function cfFetch(url) {
  const run = chain.then(async () => {
    const r = await fetch(url, { headers: { 'User-Agent': 'student-rating-site' } });
    const t = await r.text();
    await wait(300);
    return t;
  });
  chain = run.catch(() => {});
  return run;
}
app.get('/api/cf/:m', async (req, res) => {
  const m = req.params.m;
  if (!ALLOWED.has(m)) return res.status(400).json({ status: 'FAILED', comment: 'method not allowed' });
  const url = 'https://codeforces.com/api/' + m + '?' + new URLSearchParams(req.query);
  const c = cache.get(url);
  if (c && c.t > Date.now() - TTL[m]) return res.type('json').send(c.b);
  try {
    const b = await cfFetch(url);
    let j;
    try { j = JSON.parse(b); }
    catch (e) { return res.status(502).json({ status: 'FAILED', comment: 'Codeforces вернул не JSON (возможно, технические работы)' }); }
    if (j.status === 'OK') cache.set(url, { t: Date.now(), b });
    res.type('json').send(b);
  } catch (e) {
    res.status(502).json({ status: 'FAILED', comment: 'Не удалось связаться с Codeforces: ' + e.message });
  }
});

// ---------- Общие данные: ученики и награды ----------
const admin = (req, res, next) =>
  req.get('x-key') === ADMIN_KEY ? next() : res.status(403).json({ error: 'Неверный ключ тренера' });

app.get('/api/data', (req, res) => res.json(DB));

app.post('/api/students', (req, res) => {
  const { h, g } = req.body || {};
  if (!/^[A-Za-z0-9_.\-]{2,24}$/.test(h || '') || ![7, 8, 9, 10, 11].includes(+g))
    return res.status(400).json({ error: 'Неверные данные' });
  if (DB.students.some(s => key(s.h) === key(h))) return res.status(409).json({ error: 'Этот ученик уже в списке' });
  DB.students.push({ h, g: +g }); save(); res.json({ ok: 1 });
});
app.delete('/api/students/:h', admin, (req, res) => {
  const k = key(req.params.h);
  DB.students = DB.students.filter(s => key(s.h) !== k);
  delete DB.awards[k]; save(); res.json({ ok: 1 });
});
app.post('/api/awards', (req, res) => {
  const { h, t, d } = req.body || {};
  const k = key(h || '');
  if (!DB.students.some(s => key(s.h) === k) || !t || String(t).length > 120)
    return res.status(400).json({ error: 'Неверные данные' });
  (DB.awards[k] = DB.awards[k] || []).push({ t: String(t), d: String(d || '').slice(0, 10) });
  save(); res.json({ ok: 1 });
});
app.delete('/api/awards/:h/:i', admin, (req, res) => {
  const l = DB.awards[key(req.params.h)];
  if (l) l.splice(+req.params.i, 1);
  save(); res.json({ ok: 1 });
});

app.use(express.static(path.join(__dirname, 'public')));
app.listen(PORT, () => console.log('Сайт запущен: http://localhost:' + PORT));

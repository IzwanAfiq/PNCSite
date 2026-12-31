const crypto = require('crypto');
const { put, list, del } = require('@vercel/blob');
const cell = require('../lib/cell');
// Admin login comes from Vercel environment variables, never from the code.
const AUTH = { user: process.env.ADMIN_USER, salt: process.env.ADMIN_SALT, hash: process.env.ADMIN_HASH };

// Slows down password guessing: 5 wrong tries per address locks it for 15 minutes.
// Held in memory, so each server instance counts on its own.
const fails = new Map();
const LOCK_MS = 15 * 60 * 1000;
const tries = (ip) => {
  const f = fails.get(ip);
  return f && Date.now() - f.at < LOCK_MS ? f.n : 0;
};

const ok = (user, pass) => {
  if (!AUTH.salt || !AUTH.hash) return false;
  const h = crypto.scryptSync(String(pass || '').slice(0, 200), AUTH.salt, 32);
  return crypto.timingSafeEqual(h, Buffer.from(AUTH.hash, 'hex')) && user === AUTH.user;
};
// Each save is a new file, so a cached older copy is never read back.
const versions = async () =>
  (await list({ prefix: 'site/' })).blobs.sort((a, b) => a.pathname.localeCompare(b.pathname));
// Saved edits replace the site's starting content, so an app added in code must also be added
// to older saves. Each save carries the rev it was made at, and only apps newer than that are
// added, so one deleted in Admin stays deleted. To add an app, append it with the next rev.
const ADDED = [
  [1, 'TempestBot Sumo Arena', 'https://tempestbot-sumoauto.vercel.app', 'game-tempest.webp',
    'Bina robot sumo 1KG, aturcara dengan blok kod dan lawan AI.',
    'Build a 1KG sumo robot, program it with code blocks and fight an AI rival.'],
  [2, 'PNC Robot Battle', 'https://pnc-robot-battle.vercel.app', 'game-battle.webp',
    'Tolak robot atau menara lawan keluar gelanggang.',
    'Push the rival robot or its tower out of the ring.'],
  [2, 'PNC Water Rocket Challenge', 'https://pnc-water-rocket.vercel.app', 'game-rocket.webp',
    'Bina roket botol, isi air, pam udara dan lancarkan ke sasaran.',
    'Build a bottle rocket, add water, pump air and launch it at a target.'],
  [2, 'PNC Bridge Building Challenge', 'https://pnc-bridge-challenge.vercel.app', 'game-bridge.webp',
    'Bina jambatan lidi sate dan uji berapa berat yang mampu ditanggung.',
    'Build a satay stick bridge and test how much weight it can hold.'],
];
const POSTER = {
  photo: 'pencapaian-2026.webp',
  name: { ms: 'Kejayaan Robotik 2026', en: 'Robotics Achievements 2026' },
  d: {
    ms: 'Johan, naib johan dan tempat ketiga bersama robot Chelot, Badak dan Bilis Evo.',
    en: 'First, second and third places with the Chelot, Badak and Bilis Evo robots.',
  },
};
const POSTER_REV = 3;
const REV = Math.max(POSTER_REV, ...ADDED.map(([rev]) => rev));
const upgrade = (d) => {
  if (!d) return d;
  if ((d.rev || 0) < POSTER_REV && !d.achievements?.some((a) => a.photo === POSTER.photo)) {
    d.achievements = [...(d.achievements || []), POSTER];
  }
  if (Array.isArray(d.apps)) for (const [rev, name, url, photo, ms, en] of ADDED) {
    if ((d.rev || 0) >= rev || d.apps.some((a) => a.url.replace(/\/+$/, '') === url)) continue;
    const soon = d.apps.findIndex((a) => !a.url);
    d.apps.splice(soon < 0 ? d.apps.length : soon, 0, { name, url, photo, d: { ms, en } });
  }
  d.rev = REV;
  return d;
};
// The 'latest' cell names the newest save, so a page load does not have to list the files:
// listing uses the free plan's small monthly allowance, which the visitor counter also needs.
const load = async () => {
  const c = await cell.read('latest');
  let url = /^\d+$/.test(c?.value) ? new URL(`/site/${c.value}.json`, c.url).href : '';
  if (!url) {
    const last = (await versions()).pop();
    if (!last) return null;
    url = last.url;
    // First load since the cell was added. If it was created meanwhile, that one is kept.
    const id = /^site\/(\d+)\.json$/.exec(last.pathname)?.[1];
    if (id && !c) await cell.write('latest', id, null).catch(() => {});
  }
  const r = await fetch(url);
  if (!r.ok) throw new Error('Saved content: HTTP ' + r.status);
  return upgrade(await r.json());
};

const str = (x, n = 300) => String(x ?? '').slice(0, n);
const two = (o) => ({ ms: str(o?.ms, 1000), en: str(o?.en, 1000) });
// Only photos uploaded here, or files shipped with the site.
const pic = (u) =>
  /^https:\/\/[\w-]+\.public\.blob\.vercel-storage\.com\//.test(u) || /^[\w-]+\.(jpg|webp)$/.test(u) ? u : '';
const clean = (d) => ({
  // The rev the editor's page was loaded with: a page left open since before an addition sends
  // an older one, so the addition is put back instead of being lost.
  rev: Math.min(REV, Number(d.rev) || 0),
  contact: {
    whatsapp: str(d.contact.whatsapp).replace(/\D/g, ''),
    address: str(d.contact.address), social: /^https:\/\//.test(d.contact.social) ? str(d.contact.social) : '',
  },
  hero: {
    ms: { h1: str(d.hero.ms.h1), sub: str(d.hero.ms.sub) },
    en: { h1: str(d.hero.en.h1), sub: str(d.hero.en.sub) },
  },
  apps: Array.isArray(d.apps) ? d.apps.slice(0, 30).map((a) => ({
    name: str(a.name, 100), d: two(a.d), url: /^https:\/\//.test(a.url) ? str(a.url) : '', photo: pic(a.photo),
  })) : undefined,
  achievements: Array.isArray(d.achievements) ? d.achievements.slice(0, 100).map((a) => ({
    name: two(a.name), d: two(a.d), photo: pic(a.photo),
  })) : undefined,
  workshops: Array.isArray(d.workshops) ? d.workshops.slice(0, 50).map((w) => ({
    name: two(w.name), d: two(w.d), photo: pic(w.photo), url: /^https:\/\//.test(w.url) ? str(w.url) : '',
  })) : undefined,
  products: d.products.slice(0, 50).map((p) => ({
    name: two(p.name), d: two(p.d), per: p.per ? two(p.per) : undefined,
    price: Math.max(0, Number(p.price) || 0),
    photo: pic(p.photo),
  })),
});

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    if (req.method === 'GET') return res.status(200).json({ data: await load() });
    if (req.method !== 'POST') return res.status(405).json({ error: 'Not allowed' });
    const { user, pass, action, data, image } = req.body || {};
    const ip = String(req.headers['x-real-ip'] || req.headers['x-forwarded-for'] || '').split(',')[0];
    if (tries(ip) >= 5) return res.status(429).json({ error: 'Too many wrong tries. Wait 15 minutes.' });
    if (!ok(user, pass)) {
      fails.set(ip, { n: tries(ip) + 1, at: Date.now() });
      await new Promise((r) => setTimeout(r, 1500));
      return res.status(401).json({ error: 'Wrong username or password' });
    }
    fails.delete(ip);
    if (action === 'login') return res.status(200).json({ data: await load() });
    if (action === 'photo') {
      const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(image || '');
      if (!m) return res.status(400).json({ error: 'Invalid image' });
      const { url } = await put('photos/p.jpg', Buffer.from(m[1], 'base64'),
        { access: 'public', contentType: 'image/jpeg', addRandomSuffix: true });
      return res.status(200).json({ url });
    }
    if (action === 'save') {
      const next = upgrade(clean(data));
      const id = String(Date.now());
      await put(`site/${id}.json`, JSON.stringify(next),
        { access: 'public', contentType: 'application/json', addRandomSuffix: false });
      await cell.write('latest', id);
      const old = (await versions()).slice(0, -10).map((b) => b.url);
      if (old.length) await del(old);
      return res.status(200).json({ data: next });
    }
    return res.status(400).json({ error: 'Unknown action' });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: 'Server error, please try again' });
  }
};

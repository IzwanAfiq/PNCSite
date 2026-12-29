// Temporary, preview only: runs the counter against real storage.
const v = require('./visit'), { read, write } = require('../lib/cell');
const post = () => new Promise((r) => v({ method: 'POST' }, { setHeader() {}, status(s) { this.s = s; return this; }, json(j) { r([this.s, j]); } }));
module.exports = async (req, res) => {
  if (process.env.VERCEL_ENV === 'production') return res.status(404).end();
  try {
    const before = await read('visits');
    const seq = [await post(), await post()];
    const par = await Promise.all([post(), post(), post()]);
    const after = await read('visits');
    await write('t', '111'); await write('t', '222'); const t = await read('t');
    let dup = 'allowed'; try { await write('t', '333', null); } catch (e) { dup = e.message; }
    res.status(200).json({ before, seq, par, after, t, dup });
  } catch (e) { res.status(500).json({ e: String(e) }); }
};

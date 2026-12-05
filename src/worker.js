import { runSimulation } from './simulate.js?v=6';
import { analyzeTeam } from './analysis.js?v=6';

let season = null;
let last = null; // { raw, result, picks } from the latest run

self.onmessage = async (e) => {
  const { id, opts, analyze } = e.data;
  try {
    if (!season) season = await (await fetch(new URL('../data/season.json', import.meta.url))).json();
    if (analyze !== undefined) {
      if (!last) throw new Error('No simulation yet');
      self.postMessage({ id, analysis: analyzeTeam(season, last.raw, last.result, last.picks, analyze) });
      return;
    }
    const t0 = performance.now();
    const result = runSimulation(season, opts);
    const raw = result._raw; delete result._raw;
    last = { raw, result, picks: opts.picks || {} };
    result.ms = performance.now() - t0;
    self.postMessage({ id, result });
  } catch (err) {
    self.postMessage({ id, error: String(err && err.stack || err) });
  }
};

import { runSimulation } from './simulate.js?v=5';

let season = null;
self.onmessage = async (e) => {
  const { id, opts } = e.data;
  try {
    if (!season) season = await (await fetch(new URL('../data/season.json', import.meta.url))).json();
    const t0 = performance.now();
    const result = runSimulation(season, opts);
    result.ms = performance.now() - t0;
    self.postMessage({ id, result });
  } catch (err) {
    self.postMessage({ id, error: String(err && err.stack || err) });
  }
};

import WebSocket from 'ws';
import assert from 'node:assert/strict';
const port = process.env.MOBILE_CDP_PORT || 9237;
const base = process.env.MOBILE_BASE_URL || 'http://127.0.0.1:3001';
const target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json();
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise(resolve => ws.once('open', resolve));
let id = 0;
const pending = new Map();
ws.on('message', bytes => { const m = JSON.parse(bytes); if (m.id) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); } });
const call = (method, params = {}) => new Promise((resolve, reject) => { const key = ++id; pending.set(key, { resolve, reject }); ws.send(JSON.stringify({ id: key, method, params })); });
const evaluate = async expression => { const r = await call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
try {
  await call('Page.enable');
  await call('Emulation.setDeviceMetricsOverride', { width: 320, height: 740, deviceScaleFactor: 1, mobile: true });
  await call('Page.navigate', { url: base + '/#assistant' });
  await new Promise(resolve => setTimeout(resolve, 2500));
  const result = await evaluate(`(async () => {
    const { executeExtraTool } = await import('/js/lib/assistant/extra-tools.js');
    const { Position } = await import('/js/lib/chess/engine.js');
    const reading = { orientation: 'black-bottom', turn_known: true, uncertain_squares: [], castling_known: false, en_passant_known: false };
    const results = [];
    for (const fen of ['7k/8/5KQ1/8/8/8/8/8 w - - 0 1', '8/8/8/8/8/5kq1/8/7K b - - 0 1']) {
      const result = await executeExtraTool('chess_analyze', { fen, depth: 'fast', image_position: reading }, { hasImage: true });
      const pos = new Position(fen);
      const legalBest = !!pos.fromSan(result.bestMoveUci);
      let legalPV = true;
      for (const san of result.principalVariation) { const move = pos.fromSan(san); if (!move) { legalPV = false; break; } pos.make(move); }
      results.push({ engine: result.engine, mate: result.mate, bestMove: result.bestMove, legalBest, legalPV });
      window.chessTestResult = result;
    }
    const judged = await executeExtraTool('chess_analyze', { fen: '7k/8/5KQ1/8/8/8/8/8 w - - 0 1', depth: 'fast', move_to_judge: 'Qg7#' });
    const OriginalWorker = window.Worker;
    let fallback;
    try {
      window.Worker = class { constructor(url, options) { if (String(url).includes('stockfish')) throw new Error('Test engine load failure'); return new OriginalWorker(url, options); } };
      fallback = await executeExtraTool('chess_analyze', { fen: '7k/8/5KQ1/8/8/8/8/8 w - - 0 1', depth: 'fast' });
    } finally { window.Worker = OriginalWorker; }
    const { renderChess } = await import('/js/lib/assistant/renderers.js');
    const host = document.createElement('div'); host.style.cssText = 'width:100%;max-width:100%;padding:8px;box-sizing:border-box'; document.body.replaceChildren(host);
    renderChess(window.chessTestResult, host);
    const details = host.querySelector('details');
    if (!details) throw new Error('Chess card did not render: ' + JSON.stringify({ result: window.chessTestResult, html: host.innerHTML.slice(0, 1200) }));
    details.open = true;
    return { results, judgement: judged.judgement.verdict, reviewEngine: judged.judgement.engine, fallbackEngine: fallback.engine, fallbackWarning: fallback.engineWarning, boardSquares: host.querySelectorAll('.astc-sq').length, assumptions: host.textContent.includes('Castling rights are unknown'), overflow: document.documentElement.scrollWidth > innerWidth + 1 };
  })()`);
  for (const [index, r] of result.results.entries()) {
    assert.equal(r.engine, 'Stockfish 19'); assert.ok(r.legalBest && r.legalPV);
    assert.equal(r.mate, index === 0 ? 1 : -1);
  }
  assert.equal(result.boardSquares, 64); assert.equal(result.assumptions, true); assert.equal(result.overflow, false);
  assert.equal(result.judgement, 'best move'); assert.equal(result.reviewEngine, 'Stockfish 19');
  assert.equal(result.fallbackEngine, 'Toolbox fallback engine'); assert.ok(result.fallbackWarning);
  console.log(JSON.stringify(result));
} finally { ws.close(); await fetch(`http://127.0.0.1:${port}/json/close/${target.id}`); }

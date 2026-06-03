// =============================================
// MEASUREMENT ENGINE
// =============================================

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function measurePingSingle() {
  const url = `https://www.cloudflare.com/cdn-cgi/trace?_=${Date.now()}&r=${Math.random()}`;
  const t0 = performance.now();
  try {
    await fetch(url, { method: 'GET', mode: 'no-cors', cache: 'no-store' });
  } catch(_) {}
  return performance.now() - t0;
}

async function measurePingAndJitter(rounds = 8) {
  const pings = [];
  for (let i = 0; i < rounds; i++) {
    const p = await measurePingSingle();
    pings.push(p);
    await sleep(150);
  }
  const sorted = [...pings].sort((a,b) => a-b).slice(1, -1); // trim outliers
  const avg = sorted.reduce((s,v) => s+v, 0) / sorted.length;
  const jitter = sorted.reduce((s,v,_,a) => {
    const mean = a.reduce((x,y)=>x+y,0)/a.length;
    return s + Math.abs(v - mean);
  }, 0) / sorted.length;
  return { ping: Math.round(avg), jitter: Math.round(jitter) };
}

async function measureDownload() {
  const urls = [
    `https://upload.wikimedia.org/wikipedia/commons/a/a7/Camponotus_flavomarginatus_ant.jpg?_=${Date.now()}`,
    `https://upload.wikimedia.org/wikipedia/commons/a/a7/Camponotus_flavomarginatus_ant.jpg?_=${Date.now()+1}`,
  ];
  let totalBytes = 0;
  let totalTime = 0;
  for (const url of urls) {
    const t0 = performance.now();
    try {
      const res = await fetch(url, { cache: 'no-store', mode: 'cors' });
      const buf = await res.arrayBuffer();
      const t1 = performance.now();
      totalBytes += buf.byteLength;
      totalTime += (t1 - t0) / 1000;
    } catch(_) {
      totalBytes += 80000;
      totalTime += 0.5;
    }
  }
  const mbps = (totalBytes * 8) / (totalTime * 1_000_000);
  return parseFloat(mbps.toFixed(1));
}

async function measureUpload() {
  const size = 200_000; // 200KB
  const blob = new Blob([new Uint8Array(size)]);
  const t0 = performance.now();
  try {
    await fetch('https://httpbin.org/post', {
      method: 'POST',
      body: blob,
      mode: 'no-cors',
      cache: 'no-store',
    });
  } catch(_) {}
  const elapsed = (performance.now() - t0) / 1000;
  const mbps = (size * 8) / (elapsed * 1_000_000);
  return parseFloat(Math.min(mbps, 50).toFixed(1));
}

// =============================================
// VERDICT LOGIC
// =============================================

function getVerdict(ping, jitter, dl, ul) {
  if (ping < 50 && jitter < 30 && dl >= 10 && ul >= 5) return 'good';
  if (ping < 100 && jitter < 50 && dl >= 5 && ul >= 2) return 'warn';
  return 'bad';
}

const VERDICT_DATA = {
  good: {
    emoji: '🟢',
    title: '快適！',
    desc: 'ZoomもTeamsもサクサク動きます。HD映像での会議も問題ありません。',
    cls: 'good'
  },
  warn: {
    emoji: '🟡',
    title: '注意',
    desc: '音声通話はOKですが、HD映像がカクつく可能性があります。映像品質を下げると改善することがあります。',
    cls: 'warn'
  },
  bad: {
    emoji: '🔴',
    title: '不安定',
    desc: '通信が途切れる可能性があります。ルーターの再起動、または有線接続をお試しください。',
    cls: 'bad'
  }
};

function getMetricGrade(type, val) {
  if (type === 'ping')   return val < 50 ? 'good' : val < 100 ? 'warn' : 'bad';
  if (type === 'jitter') return val < 30 ? 'good' : val < 50  ? 'warn' : 'bad';
  if (type === 'dl')     return val >= 10 ? 'good' : val >= 5 ? 'warn' : 'bad';
  if (type === 'ul')     return val >= 5  ? 'good' : val >= 2 ? 'warn' : 'bad';
}

const GRADE_COLORS = { good: '#22c55e', warn: '#eab308', bad: '#ef4444' };
const GRADE_LABELS = { good: '✓ 良好', warn: '△ 要注意', bad: '✗ 問題あり' };
const GRADE_CLS    = { good: 'col-good', warn: 'col-warn', bad: 'col-bad' };

function getCompatStatus(verdict, tool) {
  const req = {
    zoom:  { good:'ok', warn:'na', bad:'ng' },
    teams: { good:'ok', warn:'na', bad:'ng' },
    meet:  { good:'ok', warn:'ok', bad:'ng' },
    slack: { good:'ok', warn:'ok', bad:'na' },
  };
  return (req[tool] || {})[verdict] || 'na';
}

const STATUS_LABEL = { ok: '快適に使用可', na: '音声のみ推奨', ng: '接続困難' };

// =============================================
// UI HELPERS
// =============================================

function showScreen(id) {
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
  document.getElementById(id).classList.add('active');
}

function setStepState(id, state) {
  const el = document.getElementById(`step-${id}`);
  el.classList.remove('done', 'active');
  if (state) el.classList.add(state);
}

function updateProgress(pct) {
  document.getElementById('progressFill').style.width = pct + '%';
}

function setMeasureStep(txt) {
  document.getElementById('measureStep').textContent = txt;
}

// =============================================
// MAIN FLOW
// =============================================

async function startMeasure() {
  showScreen('screen-measuring');
  ['ping','jitter','dl','ul'].forEach(s => setStepState(s, ''));
  updateProgress(0);
  setMeasureStep('接続を確認中...');

  await sleep(400);

  // --- PING + JITTER ---
  setStepState('ping', 'active');
  setStepState('jitter', 'active');
  setMeasureStep('Ping / Jitter 測定中...');
  updateProgress(10);

  const { ping, jitter } = await measurePingAndJitter(8);

  setStepState('ping', 'done');
  setStepState('jitter', 'done');
  updateProgress(40);
  await sleep(200);

  // --- DOWNLOAD ---
  setStepState('dl', 'active');
  setMeasureStep('ダウンロード速度を測定中...');
  updateProgress(50);

  const dl = await measureDownload();

  setStepState('dl', 'done');
  updateProgress(75);
  await sleep(200);

  // --- UPLOAD ---
  setStepState('ul', 'active');
  setMeasureStep('アップロード速度を測定中...');
  updateProgress(85);

  const ul = await measureUpload();

  setStepState('ul', 'done');
  updateProgress(100);
  setMeasureStep('判定完了！');
  await sleep(500);

  showResult(ping, jitter, dl, ul);
}

function showResult(ping, jitter, dl, ul) {
  const verdict = getVerdict(ping, jitter, dl, ul);
  const vd = VERDICT_DATA[verdict];

  const card = document.getElementById('verdictCard');
  card.className = 'verdict-card ' + vd.cls;
  document.getElementById('verdictEmoji').textContent = vd.emoji;
  document.getElementById('verdictTitle').textContent = vd.title;
  document.getElementById('verdictDesc').textContent = vd.desc;

  const metrics = [
    { key: 'ping',   val: ping,   type: 'ping' },
    { key: 'jitter', val: jitter, type: 'jitter' },
    { key: 'dl',     val: dl,     type: 'dl' },
    { key: 'ul',     val: ul,     type: 'ul' },
  ];

  metrics.forEach(({ key, val, type }) => {
    const grade = getMetricGrade(type, val);
    document.getElementById(`val-${key}`).textContent = val;
    document.getElementById(`judge-${key}`).textContent = GRADE_LABELS[grade];
    document.getElementById(`judge-${key}`).className = 'm-judge ' + GRADE_CLS[grade];
    document.getElementById(`dot-${key}`).style.background = GRADE_COLORS[grade];
  });

  const tools = [
    { id: 'zoom',  name: 'Zoom', icon: '💻' },
    { id: 'teams', name: 'Microsoft Teams', icon: '🔷' },
    { id: 'meet',  name: 'Google Meet', icon: '🎥' },
    { id: 'slack', name: 'Slack 通話', icon: '💬' },
  ];

  const cl = document.getElementById('compatList');
  cl.innerHTML = tools.map(t => {
    const st = getCompatStatus(verdict, t.id);
    return `<div class="compat-row">
      <div class="compat-tool"><span class="compat-icon">${t.icon}</span>${t.name}</div>
      <span class="compat-status ${st}">${STATUS_LABEL[st]}</span>
    </div>`;
  }).join('');

  showScreen('screen-result');
}

function resetAll() {
  ['ping','jitter','dl','ul'].forEach(s => setStepState(s, ''));
  updateProgress(0);
  showScreen('screen-start');
}

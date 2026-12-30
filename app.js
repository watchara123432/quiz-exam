/* คลังข้อสอบของฉัน — Quiz Engine v3.9
   - โหลดข้อสอบแยกตามวิชา (ไฟล์ย่อย) แทนการโหลดทั้งคลังทีเดียว
   - เลือก "ชุดข้อสอบ" เพื่อทำทั้งชุดเรียงตามเลขข้อจริง ไม่สุ่ม
   - รองรับข้อที่เฉลยทางการรับหลายคำตอบ (acceptedIndexes)
*/
(() => {
'use strict';

const IDX = window.EXAM_INDEX || { version: '0', subjects: [] };
const VER = IDX.version;

/* ── คลังข้อสอบที่โหลดมาแล้ว (วิชา -> หัวข้อ -> ข้อสอบ) ─────────────────── */
const bank = Object.create(null);
window.__bankPart = (subject, topics) => { bank[subject] = topics; };

const $ = id => document.getElementById(id);
const els = {
  setup: $('setup'), quiz: $('quiz'), results: $('results'),
  subject: $('subject'), topic: $('topic'), source: $('source'),
  set: $('set'), count: $('count'), countField: $('countField'),
  topicField: $('topicField'), availability: $('availability'),
  answers: $('answers'), feedback: $('feedback'),
  context: $('sharedContext'), image: $('questionImage'), start: $('start'),
};

let questions = [], answers = [], index = 0, mode = 'study', locked = [], sequential = false;

/* ── ตัวช่วยทั่วไป ───────────────────────────────────────────────────────── */
const escapeHtml = v => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;')
  .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
/* สัญลักษณ์คณิตศาสตร์ (v3.27) ซ้อนกันได้: ⟦f|เศษ|ส่วน⟧ ⟦r|อันดับราก|ค่า⟧ ⟦^|เลขชี้กำลัง⟧ ⟦o|AB⟧ = เส้นขีดบน ⟦h|E⟧ = มุม ⟦d|7⟧ = จุดเลขซ้ำ */
const MATH = {
  f: (a, b) => `<span class="frac"><span>${a}</span><span>${b}</span></span>`,
  r: (n, x) => `<span class="root">${n ? `<sup>${n}</sup>` : ''}√<span>${x}</span></span>`,
  '^': x => `<sup class="pow">${x}</sup>`,
  o: x => `<span class="over">${x}</span>`,
  h: x => `<span class="hat">${x}</span>`,
  d: x => `<span class="dot">${x}</span>`,
};
const mathHtml = s => {
  const re = /⟦([fr^ohd])\|([^⟦⟧]*)⟧/g;
  for (let n = 0; n < 9 && s.includes('⟦'); n++) s = s.replace(re, (_, k, x) => MATH[k](...x.split('|')));
  return s;
};
const fmt = v => mathHtml(escapeHtml(v)).replace(/\n/g, '<br>')
  .replace(/\((\d+,\d{1,2})\/(\d+,\d{1,2})\)/g, '(<span class="frac"><span>$1</span><span>$2</span></span>)')
  .replace(/(\d+(?:,\d{3})*(?:\.\d+)?)\s*\/\s*(\d+(?:,\d{3})*(?:\.\d+)?)/g,
           '<span class="frac"><span>$1</span><span>$2</span></span>');
const normalize = v => String(v ?? '').replaceAll(',', '').trim().toLowerCase();
const meta = () => IDX.subjects.find(s => s.name === els.subject.value) || null;

function shuffle(a) {
  a = [...a];
  for (let i = a.length - 1; i; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

/* เรียงตามเลขข้อจริงในกระดาษ (รองรับข้อย่อย a/b/c) */
function bySheetOrder(a, b) {
  const A = [typeof a.originalNo === 'number' ? a.originalNo : 1e6, String(a.subPart || ''), String(a.id || '')];
  const B = [typeof b.originalNo === 'number' ? b.originalNo : 1e6, String(b.subPart || ''), String(b.id || '')];
  for (let i = 0; i < 3; i++) { if (A[i] < B[i]) return -1; if (A[i] > B[i]) return 1; }
  return 0;
}

/* ── โหลดไฟล์ข้อสอบของวิชาแบบ on-demand ────────────────────────────────── */
const pending = Object.create(null);
function loadSubject(name) {
  if (bank[name]) return Promise.resolve();
  if (pending[name]) return pending[name];
  const m = IDX.subjects.find(s => s.name === name);
  if (!m) return Promise.reject(new Error('ไม่พบวิชานี้ในคลัง'));
  pending[name] = new Promise((resolve, reject) => {
    const el = document.createElement('script');
    el.src = `bank/${m.file}?v=${encodeURIComponent(VER)}`;   // ?v= กันเบราว์เซอร์ค้างไฟล์เก่า
    el.onload = () => bank[name] ? resolve() : reject(new Error('ไฟล์ข้อสอบผิดรูปแบบ'));
    el.onerror = () => reject(new Error('โหลดไฟล์ข้อสอบไม่สำเร็จ'));
    document.head.appendChild(el);
  });
  pending[name].catch(() => { delete pending[name]; });
  return pending[name];
}

const flatten = name => Object.entries(bank[name] || {})
  .flatMap(([topic, qs]) => qs.map(q => ({ ...q, _topic: topic, _subject: name })));

/* ── ที่มาข้อสอบ ────────────────────────────────────────────────────────── */
const SRC_LABEL = {
  samsen_normal: 'สามเสนห้องปกติ', samsen_special: 'สามเสนห้องพิเศษ',
  tedet: 'TEDET', teset: 'TESET', svch: 'สวช. รอบจังหวัด', svch_nat: 'สวช. รอบประเทศ', onet: 'O-NET',
  pretest_school: 'Pre-test โรงเรียนอื่น',
  pre_bodindecha: 'บดินทรเดชา', pre_satri: 'สตรีวิทยา',
  pre_suankularb: 'สวนกุหลาบวิทยาลัย', pre_horwang: 'หอวัง',
  gk_current: 'ความรู้ทั่วไป/ข่าวปัจจุบัน', pre_triamudom: 'เตรียมอุดมศึกษา',
  pre_satitpathumwan: 'สาธิตปทุมวัน',
  pre_hard500: '500 ข้อยาก',
};
/* แยก Pre-test โรงเรียนอื่นเป็นรายโรงเรียน ตาม sourceName */
const SCHOOL_KEY = {
  'บดินทร': 'pre_bodindecha', 'สตรีวิทยา': 'pre_satri',
  'สวนกุหลาบ': 'pre_suankularb', 'หอวัง': 'pre_horwang', 'เตรียมอุดม': 'pre_triamudom',
  'สาธิตปทุมวัน': 'pre_satitpathumwan',
};
function schoolKey(q) {
  const n = q.sourceName || '';
  for (const [k, v] of Object.entries(SCHOOL_KEY)) if (n.includes(k)) return v;
  return 'pretest_school';
}
function sourceCategory(q) {
  const text = [typeof q.source === 'string' ? q.source : JSON.stringify(q.source || {}),
                q.sourceName, q.examSet, q.examSetCode].filter(Boolean).join(' ').toLowerCase();
  if (text.includes('hard500')) return 'pre_hard500';
  if (text.includes('gk-current')) return 'gk_current';
  if (text.includes('pretest_school')) return schoolKey(q);
  if (text.includes('o-net') || text.includes('onet') || text.includes('โอเน็ต')) return 'onet';
  if (text.includes('svchn-') || text.includes('รอบประเทศ')) return 'svch_nat';
  if (text.includes('svch-') || text.includes('สวช')) return 'svch';
  if (text.includes('teset')) return 'teset';
  if (text.includes('tedet')) return 'tedet';
  if (text.includes('samsen') || text.includes('สามเสน')) {
    if (text.includes('พิเศษ')) return 'samsen_special';
    if (text.includes('ปกติ')) return 'samsen_normal';
  }
  return 'other';
}
function sourceYear(q) {
  const y = q.source && typeof q.source === 'object' ? q.source.year : null;
  for (const v of [q.yearBE, y, q.sourceYear, q.year, q.examYear, q.examSet, q.id,
                   typeof q.source === 'string' ? q.source : '']) {
    const m = String(v ?? '').match(/(?:25|20)\d{2}/);
    if (m) { const n = Number(m[0]); return String(n < 2400 ? n + 543 : n); }
  }
  return '';
}
function sourceLabel(q) {
  const cat = sourceCategory(q);
  const base = ((cat === 'pretest_school' || cat.startsWith('pre_')) && q.sourceName) || SRC_LABEL[cat] || q.sourceName ||
    (q.source && typeof q.source === 'object' ? q.source.examName : '') || 'แหล่งข้อสอบ';
  const year = sourceYear(q);
  return `${base}${year ? ' ' + year : ''}`;
}

/* ── หน้าเลือก (ใช้ข้อมูลจาก index.js ล้วน ๆ ไม่ต้องโหลดข้อสอบ) ─────────── */
function fillTopics() {
  const m = meta();
  els.topic.innerHTML = '<option value="">ทุกหัวข้อ</option>';
  (m ? m.topics : []).forEach(t => els.topic.add(new Option(`${t.name} (${t.ready})`, t.name)));
}
function fillSources() {
  const m = meta();
  els.source.innerHTML = '<option value="">ทั้งหมด</option>';
  (m ? m.sources : []).forEach(s => {
    if (s.ready && s.key !== 'other') els.source.add(new Option(`${SRC_LABEL[s.key] || s.label} (${s.ready})`, s.key));
  });
}
function fillSets() {
  const m = meta(), src = els.source.value, keep = els.set.value;
  els.set.innerHTML = '<option value="">— สุ่มจากทุกชุด —</option>';
  const list = (m ? m.sets : []).filter(s => !src || s.src === src);
  list.forEach(s => els.set.add(new Option(
    s.max ? `${s.label} · ${s.n} จาก ${s.max} ข้อ` : `${s.label} · ${s.n} ข้อ`, s.id)));
  if (list.some(s => s.id === keep)) els.set.value = keep;
  els.set.disabled = !list.length;
  if (!list.length) els.set.options[0].textContent = '— ยังไม่ได้แยกเป็นชุด (สุ่มรวม) —';
}
function updateAvailability() {
  const m = meta();
  sequential = !!els.set.value;
  els.countField.classList.toggle('hidden', sequential);
  els.topicField.classList.toggle('hidden', sequential);

  let n = 0, note = '';
  if (!m) { n = 0; }
  else if (sequential) {
    const s = m.sets.find(x => x.id === els.set.value);
    n = s ? s.n : 0;
    note = s && s.max
      ? `จะทำ ${n} ข้อ เรียงตามเลขข้อจริงในกระดาษ ไม่สุ่ม — ชุดนี้เก็บมาได้ไม่ครบ (กระดาษจริงมี ${s.max} ข้อ) เลขข้อจะข้ามบ้าง`
      : `จะทำทั้งชุด ${n} ข้อ เรียงตามเลขข้อจริงในกระดาษ ไม่สุ่ม`;
  } else {
    const src = els.source.value, tp = els.topic.value;
    n = m.topics.filter(t => !tp || t.name === tp)
      .reduce((sum, t) => sum + (src ? (t.bySrc[src] || 0) : t.ready), 0);
    note = `มีข้อสอบพร้อมใช้ตรงเงื่อนไข ${n.toLocaleString()} ข้อ`;
    els.count.max = Math.max(1, n);
  }
  els.availability.textContent = note;
  els.start.disabled = n === 0;
}
function updateSubject(prefetch) {
  fillTopics(); fillSources(); fillSets(); updateAvailability();
  // โหลดล่วงหน้าเฉพาะตอนผู้ใช้เลือกวิชาเอง — เปิดหน้าแรกจะได้ไม่ดึงไฟล์ใหญ่โดยไม่จำเป็น
  if (prefetch) loadSubject(els.subject.value).catch(() => {});
}

/* ── เริ่มทำข้อสอบ ───────────────────────────────────────────────────────── */
async function start() {
  const m = meta(); if (!m) return;
  mode = document.querySelector('input[name=mode]:checked').value;

  const label = els.start.innerHTML;
  els.start.disabled = true; els.start.textContent = 'กำลังโหลดข้อสอบ…';
  try { await loadSubject(m.name); }
  catch (e) {
    els.start.innerHTML = label; els.start.disabled = false;
    return alert('โหลดข้อสอบไม่สำเร็จ: ' + e.message);
  }
  els.start.innerHTML = label; els.start.disabled = false;

  const all = flatten(m.name);
  if (sequential) {
    questions = all.filter(q => q.examSet === els.set.value).sort(bySheetOrder);
  } else {
    const pool = all.filter(q => q.contentStatus === 'ready'
      && (!els.topic.value || q._topic === els.topic.value)
      && (!els.source.value || sourceCategory(q) === els.source.value));
    const n = Math.min(Math.max(1, +els.count.value || 50), pool.length);
    questions = shuffle(pool).slice(0, n);
  }
  if (!questions.length) return alert('ไม่พบข้อสอบตามเงื่อนไข');

  answers = Array(questions.length).fill(null);
  locked = Array(questions.length).fill(false);
  index = 0;
  els.setup.classList.add('hidden');
  els.results.classList.add('hidden');
  els.quiz.classList.remove('hidden');
  render();
  window.scrollTo(0, 0);
}

/* ── การตรวจคำตอบ ───────────────────────────────────────────────────────── */
const accepted = q => Array.isArray(q.acceptedIndexes) && q.acceptedIndexes.length
  ? q.acceptedIndexes : [q.answerIndex];

function correct(q, a) {
  if (q.format === 'mc') return accepted(q).includes(a);
  if (q.format === 'multi_select_grid') {
    const x = [...(a || [])].sort(), y = [...(q.correctCodes || [])].sort();
    return JSON.stringify(x) === JSON.stringify(y);
  }
  return (q.acceptedAnswers || [q.answer]).some(v => normalize(a) === normalize(v));
}
function answerText(q, a) {
  if (a === null || a === '' || (Array.isArray(a) && !a.length)) return 'ไม่ได้ตอบ';
  if (q.format === 'mc') return q.choices[a];
  if (q.format === 'multi_select_grid') return a.join(', ');
  return a;
}
function correctText(q) {
  if (q.format === 'mc') {
    const acc = accepted(q);
    if (acc.length > 1) return acc.map(i => `ข้อ ${i + 1} ${q.choices[i]}`).join('  ·  ');
    return q.choices[q.answerIndex];
  }
  if (q.format === 'multi_select_grid') return (q.correctCodes || []).join(', ');
  return q.answer;
}

/* ── แสดงข้อสอบ ─────────────────────────────────────────────────────────── */
function render() {
  const q = questions[index];
  $('counter').textContent = `ข้อ ${index + 1} / ${questions.length}`;
  $('progressText').textContent = (sequential ? 'ทำทั้งชุด · ' : '') + (mode === 'study' ? 'โหมดเรียนรู้' : 'โหมดสอบ');
  $('barFill').style.width = `${(index + 1) / questions.length * 100}%`;
  $('sourceTag').textContent = sourceLabel(q);
  $('topicTag').textContent = q._topic;
  $('modeTag').textContent = mode === 'study' ? '💡 Study' : '📝 Exam';

  const noTag = $('noTag');
  const showNo = sequential && typeof q.originalNo === 'number';
  noTag.classList.toggle('hidden', !showNo);
  if (showNo) noTag.textContent = `ข้อ ${q.originalNo}${q.subPart || ''} ในกระดาษจริง`;

  els.context.classList.toggle('hidden', !q.sharedContext);
  els.context.innerHTML = q.sharedContext ? fmt(q.sharedContext) : '';
  els.image.classList.toggle('hidden', !q.image);
  if (q.image) els.image.src = q.image;
  $('questionText').innerHTML = fmt(q.question);
  els.answers.innerHTML = '';
  els.feedback.className = 'feedback hidden';

  if (q.format === 'mc') {
    const acc = accepted(q);
    q.choices.forEach((c, i) => {
      const b = document.createElement('button');
      b.className = 'choice';
      b.innerHTML = `<span class="letter">${i + 1}</span><span>${fmt(c)}</span>`;
      if (answers[index] === i) b.classList.add('selected');
      if (mode === 'study' && locked[index]) {
        if (acc.includes(i)) b.classList.add('correct');
        else if (answers[index] === i) b.classList.add('wrong');
      }
      b.disabled = mode === 'study' && locked[index];
      b.onclick = () => choose(i);
      els.answers.appendChild(b);
    });
  } else if (q.format === 'multi_select_grid') {
    const wrap = document.createElement('div'); wrap.className = 'grid-answers';
    const sel = new Set(answers[index] || []);
    Object.entries(q.gridItems).forEach(([code, label]) => {
      const b = document.createElement('button');
      b.className = 'grid-choice';
      if (sel.has(code)) b.classList.add('selected');
      if (mode === 'study' && locked[index]) {
        if ((q.correctCodes || []).includes(code)) b.classList.add('correct');
        else if (sel.has(code)) b.classList.add('wrong');
      }
      b.disabled = mode === 'study' && locked[index];
      b.innerHTML = `<span class="grid-code">${code}</span><span>${fmt(label)}</span>`;
      b.onclick = () => toggleCode(code);
      wrap.appendChild(b);
    });
    els.answers.appendChild(wrap);
    const submit = document.createElement('button');
    submit.className = 'primary grid-submit';
    submit.textContent = mode === 'study' ? 'ตรวจคำตอบ' : 'บันทึกคำตอบ';
    submit.disabled = mode === 'study' && locked[index];
    submit.onclick = () => { answers[index] = [...sel]; if (mode === 'study') locked[index] = true; render(); };
    els.answers.appendChild(submit);
  } else {
    const row = document.createElement('div'); row.className = 'numeric-row';
    row.innerHTML = `<input aria-label="คำตอบ" placeholder="พิมพ์คำตอบ" value="${escapeHtml(answers[index] ?? '')}" ${mode === 'study' && locked[index] ? 'disabled' : ''}><button class="primary">${mode === 'study' ? 'ตรวจคำตอบ' : 'บันทึกคำตอบ'}</button>`;
    const input = row.querySelector('input');
    row.querySelector('button').onclick = () => { answers[index] = input.value; if (mode === 'study') locked[index] = true; render(); };
    els.answers.appendChild(row);
  }

  if (mode === 'study' && locked[index]) showFeedback();
  $('prev').disabled = index === 0;
  $('next').classList.toggle('hidden', index === questions.length - 1);
  $('finish').classList.toggle('hidden', index !== questions.length - 1 || mode !== 'exam');
  if (index === questions.length - 1 && mode === 'study') {
    $('next').classList.remove('hidden'); $('next').textContent = 'ดูผลสรุป →';
  } else $('next').textContent = 'ข้อต่อไป →';
}

function choose(i) { if (mode === 'study' && locked[index]) return; answers[index] = i; if (mode === 'study') locked[index] = true; render(); }
function toggleCode(code) {
  if (mode === 'study' && locked[index]) return;
  const s = new Set(answers[index] || []);
  s.has(code) ? s.delete(code) : s.add(code);
  answers[index] = [...s]; render();
}
function showFeedback() {
  const q = questions[index], ok = correct(q, answers[index]);
  const note = q.contentStatusNote ? `<div>หมายเหตุ: ${fmt(q.contentStatusNote)}</div>` : '';
  els.feedback.className = `feedback ${ok ? 'good' : 'bad'}`;
  els.feedback.innerHTML = `<b>${ok ? '✓ ถูกต้อง เก่งมาก!' : '✕ ยังไม่ถูกนะ'}</b>` +
    `<div>คำตอบที่ถูก: ${fmt(correctText(q))}</div>${note}` +
    `<div>${fmt(q.explanation || 'ยังไม่มีคำอธิบายเพิ่มเติม')}</div>`;
}
function go(i) { if (i >= questions.length) return finish(); index = Math.max(0, i); render(); window.scrollTo(0, 0); }

function finish() {
  els.quiz.classList.add('hidden');
  els.results.classList.remove('hidden');
  const score = questions.filter((q, i) => correct(q, answers[i])).length;
  const pct = Math.round(score / questions.length * 100);
  $('resultEmoji').textContent = pct >= 80 ? '🌟' : pct >= 60 ? '🌷' : '💗';
  $('resultTitle').textContent = pct >= 80 ? 'ยอดเยี่ยมมาก!' : pct >= 60 ? 'ทำได้ดีเลย' : 'ค่อย ๆ ฝึกไปด้วยกันนะ';
  $('resultScore').textContent = `${score} / ${questions.length}`;
  const done = answers.filter(x => x !== null && x !== '' && (!Array.isArray(x) || x.length)).length;
  $('resultNote').textContent = `คิดเป็น ${pct}% · ตอบแล้ว ${done} ข้อ`;
  window.scrollTo({ top: 0, behavior: 'smooth' });
}
function showReview() {
  const list = $('reviewList');
  list.classList.toggle('hidden');
  list.innerHTML = questions.map((q, i) => {
    const ok = correct(q, answers[i]);
    const ctx = q.sharedContext ? `<div class="shared-context">${fmt(q.sharedContext)}</div>` : '';
    const img = q.image ? `<img class="question-image" src="${escapeHtml(q.image)}" alt="รูปประกอบโจทย์">` : '';
    const no = (sequential && typeof q.originalNo === 'number') ? `ข้อ ${q.originalNo}${q.subPart || ''}` : `ข้อ ${i + 1}`;
    return `<article class="review-item ${ok ? '' : 'wrong'}">${ctx}${img}<h3>${no}: ${fmt(q.question)}</h3>` +
      `<p>คำตอบของฉัน: ${fmt(answerText(q, answers[i]))}<br>คำตอบที่ถูก: ${fmt(correctText(q))}</p>` +
      `<p><b>เฉลย:</b> ${fmt(q.explanation || 'ยังไม่มีคำอธิบาย')}</p></article>`;
  }).join('');
}
function reset() {
  els.quiz.classList.add('hidden');
  els.results.classList.add('hidden');
  $('reviewList').classList.add('hidden');
  els.setup.classList.remove('hidden');
  updateAvailability();
  window.scrollTo(0, 0);
}

/* ── เริ่มระบบ ──────────────────────────────────────────────────────────── */
function init() {
  if (!IDX.subjects.length) {
    els.availability.textContent = 'โหลดรายการวิชาไม่สำเร็จ ลองรีเฟรชหน้าอีกครั้ง';
    els.start.disabled = true;
    return;
  }
  IDX.subjects.forEach(s => els.subject.add(new Option(s.name, s.name)));
  els.subject.value = IDX.subjects.some(s => s.name === 'คณิตศาสตร์') ? 'คณิตศาสตร์' : IDX.subjects[0].name;
  updateSubject(false);

  document.querySelectorAll('.mode').forEach(x => x.onclick = () => {
    document.querySelectorAll('.mode').forEach(y => y.classList.remove('selected'));
    x.classList.add('selected'); x.querySelector('input').checked = true;
  });
  els.subject.addEventListener('change', () => updateSubject(true));
  els.source.addEventListener('change', () => { fillSets(); updateAvailability(); });
  els.set.addEventListener('change', updateAvailability);
  els.topic.addEventListener('change', updateAvailability);
  els.count.addEventListener('change', updateAvailability);

  els.start.onclick = start;
  $('prev').onclick = () => go(index - 1);
  $('next').onclick = () => go(index + 1);
  $('finish').onclick = finish;
  $('quit').onclick = reset;
  $('restart').onclick = reset;
  $('review').onclick = showReview;
}
init();
})();

const $ = id => document.getElementById(id);
const show = id => ['startScreen','examScreen','resultScreen'].forEach(s => $(s).classList.toggle('hidden', s !== id));

let sections = [], qs = [], answers = {}, cur = 0, left = 60 * 60, timer, student = '', finished = false;
let settings = { durationMinutes: 60, maxTabChanges: 3 };
let tabChanges = 0, toastTimer;

async function loadData() {
  sections = await ExamStore.loadQuestionSets();
  qs = [];
  answers = {};
  let n = 0;
  sections.forEach(s => s.questions.forEach(q => qs.push({ ...q, n: ++n, type: s.type, section: s.section, points: s.points })));
}

const fmt = t => [Math.floor(t / 60), t % 60].map(v => String(v).padStart(2, '0')).join(':');

async function updateInstructions() {
  try {
    const config = await ExamStore.getSettings();
    $('durationInstruction').textContent = `${config.durationMinutes} minute${config.durationMinutes === 1 ? '' : 's'}`;
    $('switchInstruction').textContent = config.maxTabChanges === 1
      ? 'Changing tabs or leaving the exam window once will automatically submit your exam.'
      : `Changing tabs or leaving the exam window will show a warning. The exam will automatically submit after ${config.maxTabChanges} tab changes.`;
  } catch (error) {
    $('nameErr').textContent = `Exam settings could not be loaded: ${error.message}`;
  }
}

function renderNav() {
  const nav = $('navigator'); nav.innerHTML = '';
  sections.forEach(s => {
    const first = qs.filter(q => q.section === s.section);
    const h = document.createElement('p');
    h.className = 'section-title';
    h.textContent = `${s.section} (${first.length} questions · ${first.length * s.points} points)`;
    nav.appendChild(h);
    const wrap = document.createElement('div'); wrap.className = 'question-buttons';
    first.forEach(q => {
      const b = document.createElement('button');
      const done = answers[q.n]?.length, active = qs[cur].n === q.n;
      b.textContent = q.n;
      b.className = `question-button${done ? ' answered' : ''}${active ? ' current' : ''}`;
      b.type = 'button';
      b.setAttribute('aria-label', `Go to question ${q.n}${done ? ', answered' : ''}`);
      b.onclick = () => go(q.n - 1);
      wrap.appendChild(b);
    });
    nav.appendChild(wrap);
  });
  $('answeredCount').textContent = `${Object.values(answers).filter(a => a.length).length}/${qs.length}`;
}

function renderQuestion() {
  const q = qs[cur], multi = q.type === 'multiple';
  const label = { tf: 'True or False', single: 'Single Choice', multiple: 'Multiple Choices' }[q.type];
  $('qTitle').textContent = `Question ${q.n} of ${qs.length} · ${label} · ${q.points} point${q.points === 1 ? '' : 's'}`;
  $('qText').textContent = q.question;
  const box = $('qOptions'); box.innerHTML = '';
  q.options.forEach((opt, i) => {
    const l = document.createElement('label'); l.className = 'option';
    const inp = document.createElement('input');
    inp.type = multi ? 'checkbox' : 'radio'; inp.name = 'opt';
    inp.setAttribute('aria-label', opt);
    inp.checked = (answers[q.n] || []).includes(i);
    inp.onchange = () => {
      const a = new Set(answers[q.n] || []);
      if (multi) { inp.checked ? a.add(i) : a.delete(i); } else { a.clear(); a.add(i); }
      answers[q.n] = [...a].sort(); renderNav();
    };
    const sp = document.createElement('span'); sp.textContent = opt;
    l.append(inp, sp); box.appendChild(l);
  });
  $('nextBtn').textContent = cur === qs.length - 1 ? 'Finish exam' : 'Next question';
}

function go(i) { cur = i; renderQuestion(); renderNav(); }

async function submitExam(reason = '') {
  if (finished) return; finished = true;
  clearInterval(timer); AntiCheat.stop();
  let score = 0, total = 0, correct = 0;
  qs.forEach(q => {
    total += q.points;
    const a = answers[q.n] || [];
    if (a.length === q.answer.length && a.every((v, i) => v === [...q.answer].sort()[i])) { score += q.points; correct++; }
  });
  $('resName').textContent = `Student: ${student}`;
  $('resReason').textContent = reason;
  $('resScore').textContent = `${score} / ${total}`;
  $('resDetail').textContent = `Correct: ${correct} of ${qs.length} | Answered: ${Object.values(answers).filter(a => a.length).length}`;
  $('resSaveMessage').textContent = '';
  try {
    const answeredQuestions = qs.filter(q => (answers[q.n] || []).length).map(q => ({
      number: q.n,
      question: q.question,
      selectedOptions: answers[q.n].map(index => q.options[index])
    }));
    await ExamStore.saveResult({
      student,
      submittedAt: new Date().toISOString(),
      score,
      totalPoints: total,
      correct,
      answered: answeredQuestions.length,
      questionCount: qs.length,
      answeredQuestions,
      tabChanges,
      reason
    });
  } catch (error) {
    $('resSaveMessage').textContent = `This result could not be saved: ${error.message}`;
  }
  show('resultScreen');
}

$('startBtn').onclick = async () => {
  student = $('studentName').value.trim();
  $('nameErr').textContent = student ? '' : 'Please enter your name before starting.';
  if (!student) return;
  $('startBtn').disabled = true;
  $('startBtn').textContent = 'Loading exam...';
  try {
    await loadData();
    settings = await ExamStore.getSettings();
  } catch (e) {
    $('nameErr').textContent = `Exam data could not be loaded: ${e.message}`;
    $('startBtn').disabled = false;
    $('startBtn').textContent = 'Start Exam';
    return;
  }
  if (qs.length === 0) {
    $('nameErr').textContent = 'No exam questions are currently configured.';
    $('startBtn').disabled = false;
    $('startBtn').textContent = 'Start Exam';
    return;
  }
  tabChanges = 0;
  finished = false;
  left = settings.durationMinutes * 60;
  $('studentLabel').textContent = student;
  show('examScreen'); renderNav(); renderQuestion();
  timer = setInterval(() => { $('timeLeft').textContent = fmt(--left); if (left <= 0) submitExam('Time over'); }, 1000);
  $('timeLeft').textContent = fmt(left);
  AntiCheat.start(() => {
    tabChanges++;
    if (tabChanges >= settings.maxTabChanges) {
      submitExam(`Automatically submitted after ${settings.maxTabChanges} tab changes.`);
      return;
    }
    const message = `Warning ${tabChanges} of ${settings.maxTabChanges - 1}: You changed tabs. The exam will automatically submit after ${settings.maxTabChanges} tab changes.`;
    $('warningToast').textContent = message;
    $('warningToast').classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => $('warningToast').classList.add('hidden'), 3500);
  });
};
$('nextBtn').onclick = () => cur < qs.length - 1 ? go(cur + 1) : submitExam();
$('submitBtn').onclick = () => { if (confirm('Are you sure you want to submit your exam?')) submitExam(); };
$('themeBtn').onclick = () => {
  const dark = document.body.dataset.theme !== 'dark';
  document.body.dataset.theme = dark ? 'dark' : 'light';
  $('themeBtn').textContent = dark ? 'Light mode' : 'Dark mode';
  $('themeBtn').setAttribute('aria-pressed', String(dark));
};
updateInstructions();

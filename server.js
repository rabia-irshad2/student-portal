const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');

const root = __dirname;
const dataDirectory = path.join(root, 'data');
const dataFile = path.join(dataDirectory, 'exam-data.json');
const sections = [
  { file: 'true_false.json', section: 'True or False', type: 'tf' },
  { file: 'single_choice.json', section: 'Single Choice', type: 'single' },
  { file: 'multiple_choice.json', section: 'Multiple Choices', type: 'multiple' }
];
const defaults = { durationMinutes: 60, maxTabChanges: 3 };
const adminUsername = process.env.ADMIN_USERNAME || 'admin';
const adminPassword = process.env.ADMIN_PASSWORD || crypto.randomBytes(18).toString('hex');
const generatedAdminPassword = !process.env.ADMIN_PASSWORD;
const sessionDurationSeconds = 8 * 60 * 60;
const sessions = new Map();
const contentTypes = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8'
};
let store;
let writeQueue = Promise.resolve();

function validateQuestionSets(sets) {
  if (!Array.isArray(sets) || sets.length !== sections.length) {
    throw new Error('The question bank must contain all three question sections.');
  }
  return sections.map((section, index) => {
    const set = sets[index];
    if (!set || set.section !== section.section || set.type !== section.type ||
        !Array.isArray(set.questions)) {
      throw new Error(`Invalid question section: ${section.section}.`);
    }
    set.questions.forEach((question, questionIndex) => {
      if (!question || !Number.isInteger(question.id) || question.id < 1 ||
          typeof question.question !== 'string' || !question.question.trim() ||
          !Array.isArray(question.options) || question.options.length < 2 ||
          question.options.some(option => typeof option !== 'string' || !option.trim()) ||
          !Array.isArray(question.answer) || question.answer.length === 0 ||
          question.answer.some(answer => !Number.isInteger(answer) || answer < 0 || answer >= question.options.length)) {
        throw new Error(`Invalid question ${questionIndex + 1} in ${section.section}.`);
      }
      if (section.type !== 'multiple' && question.answer.length !== 1) {
        throw new Error(`Question ${questionIndex + 1} in ${section.section} must have one correct answer.`);
      }
      if (section.type === 'tf' && (question.options.length !== 2 ||
          question.options[0] !== 'True' || question.options[1] !== 'False')) {
        throw new Error(`True/False question ${questionIndex + 1} must use True and False options.`);
      }
    });
    return { ...set, points: 1 };
  });
}

function validateSettings(settings) {
  const result = {
    durationMinutes: Number(settings && settings.durationMinutes),
    maxTabChanges: Number(settings && settings.maxTabChanges)
  };
  if (!Number.isInteger(result.durationMinutes) || result.durationMinutes < 1 || result.durationMinutes > 300) {
    throw new Error('Exam duration must be between 1 and 300 minutes.');
  }
  if (!Number.isInteger(result.maxTabChanges) || result.maxTabChanges < 1 || result.maxTabChanges > 20) {
    throw new Error('The tab-change limit must be between 1 and 20.');
  }
  return result;
}

function getPublicQuestionSets(questionSets) {
  return questionSets.map(set => ({
    ...set,
    questions: set.questions.map(question => {
      const { answer, verify, ...publicQuestion } = question;
      return publicQuestion;
    })
  }));
}

function calculateResult(result) {
  let number = 0;
  let score = 0;
  let correct = 0;
  let totalPoints = 0;

  store.questionSets.forEach(set => {
    set.questions.forEach(question => {
      number++;
      totalPoints += set.points;
      const submitted = (result.answeredQuestions || []).find(answer => answer.number === number);
      const selectedIndices = submitted && Array.isArray(submitted.selectedIndices)
        ? submitted.selectedIndices
        : [];
      const selected = [...new Set(selectedIndices)].sort((a, b) => a - b);
      const expected = [...question.answer].sort((a, b) => a - b);
      if (selected.length === expected.length &&
          selected.every((value, index) => value === expected[index])) {
        score += set.points;
        correct++;
      }
    });
  });

  return {
    score,
    correct,
    totalPoints,
    questionCount: number
  };
}

async function initializeStore() {
  await fs.mkdir(dataDirectory, { recursive: true });
  try {
    store = JSON.parse(await fs.readFile(dataFile, 'utf8'));
    store.questionSets = validateQuestionSets(store.questionSets);
    store.settings = validateSettings(store.settings);
    if (!Array.isArray(store.results)) throw new Error('Saved exam results are invalid.');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    const questionSets = await Promise.all(sections.map(async section =>
      JSON.parse(await fs.readFile(path.join(root, 'dataset', section.file), 'utf8'))));
    store = { questionSets: validateQuestionSets(questionSets), settings: defaults, results: [] };
    await persistStore();
  }
}

function persistStore() {
  const snapshot = JSON.stringify(store, null, 2);
  const operation = writeQueue.catch(() => {}).then(async () => {
    const temporaryFile = `${dataFile}.tmp`;
    await fs.writeFile(temporaryFile, snapshot, 'utf8');
    await fs.rename(temporaryFile, dataFile);
  }).catch(error => {
    error.statusCode = 500;
    throw error;
  });
  writeQueue = operation;
  return operation;
}

async function readJson(request) {
  let body = '';
  for await (const chunk of request) {
    body += chunk;
    if (body.length > 1024 * 1024) throw new Error('Request body is too large.');
  }
  try {
    return JSON.parse(body);
  } catch {
    throw new Error('Request body must be valid JSON.');
  }
}

function respond(response, status, value) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(value));
}

function safeEqual(left, right) {
  const leftHash = crypto.createHash('sha256').update(String(left)).digest();
  const rightHash = crypto.createHash('sha256').update(String(right)).digest();
  return crypto.timingSafeEqual(leftHash, rightHash);
}

function getSessionToken(request) {
  const cookies = (request.headers.cookie || '').split(';');
  const sessionCookie = cookies.find(cookie => cookie.trim().startsWith('exam_admin='));
  return sessionCookie ? sessionCookie.trim().slice('exam_admin='.length) : '';
}

function isAdminSession(request) {
  const token = getSessionToken(request);
  const expiresAt = sessions.get(token);
  if (!expiresAt) return false;
  if (expiresAt <= Date.now()) {
    sessions.delete(token);
    return false;
  }
  return true;
}

async function handleApi(request, response, pathname) {
  try {
    if (pathname === '/api/auth/login' && request.method === 'POST') {
      const credentials = await readJson(request);
      if (!credentials || !safeEqual(credentials.username, adminUsername) ||
          !safeEqual(credentials.password, adminPassword)) {
        return respond(response, 401, { error: 'Invalid username or password.' });
      }
      const token = crypto.randomBytes(32).toString('hex');
      sessions.set(token, Date.now() + sessionDurationSeconds * 1000);
      response.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'Set-Cookie': `exam_admin=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${sessionDurationSeconds}`
      });
      return response.end(JSON.stringify({ authenticated: true }));
    }
    if (pathname === '/api/auth/logout' && request.method === 'POST') {
      sessions.delete(getSessionToken(request));
      response.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Set-Cookie': 'exam_admin=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0'
      });
      return response.end(JSON.stringify({ authenticated: false }));
    }

    const adminOnly = pathname === '/api/results'
      ? request.method === 'GET' || request.method === 'DELETE'
      : (pathname === '/api/questions' || pathname === '/api/settings') && request.method === 'PUT';
    if (adminOnly && !isAdminSession(request)) {
      return respond(response, 401, { error: 'Admin login is required.' });
    }

    if (pathname === '/api/questions' && request.method === 'GET') {
      return respond(response, 200, isAdminSession(request)
        ? store.questionSets
        : getPublicQuestionSets(store.questionSets));
    }
    if (pathname === '/api/questions' && request.method === 'PUT') {
      store.questionSets = validateQuestionSets(await readJson(request));
      await persistStore();
      return respond(response, 200, store.questionSets);
    }
    if (pathname === '/api/settings' && request.method === 'GET') {
      return respond(response, 200, store.settings);
    }
    if (pathname === '/api/settings' && request.method === 'PUT') {
      store.settings = validateSettings(await readJson(request));
      await persistStore();
      return respond(response, 200, store.settings);
    }
    if (pathname === '/api/results' && request.method === 'GET') {
      return respond(response, 200, store.results);
    }
    if (pathname === '/api/results' && request.method === 'POST') {
      const result = await readJson(request);
      if (!result || typeof result.student !== 'string' || !result.student.trim() ||
          typeof result.submittedAt !== 'string' || !Number.isInteger(result.tabChanges) ||
          !Array.isArray(result.answeredQuestions)) {
        throw new Error('The submitted exam result is invalid.');
      }
      const calculated = calculateResult(result);
      const saved = {
        ...result,
        student: result.student.trim(),
        ...calculated,
        answered: result.answeredQuestions.length,
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
      };
      store.results.push(saved);
      await persistStore();
      return respond(response, 201, saved);
    }
    if (pathname === '/api/results' && request.method === 'DELETE') {
      store.results = [];
      await persistStore();
      return respond(response, 200, { cleared: true });
    }
    respond(response, 404, { error: 'API endpoint not found.' });
  } catch (error) {
    respond(response, error.statusCode || 400, { error: error.message || 'The request could not be processed.' });
  }
}

async function serveFile(request, response, pathname) {
  if (pathname === '/admin' || pathname === '/admin.html') {
    if (!isAdminSession(request)) {
      response.writeHead(302, { Location: '/admin-login', 'Cache-Control': 'no-store' });
      return response.end();
    }
    pathname = '/admin.html';
  } else if (pathname === '/admin-login' || pathname === '/admin-login.html') {
    if (isAdminSession(request)) {
      response.writeHead(302, { Location: '/admin', 'Cache-Control': 'no-store' });
      return response.end();
    }
    pathname = '/admin-login.html';
  }

  const aliases = { '/': 'index.html', '/student': 'index.html' };
  let relativePath = aliases[pathname];
  if (!relativePath && pathname.startsWith('/assets/')) {
    try {
      relativePath = decodeURIComponent(pathname).replace(/^\/+/, '');
    } catch {
      response.writeHead(400);
      return response.end('Invalid file path');
    }
  }
  if (!relativePath && ['index.html', 'admin.html', 'admin-login.html'].includes(pathname.slice(1))) {
    relativePath = pathname.slice(1);
  }
  if (!relativePath) {
    response.writeHead(404);
    return response.end('Not found');
  }
  const filePath = path.resolve(root, relativePath);
  const allowedRoot = relativePath.split(/[\\/]/)[0] === 'assets'
    ? path.join(root, 'assets')
    : root;
  if (filePath !== allowedRoot && !filePath.startsWith(`${allowedRoot}${path.sep}`)) {
    response.writeHead(403);
    return response.end('Forbidden');
  }
  try {
    const contents = await fs.readFile(filePath);
    const headers = {
      'Content-Type': contentTypes[path.extname(filePath)] || 'application/octet-stream',
      'X-Content-Type-Options': 'nosniff'
    };
    if (relativePath === 'admin.html' || relativePath === 'admin-login.html') {
      headers['Cache-Control'] = 'no-store';
    }
    response.writeHead(200, headers);
    response.end(contents);
  } catch (error) {
    response.writeHead(error.code === 'ENOENT' ? 404 : 500);
    response.end(error.code === 'ENOENT' ? 'Not found' : 'Unable to read requested file');
  }
}

async function start() {
  await initializeStore();
  const port = Number(process.env.PORT) || 3000;
  const server = http.createServer((request, response) => {
    let pathname;
    try {
      pathname = new URL(request.url, 'http://localhost').pathname;
    } catch {
      response.writeHead(400);
      return response.end('Invalid request URL');
    }
    if (pathname.startsWith('/api/')) return handleApi(request, response, pathname);
    return serveFile(request, response, pathname);
  });
  server.listen(port, '127.0.0.1', () => {
    console.log(`Student portal: http://localhost:${port}/student`);
    console.log(`Admin portal:   http://localhost:${port}/admin`);
    console.log(`Admin username: ${adminUsername}`);
    if (generatedAdminPassword) {
      console.log(`Generated admin password (this run only): ${adminPassword}`);
    } else {
      console.log('Admin password is set through ADMIN_PASSWORD.');
    }
  });
}

start().catch(error => {
  console.error('Unable to start the exam portal:', error);
  process.exitCode = 1;
});

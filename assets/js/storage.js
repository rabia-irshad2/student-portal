const ExamStore = (() => {
  const sources = [
    { section: 'True or False', type: 'tf' },
    { section: 'Single Choice', type: 'single' },
    { section: 'Multiple Choices', type: 'multiple' }
  ];

  function validateQuestionSets(sets, requireAnswers = true) {
    if (!Array.isArray(sets) || sets.length !== sources.length) {
      throw new Error('The question bank must contain all three question sections.');
    }

    return sources.map((source, index) => {
      const set = sets[index];
      if (!set || set.section !== source.section || set.type !== source.type ||
          !Array.isArray(set.questions)) {
        throw new Error(`Invalid question section: ${source.section}.`);
      }

      set.questions.forEach((question, questionIndex) => {
        if (!question || typeof question.question !== 'string' || !question.question.trim() ||
            !Array.isArray(question.options) || question.options.length < 2 ||
            question.options.some(option => typeof option !== 'string' || !option.trim()) ||
            (requireAnswers && (!Array.isArray(question.answer) || question.answer.length === 0 ||
            question.answer.some(answer => !Number.isInteger(answer) || answer < 0 || answer >= question.options.length)))) {
          throw new Error(`Invalid question ${questionIndex + 1} in ${source.section}.`);
        }
        if (requireAnswers && source.type !== 'multiple' && question.answer.length !== 1) {
          throw new Error(`Question ${questionIndex + 1} in ${source.section} must have one correct answer.`);
        }
      });

      return { ...set, points: 1 };
    });
  }

  async function request(url, options) {
    const response = await fetch(url, {
      ...options,
      headers: { 'Content-Type': 'application/json', ...(options && options.headers) }
    });
    const body = await response.json();
    if (!response.ok) throw new Error(body.error || `Request failed with status ${response.status}.`);
    return body;
  }

  async function loadQuestionSets() {
    const questionSets = await request('/api/questions');
    const hasAnswers = questionSets.every(set =>
      set.questions.every(question => Array.isArray(question.answer)));
    return validateQuestionSets(questionSets, hasAnswers);
  }

  async function saveQuestionSets(sets) {
    const validated = validateQuestionSets(sets);
    await request('/api/questions', { method: 'PUT', body: JSON.stringify(validated) });
  }

  async function getSettings() {
    const settings = await request('/api/settings');
    if (!Number.isInteger(settings.durationMinutes) || settings.durationMinutes < 1 || settings.durationMinutes > 300) {
      throw new Error('Exam duration must be between 1 and 300 minutes.');
    }
    if (!Number.isInteger(settings.maxTabChanges) || settings.maxTabChanges < 1 || settings.maxTabChanges > 20) {
      throw new Error('The tab-change limit must be between 1 and 20.');
    }
    return settings;
  }

  async function saveSettings(settings) {
    const validated = {
      durationMinutes: Number(settings.durationMinutes),
      maxTabChanges: Number(settings.maxTabChanges)
    };
    if (!Number.isInteger(validated.durationMinutes) || validated.durationMinutes < 1 || validated.durationMinutes > 300) {
      throw new Error('Exam duration must be between 1 and 300 minutes.');
    }
    if (!Number.isInteger(validated.maxTabChanges) || validated.maxTabChanges < 1 || validated.maxTabChanges > 20) {
      throw new Error('The tab-change limit must be between 1 and 20.');
    }
    return request('/api/settings', { method: 'PUT', body: JSON.stringify(validated) });
  }

  async function getResults() {
    const results = await request('/api/results');
    if (!Array.isArray(results)) throw new Error('Saved exam results are invalid.');
    return results;
  }

  async function saveResult(result) {
    return request('/api/results', { method: 'POST', body: JSON.stringify(result) });
  }

  async function clearResults() {
    return request('/api/results', { method: 'DELETE' });
  }

  async function logout() {
    return request('/api/auth/logout', { method: 'POST' });
  }

  return Object.freeze({
    loadQuestionSets,
    saveQuestionSets,
    getSettings,
    saveSettings,
    getResults,
    saveResult,
    clearResults,
    logout
  });
})();

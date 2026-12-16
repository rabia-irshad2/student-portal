const ExamStore = (() => {
  const sources = [
    { file: 'dataset/true_false.json', section: 'True or False', type: 'tf' },
    { file: 'dataset/single_choice.json', section: 'Single Choice', type: 'single' },
    { file: 'dataset/multiple_choice.json', section: 'Multiple Choices', type: 'multiple' }
  ];
  const defaults = { durationMinutes: 60, maxTabChanges: 3 };
  const resultsKey = 'examPortal.studentResults';

  async function loadQuestionSets() {
    const sets = await Promise.all(sources.map(async source => {
      const response = await fetch(source.file);
      if (!response.ok) throw new Error(`Unable to load ${source.file}: ${response.status}`);
      const set = await response.json();
      if (set.section !== source.section || set.type !== source.type ||
          !Array.isArray(set.questions)) {
        throw new Error(`Invalid question section: ${source.section}.`);
      }
      return { ...set, points: 1 };
    }));
    return sets;
  }

  function getSettings() {
    return { ...defaults };
  }

  function saveResult(result) {
    const results = JSON.parse(localStorage.getItem(resultsKey) || '[]');
    if (!Array.isArray(results)) throw new Error('Saved exam results are invalid.');
    results.push({
      ...result,
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    });
    localStorage.setItem(resultsKey, JSON.stringify(results));
  }

  return Object.freeze({ loadQuestionSets, getSettings, saveResult });
})();

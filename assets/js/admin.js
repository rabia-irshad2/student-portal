const $ = id => document.getElementById(id);
let questionSets = [];
let activeView = 'questions';
let activeType = 'tf';
let editingIndex = -1;
let draftOptions = [];
let draftAnswers = [];

const typeNames = {
  tf: 'True / False',
  single: 'Single Choice',
  multiple: 'Multiple Choice'
};

function showMessage(element, message, success = false) {
  element.textContent = message;
  element.classList.toggle('success', success);
}

function currentSet() {
  return questionSets.find(set => set.type === activeType);
}

async function saveQuestionSets(message) {
  await ExamStore.saveQuestionSets(questionSets);
  renderQuestionList();
  showMessage($('adminMessage'), message, true);
}

function renderQuestionList() {
  const list = $('questionList');
  const set = currentSet();
  list.replaceChildren();
  $('questionSectionTitle').textContent = `${typeNames[activeType]} questions (${set.questions.length})`;

  if (set.questions.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'empty-state';
    empty.textContent = 'No questions in this section yet. Select Add question to create one.';
    list.appendChild(empty);
    return;
  }

  set.questions.forEach((question, index) => {
    const article = document.createElement('article');
    article.className = 'admin-question';
    const head = document.createElement('div');
    head.className = 'admin-question-head';
    const content = document.createElement('div');
    const title = document.createElement('h3');
    title.textContent = `Question ${question.id || index + 1}`;
    const prompt = document.createElement('p');
    prompt.textContent = question.question;
    const options = document.createElement('ul');
    question.options.forEach((option, optionIndex) => {
      const item = document.createElement('li');
      const correct = question.answer.includes(optionIndex);
      item.textContent = `${option}${correct ? ' (Correct)' : ''}`;
      options.appendChild(item);
    });
    content.append(title, prompt, options);

    const actions = document.createElement('div');
    actions.className = 'admin-actions';
    const edit = document.createElement('button');
    edit.className = 'small-button';
    edit.type = 'button';
    edit.textContent = 'Edit';
    edit.onclick = () => openEditor(index);
    const remove = document.createElement('button');
    remove.className = 'small-button';
    remove.type = 'button';
    remove.textContent = 'Delete';
    remove.setAttribute('aria-label', `Delete question ${question.id || index + 1}`);
    remove.onclick = async () => {
      if (!confirm(`Delete question ${question.id || index + 1}?`)) return;
      const previousQuestions = [...set.questions];
      set.questions.splice(index, 1);
      try {
        await saveQuestionSets('Question deleted.');
        closeEditor();
      } catch (error) {
        set.questions = previousQuestions;
        renderQuestionList();
        showMessage($('adminMessage'), `Could not delete question: ${error.message}`);
      }
    };
    actions.append(edit, remove);
    head.append(content, actions);
    article.appendChild(head);
    list.appendChild(article);
  });
}

function renderCorrectOptions() {
  const container = $('correctOptions');
  container.replaceChildren();
  const isMultiple = activeType === 'multiple';
  draftOptions.forEach((option, index) => {
    const label = document.createElement('label');
    label.className = 'correct-option';
    const input = document.createElement('input');
    input.type = isMultiple ? 'checkbox' : 'radio';
    input.name = 'correctAnswer';
    input.checked = draftAnswers.includes(index);
    input.onchange = () => {
      if (isMultiple) {
        draftAnswers = input.checked
          ? [...new Set([...draftAnswers, index])]
          : draftAnswers.filter(answer => answer !== index);
      } else {
        draftAnswers = [index];
        renderCorrectOptions();
      }
    };
    const text = document.createElement('span');
    text.textContent = option.trim() || `Option ${index + 1}`;
    label.append(input, text);
    container.appendChild(label);
  });
}

function renderOptionEditor() {
  const container = $('optionEditor');
  container.replaceChildren();
  const fixedOptions = activeType === 'tf';
  $('addOptionBtn').classList.toggle('hidden', fixedOptions || draftOptions.length >= 8);

  draftOptions.forEach((option, index) => {
    const row = document.createElement('div');
    row.className = 'option-row';
    const input = document.createElement('input');
    input.className = 'form-input';
    input.type = 'text';
    input.value = option;
    input.required = true;
    input.disabled = fixedOptions;
    input.setAttribute('aria-label', `Option ${index + 1}`);
    input.oninput = () => {
      draftOptions[index] = input.value;
      renderCorrectOptions();
    };
    row.appendChild(input);

    if (!fixedOptions && draftOptions.length > 2) {
      const remove = document.createElement('button');
      remove.className = 'small-button';
      remove.type = 'button';
      remove.textContent = 'Remove';
      remove.onclick = () => {
        draftOptions.splice(index, 1);
        draftAnswers = draftAnswers
          .filter(answer => answer !== index)
          .map(answer => answer > index ? answer - 1 : answer);
        renderOptionEditor();
        renderCorrectOptions();
      };
      row.appendChild(remove);
    }
    container.appendChild(row);
  });
  renderCorrectOptions();
}

function openEditor(index = -1) {
  editingIndex = index;
  const question = index >= 0 ? currentSet().questions[index] : null;
  $('editorTitle').textContent = question ? `Edit question ${question.id || index + 1}` : 'Add question';
  $('questionText').value = question ? question.question : '';
  draftOptions = question ? [...question.options] : activeType === 'tf' ? ['True', 'False'] : ['', ''];
  draftAnswers = question ? [...question.answer] : [];
  $('editorMessage').textContent = '';
  $('questionEditor').classList.remove('hidden');
  renderOptionEditor();
  $('questionText').focus();
}

function closeEditor() {
  editingIndex = -1;
  $('questionEditor').classList.add('hidden');
  $('questionForm').reset();
}

function nextQuestionId() {
  let maxId = 0;
  questionSets.forEach(set => set.questions.forEach(question => {
    if (Number.isInteger(question.id)) maxId = Math.max(maxId, question.id);
  }));
  return maxId + 1;
}

async function renderResults() {
  const results = (await ExamStore.getResults()).sort((a, b) => new Date(b.submittedAt) - new Date(a.submittedAt));
  const rows = $('resultsRows');
  rows.replaceChildren();
  $('resultsEmpty').classList.toggle('hidden', results.length > 0);

  results.forEach(result => {
    const row = document.createElement('tr');
    const student = document.createElement('td');
    student.textContent = result.student;
    const completed = document.createElement('td');
    completed.textContent = new Date(result.submittedAt).toLocaleString();
    const score = document.createElement('td');
    score.textContent = `${result.score} / ${result.totalPoints}`;
    const attended = document.createElement('td');
    const details = document.createElement('details');
    const summary = document.createElement('summary');
    summary.textContent = `${result.answered} / ${result.questionCount}`;
    details.appendChild(summary);
    const list = document.createElement('ol');
    (result.answeredQuestions || []).forEach(answer => {
      const item = document.createElement('li');
      const response = answer.selectedOptions.length
        ? ` Selected: ${answer.selectedOptions.join(', ')}`
        : ' Unanswered';
      item.textContent = `${answer.number}. ${answer.question}${response}`;
      list.appendChild(item);
    });
    details.appendChild(list);
    attended.appendChild(details);
    const switches = document.createElement('td');
    switches.textContent = String(result.tabChanges);
    const submission = document.createElement('td');
    submission.textContent = result.reason || 'Submitted by student';
    row.append(student, completed, score, attended, switches, submission);
    rows.appendChild(row);
  });
}

async function showView(view) {
  activeView = view;
  document.querySelectorAll('[data-view]').forEach(button => {
    button.setAttribute('aria-selected', String(button.dataset.view === view));
  });
  ['questions', 'results', 'settings'].forEach(name => {
    $(`${name}View`).classList.toggle('hidden', name !== view);
  });
  if (view === 'questions') renderQuestionList();
  if (view === 'results') await renderResults();
}

function bindEvents() {
  document.querySelectorAll('[data-view]').forEach(button => {
    button.onclick = async () => {
      try {
        await showView(button.dataset.view);
      } catch (error) {
        showMessage($('adminMessage'), `Could not load ${button.dataset.view}: ${error.message}`);
      }
    };
  });
  document.querySelectorAll('[data-type]').forEach(button => {
    button.onclick = () => {
      activeType = button.dataset.type;
      document.querySelectorAll('[data-type]').forEach(tab => {
        tab.setAttribute('aria-selected', String(tab.dataset.type === activeType));
      });
      closeEditor();
      renderQuestionList();
      showMessage($('adminMessage'), '');
    };
  });
  $('addQuestionBtn').onclick = () => openEditor();
  $('addOptionBtn').onclick = () => {
    if (draftOptions.length >= 8) return;
    draftOptions.push('');
    renderOptionEditor();
  };
  $('cancelEditorBtn').onclick = closeEditor;
  $('questionForm').onsubmit = async event => {
    event.preventDefault();
    const questionText = $('questionText').value.trim();
    if (!questionText) {
      showMessage($('editorMessage'), 'Enter a question.');
      return;
    }
    if (draftOptions.length < 2 || draftOptions.some(option => !option.trim())) {
      showMessage($('editorMessage'), 'Provide at least two non-empty answer options.');
      return;
    }
    if (draftAnswers.length === 0 || (activeType !== 'multiple' && draftAnswers.length !== 1)) {
      showMessage($('editorMessage'), 'Select the correct answer.');
      return;
    }
    const set = currentSet();
    const previousQuestions = [...set.questions];
    const previous = editingIndex >= 0 ? set.questions[editingIndex] : null;
    const question = {
      ...previous,
      id: previous ? previous.id : nextQuestionId(),
      question: questionText,
      options: [...draftOptions].map(option => option.trim()),
      answer: [...draftAnswers].sort((a, b) => a - b)
    };
    if (editingIndex >= 0) set.questions[editingIndex] = question;
    else set.questions.push(question);
    try {
      await saveQuestionSets(previous ? 'Question updated.' : 'Question added.');
      closeEditor();
    } catch (error) {
      set.questions = previousQuestions;
      showMessage($('editorMessage'), `Could not save question: ${error.message}`);
    }
  };
  $('settingsForm').onsubmit = async event => {
    event.preventDefault();
    try {
      const settings = await ExamStore.saveSettings({
        durationMinutes: $('durationInput').value,
        maxTabChanges: $('tabLimitInput').value
      });
      showMessage($('settingsMessage'), `Settings saved: ${settings.durationMinutes} minutes; auto-submit after ${settings.maxTabChanges} tab changes.`, true);
    } catch (error) {
      showMessage($('settingsMessage'), error.message);
    }
  };
  $('clearResultsBtn').onclick = async () => {
    if (!confirm('Clear all saved student results from this local server?')) return;
    try {
      await ExamStore.clearResults();
      await renderResults();
      showMessage($('adminMessage'), 'Student results cleared.', true);
    } catch (error) {
      showMessage($('adminMessage'), `Could not clear student results: ${error.message}`);
    }
  };
  $('adminThemeBtn').onclick = () => {
    const dark = document.body.dataset.theme !== 'dark';
    document.body.dataset.theme = dark ? 'dark' : 'light';
    $('adminThemeBtn').textContent = dark ? 'Light mode' : 'Dark mode';
    $('adminThemeBtn').setAttribute('aria-pressed', String(dark));
  };
  $('logoutBtn').onclick = async () => {
    try {
      await ExamStore.logout();
      window.location.replace('/admin-login');
    } catch (error) {
      showMessage($('adminMessage'), `Could not log out: ${error.message}`);
    }
  };
}

async function initializeAdmin() {
  bindEvents();
  try {
    questionSets = await ExamStore.loadQuestionSets();
    const settings = await ExamStore.getSettings();
    $('durationInput').value = settings.durationMinutes;
    $('tabLimitInput').value = settings.maxTabChanges;
    renderQuestionList();
  } catch (error) {
    showMessage($('adminMessage'), `Admin portal could not load: ${error.message}`);
  }
}

initializeAdmin();

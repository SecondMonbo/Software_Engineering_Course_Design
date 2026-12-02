/* 出题工作台界面层 v0.1.0
 * 出题逻辑位于 engine.js；限时机器人竞速逻辑位于 race.js。
 */
(function () {
  'use strict';

  var ENGINE = window.FQ_ENGINE;
  var RACE = window.FQ_RACE;
  var EXPORTS = window.FQ_EXPORT;

  var TYPE_LABELS = { arith: '口算填空', mixed: '脱式混合', unknown: '求未知数' };
  var DEFAULT_QUIZ_DURATION_MINUTES = 5;
  var MAX_QUIZ_DURATION_MINUTES = 180;
  var RACE_QUESTION_COUNT = 10;
  var RACE_TIME_LIMIT_MS = 2 * 60 * 1000;
  var QUIZ_HISTORY_KEY = 'fq.quiz.history.v1';

  /* -------------------------------------------------------------------------
   * 页面模块清单
   * 契约：FQ.registerModule(key, { run(sheet) { ... } })
   *   key   —— 'print' | 'quiz' | 'batch'
   *   sheet —— FQ.getSheet() 的返回值：{ seed, params, questions, stats, warnings }
   *            questions[i] = { index, type, tokens, slot, result, answer,
   *                             operandCount, key, display, solution }
   * 注册后对应按钮自动变为可用状态，点击即调用 run(sheet)。
   * ---------------------------------------------------------------------- */
  var RESERVED_MODULES = [
    {
      key: 'print',
      label: '打印试卷',
      hint: '设置 A4 列数、字号与答案页',
      contract: 'FQ.registerModule("print", { run(sheet) {} })'
    },
    {
      key: 'quiz',
      label: '开始自测',
      hint: '在线自测 / 小对手竞速',
      contract: '自定义时长自测 / 10 题小对手竞速（已接入）'
    },
    {
      key: 'batch',
      label: '批量生成',
      hint: '生成 1–20 套并下载 ZIP',
      contract: 'FQ.registerModule("batch", { run(sheet) {} })'
    }
  ];

  var state = {
    params: null,
    sheet: null,
    showAnswers: false,
    cols: 3,
    modules: {},
    listeners: {},
    race: null,
    batch: null
  };

  var el = {};
  function $(id) { return document.getElementById(id); }

  /* ------------------------------ 事件总线 ------------------------------ */
  function on(evt, cb) {
    (state.listeners[evt] = state.listeners[evt] || []).push(cb);
    return function () { off(evt, cb); };
  }
  function off(evt, cb) {
    var list = state.listeners[evt] || [];
    var i = list.indexOf(cb);
    if (i >= 0) list.splice(i, 1);
  }
  function emit(evt, payload) {
    (state.listeners[evt] || []).slice().forEach(function (cb) {
      try { cb(payload); } catch (err) { console.error('[FQ] 监听器出错：', err); }
    });
  }

  /* -------------------------------- 提示 -------------------------------- */
  var toastTimer = null;
  function toast(msg, kind) {
    var node = el.toast;
    node.textContent = msg;
    node.className = 'toast toast--show' + (kind ? ' toast--' + kind : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { node.className = 'toast'; }, 4600);
  }

  /* ------------------------------- 在线自测 ------------------------------- */
  function formatTime(seconds) {
    var mins = Math.floor(seconds / 60);
    var secs = seconds % 60;
    return String(mins).padStart(2, '0') + ':' + String(secs).padStart(2, '0');
  }

  function readQuizHistory() {
    try {
      var value = window.localStorage.getItem(QUIZ_HISTORY_KEY);
      var records = value ? JSON.parse(value) : [];
      if (!Array.isArray(records)) throw new Error('自测记录格式无效');
      return records.filter(function (record) {
        return record && typeof record.date === 'string' &&
          Number.isInteger(record.correct) && Number.isInteger(record.total) &&
          record.total > 0 && record.correct >= 0 && record.correct <= record.total;
      }).slice(0, 10);
    } catch (err) {
      console.error('[FQ] 读取自测记录失败：', err);
      toast('无法读取本机自测记录：' + err.message, 'error');
      return [];
    }
  }

  function renderQuizHistory(records) {
    el.quizHistory.replaceChildren();
    if (!records.length) {
      var empty = document.createElement('li');
      empty.className = 'quiz-history__empty';
      empty.textContent = '完成一次自测后，成绩会保存在此浏览器。';
      el.quizHistory.appendChild(empty);
      return;
    }
    records.forEach(function (record) {
      var item = document.createElement('li');
      var date = new Date(record.date);
      item.textContent = (Number.isNaN(date.getTime()) ? record.date : date.toLocaleString('zh-CN')) +
        ' · ' + record.correct + '/' + record.total + ' 题正确' +
        (Number.isInteger(record.durationMinutes) ? ' · ' + record.durationMinutes + ' 分钟' : '');
      el.quizHistory.appendChild(item);
    });
  }

  function renderQuizQuestions(sheet) {
    el.quizQuestions.replaceChildren();
    sheet.questions.forEach(function (question, index) {
      var row = document.createElement('div');
      row.className = 'quiz-question';
      var text = document.createElement('span');
      text.className = 'quiz-question__text';
      text.textContent = question.index + '. ' + question.display;

      var input = document.createElement('input');
      input.className = 'quiz-question__answer';
      input.type = 'text';
      input.inputMode = 'numeric';
      input.pattern = '[0-9]*';
      input.autocomplete = 'off';
      input.dataset.questionIndex = String(index);
      input.setAttribute('aria-label', '第 ' + question.index + ' 题答案');
      input.addEventListener('input', updateQuizProgress);

      var feedback = document.createElement('span');
      feedback.className = 'quiz-question__feedback';
      feedback.setAttribute('aria-live', 'polite');
      row.appendChild(text);
      row.appendChild(input);
      row.appendChild(feedback);
      el.quizQuestions.appendChild(row);
    });
    el.quizQuestions.style.setProperty('--cols', String(state.cols));
  }

  function updateQuizProgress() {
    if (!state.quiz || state.quiz.finished) return;
    var inputs = Array.prototype.slice.call(el.quizQuestions.querySelectorAll('.quiz-question__answer'));
    var answered = 0;
    inputs.forEach(function (input) {
      if (input.value.trim()) answered++;
    });
    el.quizProgress.textContent = '已填写 ' + answered + '/' + inputs.length + ' 题 · 交卷后统一判分';
  }

  function finishQuiz() {
    if (!state.quiz || !state.quiz.started || state.quiz.finished) return;
    state.quiz.finished = true;
    clearInterval(state.quiz.timer);
    var inputs = Array.prototype.slice.call(el.quizQuestions.querySelectorAll('.quiz-question__answer'));
    var correct = 0;
    inputs.forEach(function (input) {
      var question = state.quiz.sheet.questions[Number(input.dataset.questionIndex)];
      var value = input.value.trim();
      var isCorrect = /^\d+$/.test(value) && Number(value) === question.answer;
      var feedback = input.parentNode.querySelector('.quiz-question__feedback');
      input.disabled = true;
      input.classList.remove('quiz-question__answer--correct', 'quiz-question__answer--incorrect');
      feedback.classList.remove('quiz-question__feedback--correct', 'quiz-question__feedback--incorrect');
      if (isCorrect) {
        correct++;
        input.classList.add('quiz-question__answer--correct');
        feedback.classList.add('quiz-question__feedback--correct');
        feedback.textContent = '正确';
      } else {
        input.classList.add('quiz-question__answer--incorrect');
        feedback.classList.add('quiz-question__feedback--incorrect');
        feedback.textContent = '答案：' + question.answer;
      }
    });

    var total = inputs.length;
    var record = {
      date: new Date().toISOString(),
      correct: correct,
      total: total,
      durationMinutes: state.quiz.durationMinutes
    };
    el.quizTimer.textContent = formatTime(state.quiz.remaining);
    el.quizProgress.textContent = '自测已结束 · 答对 ' + correct + '/' + total + ' 题';
    el.quizResult.textContent = '本次得分：' + correct + ' / ' + total +
      '（' + Math.round(correct * 100 / total) + ' 分）' +
      (state.quiz.remaining === 0 ? ' · 时间到' : '');
    el.quizResult.hidden = false;
    el.quizSubmit.hidden = true;
    el.quizRestart.hidden = false;

    var records = [record].concat(readQuizHistory()).slice(0, 10);
    renderQuizHistory(records);
    try {
      window.localStorage.setItem(QUIZ_HISTORY_KEY, JSON.stringify(records));
    } catch (err) {
      console.error('[FQ] 保存自测记录失败：', err);
      toast('本次成绩已显示，但无法保存到本机：' + err.message, 'error');
    }
  }

  function prepareQuiz(sheet) {
    if (!sheet || !sheet.questions || !sheet.questions.length) {
      throw new Error('当前没有可用于自测的题目，请先生成题目');
    }
    clearInterval(state.quiz && state.quiz.timer);
    clearRaceTimers();
    state.race = null;
    state.quiz = { sheet: sheet, remaining: 0, durationMinutes: null, finished: false, timer: null, started: false };
    el.quizQuestions.replaceChildren();
    renderQuizHistory(readQuizHistory());
    el.quizHistory.parentNode.hidden = false;
    el.quizTitle.textContent = '选择练习模式';
    el.quizSubtitle.textContent = '先选一种方式，再开始练习。';
    el.quizDuration.value = el.quizDuration.value || String(DEFAULT_QUIZ_DURATION_MINUTES);
    el.quizModeSelect.hidden = false;
    el.quizSetup.hidden = true;
    el.raceSetup.hidden = true;
    el.raceArena.hidden = true;
    el.quizStatus.hidden = true;
    el.quizQuestions.hidden = true;
    el.quizResult.hidden = true;
    el.quizSubmit.hidden = true;
    el.quizStart.hidden = false;
    el.quizRestart.hidden = true;
    if (!el.quizDialog.open) el.quizDialog.showModal();
    el.quizModeSelf.focus();
  }

  function startQuiz() {
    if (!state.quiz || state.quiz.started) return;
    var durationMinutes = Number(el.quizDuration.value);
    if (!Number.isInteger(durationMinutes) || durationMinutes < 1 ||
        durationMinutes > MAX_QUIZ_DURATION_MINUTES) {
      toast('自测时长请输入 1 到 ' + MAX_QUIZ_DURATION_MINUTES + ' 之间的整数分钟', 'warn');
      el.quizDuration.focus();
      return;
    }

    state.quiz.durationMinutes = durationMinutes;
    state.quiz.remaining = durationMinutes * 60;
    state.quiz.started = true;
    renderQuizQuestions(state.quiz.sheet);
    el.quizSetup.hidden = true;
    el.quizStatus.hidden = false;
    el.quizQuestions.hidden = false;
    el.quizTimer.textContent = formatTime(state.quiz.remaining);
    el.quizProgress.textContent = '已填写 0/' + state.quiz.sheet.questions.length + ' 题 · 交卷后统一判分';
    el.quizResult.hidden = true;
    el.quizSubmit.hidden = false;
    el.quizStart.hidden = true;
    el.quizRestart.hidden = true;
    el.quizQuestions.querySelector('.quiz-question__answer').focus();
    state.quiz.timer = setInterval(function () {
      if (!state.quiz || state.quiz.finished) return;
      state.quiz.remaining--;
      el.quizTimer.textContent = formatTime(state.quiz.remaining);
      if (state.quiz.remaining <= 0) finishQuiz();
    }, 1000);
  }

  function startQuizWithSheet(sheet) {
    prepareQuiz(sheet);
  }

  function restartQuiz() {
    if (state.quiz) prepareQuiz(state.quiz.sheet);
  }

  function showQuizSetup() {
    if (!state.quiz) return;
    el.quizModeSelect.hidden = true;
    el.quizSetup.hidden = false;
    el.raceSetup.hidden = true;
    el.quizTitle.textContent = '在线自测';
    el.quizSubtitle.textContent = '设置时长后，按自己的节奏完成当前题目。';
    el.quizDuration.focus();
  }

  function showRaceSetup() {
    if (!state.quiz) return;
    clearRaceTimers();
    state.race = null;
    el.quizModeSelect.hidden = true;
    el.quizSetup.hidden = true;
    el.raceSetup.hidden = false;
    el.raceArena.hidden = true;
    el.quizStatus.hidden = true;
    el.quizQuestions.hidden = true;
    el.quizResult.hidden = true;
    el.quizHistory.parentNode.hidden = true;
    el.quizTitle.textContent = '小对手竞速赛';
    el.quizSubtitle.textContent = '选好对手，准备开始比赛！';
    el.raceStart.focus();
  }

  function returnToModeSelection() {
    clearRaceTimers();
    state.race = null;
    el.quizModeSelect.hidden = false;
    el.raceSetup.hidden = true;
    el.raceArena.hidden = true;
    el.quizSetup.hidden = true;
    el.quizStatus.hidden = true;
    el.quizQuestions.hidden = true;
    el.quizResult.hidden = true;
    el.quizHistory.parentNode.hidden = false;
    el.quizTitle.textContent = '选择练习模式';
    el.quizSubtitle.textContent = '先选一种方式，再开始练习。';
    el.quizModeSelf.focus();
  }

  function formatRaceTime(milliseconds) {
    if (milliseconds == null) return '未完成';
    var totalSeconds = Math.floor(Math.max(0, milliseconds) / 1000);
    var tenths = Math.floor((Math.max(0, milliseconds) % 1000) / 100);
    if (totalSeconds < 60) return totalSeconds + '.' + tenths + ' 秒';
    return Math.floor(totalSeconds / 60) + ' 分 ' +
      String(totalSeconds % 60).padStart(2, '0') + '.' + tenths + ' 秒';
  }

  function updateRaceProgress() {
    var race = state.race;
    if (!race) return;
    el.racePlayerProgress.value = race.playerIndex;
    el.racePlayerProgress.textContent = race.playerIndex + '/' + RACE_QUESTION_COUNT;
    el.racePlayerCount.textContent = race.playerIndex + ' / ' + RACE_QUESTION_COUNT + ' 题';
    el.raceBotProgress.value = race.botIndex;
    el.raceBotProgress.textContent = race.botIndex + '/' + RACE_QUESTION_COUNT;
    el.raceBotCount.textContent = race.botIndex + ' / ' + RACE_QUESTION_COUNT + ' 题';
  }

  function showRaceQuestion() {
    var race = state.race;
    if (!race || race.playerFinishedAt != null) return;
    var question = race.sheet.questions[race.playerIndex];
    el.raceQuestionNumber.textContent = '第 ' + (race.playerIndex + 1) + ' / ' + RACE_QUESTION_COUNT + ' 题';
    el.raceQuestionExpression.textContent = question.display;
    el.raceAnswer.value = '';
    el.raceAnswer.disabled = false;
    el.raceAnswerSubmit.disabled = false;
    el.raceAnswerFeedback.textContent = '';
    el.raceAnswerFeedback.className = 'race-answer-feedback';
    el.raceQuestion.hidden = false;
    el.raceAnswer.focus();
  }

  function finishPlayerRace() {
    var race = state.race;
    if (!race || race.playerFinishedAt != null) return;
    race.playerFinishedAt = Date.now();
    el.raceQuestion.hidden = true;
    el.raceAnswer.disabled = true;
    el.raceAnswerSubmit.disabled = true;
    el.raceLive.textContent = race.botFinishedAt == null
      ? '你完成啦！看看小对手能不能追上……'
      : '双方都完成了，正在计算比赛结果。';
    resolveRaceIfReady();
  }

  function submitRaceAnswer() {
    var race = state.race;
    if (!race || race.finished || race.playerFinishedAt != null) return;
    if (Date.now() >= race.deadline) {
      finishRace();
      return;
    }
    var value = el.raceAnswer.value.trim();
    if (!/^\d+$/.test(value)) {
      el.raceAnswerFeedback.textContent = '请输入一个正整数答案。';
      el.raceAnswerFeedback.className = 'race-answer-feedback race-answer-feedback--wrong';
      el.raceAnswer.focus();
      return;
    }

    var question = race.sheet.questions[race.playerIndex];
    if (Number(value) !== question.answer) {
      el.raceAnswerFeedback.textContent = '还差一点，再算算看！';
      el.raceAnswerFeedback.className = 'race-answer-feedback race-answer-feedback--wrong';
      el.raceAnswer.select();
      return;
    }

    race.playerIndex++;
    updateRaceProgress();
    if (race.playerIndex === RACE_QUESTION_COUNT) {
      finishPlayerRace();
      return;
    }
    el.raceLive.textContent = '答对啦！继续加油，小对手正在做第 ' + (race.botIndex + 1) + ' 题。';
    showRaceQuestion();
  }

  function completeBotQuestion(race) {
    if (!race || state.race !== race || race.finished) return;
    if (Date.now() >= race.deadline) {
      finishRace();
      return;
    }
    race.botIndex++;
    updateRaceProgress();
    if (race.botIndex === RACE_QUESTION_COUNT) {
      race.botFinishedAt = Date.now();
      el.raceLive.textContent = race.playerFinishedAt == null
        ? '小对手完成啦！快继续作答，争取追上它！'
        : '双方都完成了，正在计算比赛结果。';
      resolveRaceIfReady();
      return;
    }
    scheduleBotQuestion(race);
  }

  function scheduleBotQuestion(race) {
    if (!race || state.race !== race || race.finished || race.botFinishedAt != null) return;
    var step = race.plan[race.botIndex];
    if (step.mistake) {
      race.botTimeout = setTimeout(function () {
        if (!state.race || state.race !== race || race.finished) return;
        el.raceLive.textContent = race.difficulty.name + ' 第 ' + step.questionIndex +
          ' 题算错了，正在检查……';
        race.botTimeout = setTimeout(function () { completeBotQuestion(race); }, step.retryMs);
      }, step.firstTryMs);
    } else {
      race.botTimeout = setTimeout(function () { completeBotQuestion(race); }, step.durationMs);
    }
  }

  function finishRace() {
    var race = state.race;
    if (!race || race.finished) return;
    race.finished = true;
    clearInterval(race.timer);
    clearTimeout(race.botTimeout);
    var result = RACE.judge({
      playerFinished: race.playerFinishedAt != null,
      botFinished: race.botFinishedAt != null,
      playerMs: race.playerFinishedAt == null ? null : race.playerFinishedAt - race.startedAt,
      botMs: race.botFinishedAt == null ? null : race.botFinishedAt - race.startedAt
    });
    var playerTime = formatRaceTime(race.playerFinishedAt == null ? null : race.playerFinishedAt - race.startedAt);
    var botTime = formatRaceTime(race.botFinishedAt == null ? null : race.botFinishedAt - race.startedAt);
    var messages = {
      player: '你赢啦！' + playerTime + '，战胜了' + race.difficulty.name + '（' + botTime + '）。',
      bot: race.difficulty.name + '先到终点！你用时 ' + playerTime + '，小对手用时 ' + botTime + '。',
      draw: race.playerFinishedAt == null && race.botFinishedAt == null
        ? '时间到！你和' + race.difficulty.name + '都还没完成，本局平局。'
        : '平局！你和' + race.difficulty.name + '用时相同：' + playerTime + '。'
    };
    el.raceTimer.textContent = race.deadline <= Date.now() ? '时间到' : '比赛结束';
    el.raceLive.hidden = true;
    el.raceQuestion.hidden = true;
    el.raceResult.textContent = messages[result];
    el.raceResult.className = 'race-result race-result--' + result;
    el.raceResult.hidden = false;
    el.raceResultActions.hidden = false;
    el.raceAnswer.disabled = true;
    el.raceAnswerSubmit.disabled = true;
    el.quizTitle.textContent = result === 'player' ? '比赛胜利！' : result === 'bot' ? '再接再厉！' : '平局！';
    el.quizSubtitle.textContent = '本局对手：' + race.difficulty.name + ' · 10 题竞速';
  }

  function resolveRaceIfReady() {
    var race = state.race;
    if (race && race.playerFinishedAt != null && race.botFinishedAt != null) finishRace();
  }

  function updateRaceClock(race) {
    if (!race || state.race !== race || race.finished) return;
    var remaining = Math.max(0, race.deadline - Date.now());
    el.raceTimer.textContent = formatTime(Math.ceil(remaining / 1000));
    if (remaining === 0) finishRace();
  }

  function startRace() {
    if (!state.quiz || state.race) return;
    var selected = document.querySelector('input[name="race-difficulty"]:checked');
    var difficulty = selected ? selected.value : 'turtle';
    var params = Object.assign({}, state.quiz.sheet.params, {
      count: RACE_QUESTION_COUNT,
      seed: 1 + Math.floor(Math.random() * 999999999),
      unique: false
    });
    var sheet = ENGINE.generateSheet(params);
    if (sheet.questions.length !== RACE_QUESTION_COUNT) {
      toast('当前参数无法生成完整的 10 道比赛题，请调整题型后重试。', 'error');
      return;
    }

    var plan = RACE.createBotPlan(difficulty, RACE_QUESTION_COUNT);
    var config = RACE.DIFFICULTIES[difficulty];
    var startedAt = Date.now();
    state.race = {
      sheet: sheet,
      difficulty: config,
      plan: plan,
      playerIndex: 0,
      botIndex: 0,
      startedAt: startedAt,
      deadline: startedAt + RACE_TIME_LIMIT_MS,
      playerFinishedAt: null,
      botFinishedAt: null,
      timer: null,
      botTimeout: null,
      finished: false
    };
    var race = state.race;

    el.quizSetup.hidden = true;
    el.raceSetup.hidden = true;
    el.quizStatus.hidden = true;
    el.quizQuestions.hidden = true;
    el.quizResult.hidden = true;
    el.quizHistory.parentNode.hidden = true;
    el.raceArena.hidden = false;
    el.raceQuestion.hidden = false;
    el.raceResult.hidden = true;
    el.raceResultActions.hidden = true;
    el.raceLive.hidden = false;
    el.quizTitle.textContent = '小对手竞速赛';
    el.quizSubtitle.textContent = '10 道题，2 分钟限时；答错需重答。';
    el.raceBotMascot.textContent = config.mascot;
    el.raceBotName.textContent = config.name;
    el.raceTimer.textContent = formatTime(RACE_TIME_LIMIT_MS / 1000);
    el.raceLive.textContent = '比赛开始！加油，争取比小对手更快！';
    el.raceAnswer.disabled = false;
    el.raceAnswerSubmit.disabled = false;
    updateRaceProgress();
    showRaceQuestion();
    race.timer = setInterval(function () { updateRaceClock(race); }, 100);
    scheduleBotQuestion(race);
  }

  function restartRace() {
    clearRaceTimers();
    state.race = null;
    el.raceArena.hidden = true;
    el.raceSetup.hidden = false;
    el.quizTitle.textContent = '小对手竞速赛';
    el.quizSubtitle.textContent = '选好对手，准备开始比赛！';
    el.quizHistory.parentNode.hidden = true;
    el.raceStart.focus();
  }

  function clearRaceTimers() {
    if (!state.race) return;
    clearInterval(state.race.timer);
    clearTimeout(state.race.botTimeout);
  }

  function closeQuiz() {
    if (el.quizDialog.open) el.quizDialog.close();
  }

  /* --------------------------- 打印与批量生成 --------------------------- */
  function openPrintDialog(sheet) {
    if (!sheet || !sheet.questions || !sheet.questions.length) {
      throw new Error('当前没有可打印的题目，请先生成题目');
    }
    state.exportSheet = sheet;
    el.printColumns.value = String(state.cols);
    el.printFontSize.value = '16';
    el.printAnswers.checked = true;
    if (!el.printDialog.open) el.printDialog.showModal();
    el.printColumns.focus();
  }

  function printSheet() {
    var fontSize = Number(el.printFontSize.value);
    if (!Number.isInteger(fontSize) || fontSize < 12 || fontSize > 24) {
      toast('题目字号请输入 12 到 24 之间的整数', 'warn');
      el.printFontSize.focus();
      return;
    }

    var html = EXPORTS.buildPrintDocument([state.exportSheet], {
      columns: Number(el.printColumns.value),
      fontSize: fontSize,
      includeAnswers: el.printAnswers.checked
    });
    var printWindow = window.open('', '_blank');
    if (!printWindow) {
      toast('浏览器拦截了打印窗口，请允许此页面打开弹出窗口后重试', 'error');
      return;
    }

    try {
      printWindow.document.open();
      printWindow.document.write(html);
      printWindow.document.close();
    } catch (err) {
      printWindow.close();
      toast('无法准备打印文档：' + err.message, 'error');
      return;
    }

    el.printDialog.close();
    printWindow.focus();
    setTimeout(function () {
      if (!printWindow.closed) printWindow.print();
    }, 350);
  }

  function renderBatchPreview() {
    var batch = state.batch;
    if (!batch || !batch.sheets.length) return;
    var sheet = batch.sheets[batch.index];
    el.batchPosition.textContent = '第 ' + (batch.index + 1) + ' / ' + batch.sheets.length + ' 套';
    el.batchPrev.disabled = batch.index === 0;
    el.batchNext.disabled = batch.index === batch.sheets.length - 1;
    el.batchDownload.disabled = false;
    el.batchPreview.replaceChildren();

    var meta = document.createElement('p');
    meta.className = 'batch-preview__meta';
    meta.textContent = '种子 ' + sheet.seed + ' · ' + sheet.questions.length + ' 题 · ' +
      sheet.params.maxValue + ' 以内加减';
    el.batchPreview.appendChild(meta);

    var questions = document.createElement('ol');
    questions.className = 'batch-preview__questions';
    sheet.questions.slice(0, 20).forEach(function (question) {
      var item = document.createElement('li');
      item.textContent = question.index + '. ' + question.display;
      questions.appendChild(item);
    });
    el.batchPreview.appendChild(questions);

    if (sheet.questions.length > 20) {
      var note = document.createElement('p');
      note.className = 'hint';
      note.textContent = '预览前 20 题；下载文件中包含全部 ' + sheet.questions.length + ' 题。';
      el.batchPreview.appendChild(note);
    }
    if (sheet.warnings && sheet.warnings.length) {
      var warning = document.createElement('p');
      warning.className = 'batch-preview__warning';
      warning.textContent = sheet.warnings.join('；');
      el.batchPreview.appendChild(warning);
    }
  }

  function generateBatch() {
    var count = Number(el.batchCount.value);
    if (!Number.isInteger(count) || count < 1 || count > 20) {
      toast('批量套数请输入 1 到 20 之间的整数', 'warn');
      el.batchCount.focus();
      return;
    }

    var source = state.batch.sourceSheet;
    var params = Object.assign({}, source.params);
    var sheets = [];
    for (var i = 0; i < count; i++) {
      var seed = ((source.seed - 1 + i) % 999999999) + 1;
      var sheet = ENGINE.generateSheet(Object.assign({}, params, { seed: seed }));
      if (!sheet.questions.length) {
        toast('第 ' + (i + 1) + ' 套未能生成题目，请调整题型或参数', 'error');
        return;
      }
      sheets.push(sheet);
    }

    state.batch.sheets = sheets;
    state.batch.index = 0;
    renderBatchPreview();
    toast('已生成 ' + sheets.length + ' 套试卷', 'ok');
  }

  function moveBatchPage(offset) {
    if (!state.batch || !state.batch.sheets.length) return;
    state.batch.index = Math.min(
      state.batch.sheets.length - 1,
      Math.max(0, state.batch.index + offset)
    );
    renderBatchPreview();
  }

  function downloadBatch() {
    if (!state.batch || !state.batch.sheets.length) {
      toast('请先生成批量试卷', 'warn');
      return;
    }
    try {
      var files = state.batch.sheets.map(function (sheet, index) {
        return {
          name: 'worksheet-' + String(index + 1).padStart(2, '0') + '-seed-' + sheet.seed + '.html',
          content: EXPORTS.buildPrintDocument([sheet], {
            columns: state.cols,
            fontSize: 16,
            includeAnswers: true
          })
        };
      });
      var archive = EXPORTS.buildZip(files);
      var blob = new Blob([archive], { type: 'application/zip' });
      var url = URL.createObjectURL(blob);
      var link = document.createElement('a');
      link.href = url;
      link.download = 'worksheets-seed-' + state.batch.sheets[0].seed + '.zip';
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
      toast('已开始下载 ' + files.length + ' 套试卷 ZIP', 'ok');
    } catch (err) {
      console.error('[FQ] 批量导出失败：', err);
      toast('批量导出失败：' + err.message, 'error');
    }
  }

  function openBatchDialog(sheet) {
    if (!sheet || !sheet.questions || !sheet.questions.length) {
      throw new Error('当前没有可用于批量生成的题目，请先生成题目');
    }
    state.batch = { sourceSheet: sheet, sheets: [], index: 0 };
    el.batchCount.value = '5';
    el.batchPosition.textContent = '尚未生成';
    el.batchPrev.disabled = true;
    el.batchNext.disabled = true;
    el.batchDownload.disabled = true;
    var empty = document.createElement('p');
    empty.className = 'hint';
    empty.textContent = '设置套数后点击“生成试卷”，可逐套预览并下载 ZIP。';
    el.batchPreview.replaceChildren(empty);
    if (!el.batchDialog.open) el.batchDialog.showModal();
    el.batchCount.focus();
  }

  /* ------------------------------ 参数读写 ------------------------------ */
  function collectParams() {
    var types = Array.prototype.slice.call(document.querySelectorAll('#types input[type=checkbox]'))
      .filter(function (c) { return c.checked; })
      .map(function (c) { return c.value; });
    return {
      types: types,
      count: Number(el.count.value),
      maxValue: Number(el.maxValue.value),
      operandCount: el.operandCount.value,
      allowParens: el.allowParens.checked,
      unique: el.unique.checked,
      maxFactor: 9,
      seed: Number(el.seed.value)
    };
  }

  function applyParamsToControls(params) {
    var p = ENGINE.normalizeParams(params || ENGINE.DEFAULT_PARAMS);
    Array.prototype.slice.call(document.querySelectorAll('#types input[type=checkbox]'))
      .forEach(function (c) { c.checked = p.types.indexOf(c.value) >= 0; });
    el.count.value = p.count;
    el.maxValue.value = String(p.maxValue);
    el.operandCount.value = String(p.operandCount);
    el.allowParens.checked = p.allowParens;
    el.unique.checked = p.unique;
    el.seed.value = p.seed;
  }

  /* ------------------------------- 渲染层 ------------------------------- */
  function exprHTML(q) {
    return q.tokens.map(function (tk) {
      if (tk === ENGINE.BLANK) return '<i class="blank" title="填空"></i>';
      if (tk === '(') return '<span class="paren">(</span>';
      if (tk === ')') return '<span class="paren">)</span>';
      if (tk === '=') return '<span class="eq">=</span>';
      if (ENGINE.isOperatorToken(tk)) return '<span class="op">' + ENGINE.symbolOf(tk) + '</span>';
      return '<span class="num">' + tk + '</span>';
    }).join('');
  }

  function metric(label, value, kind) {
    return '<span class="metric' + (kind ? ' metric--' + kind : '') + '">' +
      label + ' <b>' + value + '</b></span>';
  }

  function renderMetrics(sheet) {
    var report = ENGINE.validateSheet(sheet, sheet.params);
    var byType = Object.keys(report.byType).map(function (k) {
      return TYPE_LABELS[k] + ' ' + report.byType[k];
    }).join(' · ') || '—';

    var html = [
      metric('题量', sheet.questions.length + ' / ' + sheet.params.count),
      metric('随机种子', sheet.seed),
      metric('题型分布', byType),
      report.failed.length
        ? metric('约束校验', '失败 ' + report.failed.length + ' 题', 'bad')
        : metric('约束校验', '通过 ' + report.passed + '/' + report.total, 'ok'),
      metric('生成耗时', (sheet.elapsedMs != null ? sheet.elapsedMs + ' ms' : '—')),
      metric('去重丢弃', sheet.stats.duplicates + sheet.stats.discarded)
    ].join('');

    if (sheet.warnings.length) {
      html += '<p class="warnings">' + sheet.warnings.join('<br>') + '</p>';
    }
    el.metrics.innerHTML = html;
  }

  function renderPaper(sheet) {
    el.paper.style.setProperty('--cols', String(state.cols));

    var head = '<div class="paper__head">' +
      '<div class="paper__title">二年级四则运算 · ' + sheet.params.maxValue + ' 以内加减 + 表内乘除</div>' +
      '<div class="paper__meta">共 ' + sheet.questions.length + ' 题　姓名 __________　用时 ______</div>' +
      '</div>';

    var items = sheet.questions.map(function (q) {
      return '<div class="q" data-type="' + q.type + '">' +
        '<span class="q__no">' + q.index + '</span>' +
        '<span class="q__body">' + exprHTML(q) + '</span>' +
        (state.showAnswers ? '<span class="q__ans">' + q.answer + '</span>' : '') +
        '</div>';
    }).join('');

    el.paper.innerHTML = head + '<div class="paper__grid">' + items + '</div>';

    if (!sheet.questions.length) {
      el.paper.innerHTML = head + '<p class="hint">当前参数下没有生成出题目。</p>';
    }
  }

  /* ------------------------------- 出题 ------------------------------- */
  function generate() {
    var params = collectParams();
    if (!params.types.length) {
      toast('至少要保留一种题型', 'warn');
      return;
    }
    var t0 = (window.performance && performance.now) ? performance.now() : Date.now();
    state.params = params;
    var sheet = ENGINE.generateSheet(params);
    var t1 = (window.performance && performance.now) ? performance.now() : Date.now();
    sheet.elapsedMs = Math.max(0, Math.round(t1 - t0));
    state.sheet = sheet;

    renderMetrics(sheet);
    renderPaper(sheet);
    emit('sheet:generated', sheet);
  }

  /* ----------------------------- 模块接口 ----------------------------- */
  function moduleSpec(key) {
    for (var i = 0; i < RESERVED_MODULES.length; i++) {
      if (RESERVED_MODULES[i].key === key) return RESERVED_MODULES[i];
    }
    return null;
  }

  function buildActionBar() {
    el.actions.innerHTML = RESERVED_MODULES.map(function (m) {
      var impl = state.modules[m.key];
      return '<button class="btn btn--module" type="button" data-module="' + m.key + '"' +
        ' title="' + m.contract + '">' +
        '<span class="module-button__title">' + m.label + '</span>' +
        '<em class="badge' + (impl ? ' badge--ready' : '') + '">' + (impl ? '已接入' : '预留') + '</em>' +
        '<small>' + m.hint + '</small>' +
        '</button>';
    }).join('');
  }

  function registerModule(key, impl) {
    if (!moduleSpec(key)) throw new Error('未知模块：' + key + '（可用：print / quiz / batch）');
    if (!impl || typeof impl.run !== 'function') throw new Error('模块实现必须提供 run(sheet) 方法');
    state.modules[key] = impl;
    buildActionBar();
    emit('module:registered', { key: key, impl: impl });
    toast('模块「' + moduleSpec(key).label + '」已接入', 'ok');
  }

  function runModule(key) {
    var spec = moduleSpec(key);
    var impl = state.modules[key];
    if (!spec) return;
    if (!impl) {
      toast('「' + spec.label + '」尚未实现。预留接口：' + spec.contract, 'warn');
      return;
    }
    try {
      var result = impl.run(state.sheet, FQ);
      if (result && typeof result.then === 'function') {
        result.catch(function (err) { toast('「' + spec.label + '」执行出错：' + err.message, 'error'); });
      }
    } catch (err) {
      toast('「' + spec.label + '」执行出错：' + err.message, 'error');
    }
  }

  /* ------------------------------- 绑定 ------------------------------- */
  function bind() {
    el.types.addEventListener('change', function (e) {
      var checked = document.querySelectorAll('#types input[type=checkbox]:checked');
      if (!checked.length) {
        e.target.checked = true;
        toast('至少要保留一种题型', 'warn');
        return;
      }
      generate();
    });

    [el.count, el.maxValue, el.operandCount, el.allowParens, el.unique].forEach(function (node) {
      node.addEventListener('change', generate);
    });

    el.seed.addEventListener('change', generate);
    el.seed.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') generate();
    });

    el.reseed.addEventListener('click', function () {
      el.seed.value = String(1 + Math.floor(Math.random() * 999999999));
      generate();
    });

    el.regenerate.addEventListener('click', generate);

    el.showAnswers.addEventListener('change', function () {
      state.showAnswers = el.showAnswers.checked;
      if (state.sheet) renderPaper(state.sheet);
    });

    el.cols.addEventListener('change', function () {
      state.cols = Number(el.cols.value) || 3;
      if (state.sheet) renderPaper(state.sheet);
      if (state.quiz && !state.quiz.finished) {
        el.quizQuestions.style.setProperty('--cols', String(state.cols));
      }
    });

    el.quizSubmit.addEventListener('click', finishQuiz);
    el.printClose.addEventListener('click', function () { el.printDialog.close(); });
    el.printCancel.addEventListener('click', function () { el.printDialog.close(); });
    el.printConfirm.addEventListener('click', printSheet);
    el.batchClose.addEventListener('click', function () { el.batchDialog.close(); });
    el.batchCancel.addEventListener('click', function () { el.batchDialog.close(); });
    el.batchGenerate.addEventListener('click', generateBatch);
    el.batchPrev.addEventListener('click', function () { moveBatchPage(-1); });
    el.batchNext.addEventListener('click', function () { moveBatchPage(1); });
    el.batchDownload.addEventListener('click', downloadBatch);
    el.batchCount.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') generateBatch();
    });
    el.quizStart.addEventListener('click', startQuiz);
    el.quizModeSelf.addEventListener('click', showQuizSetup);
    el.quizModeRace.addEventListener('click', showRaceSetup);
    el.quizSetupBack.addEventListener('click', returnToModeSelection);
    el.quizDuration.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') startQuiz();
    });
    el.quizClose.addEventListener('click', closeQuiz);
    el.raceStart.addEventListener('click', startRace);
    el.raceBack.addEventListener('click', returnToModeSelection);
    el.raceAnswerSubmit.addEventListener('click', submitRaceAnswer);
    el.raceAnswer.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') submitRaceAnswer();
    });
    el.raceAgain.addEventListener('click', restartRace);
    el.quizRestart.addEventListener('click', function () {
      restartQuiz();
    });
    el.actions.addEventListener('click', function (e) {
      var button = e.target.closest('button[data-module]');
      if (button) runModule(button.dataset.module);
    });
    el.quizDialog.addEventListener('close', function () {
      clearInterval(state.quiz && state.quiz.timer);
      clearRaceTimers();
      state.quiz = null;
      state.race = null;
    });

    document.addEventListener('keydown', function (e) {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); generate(); }
    });
  }

  /* ------------------------------- 对外 API ------------------------------- */
  var FQ = {
    version: ENGINE.VERSION,
    engine: ENGINE,
    TYPE_LABELS: TYPE_LABELS,
    RESERVED_MODULES: RESERVED_MODULES,
    state: state,
    on: on,
    off: off,
    emit: emit,
    getSheet: function () { return state.sheet; },
    getParams: function () { return state.params; },
    regenerate: generate,
    registerModule: registerModule,
    setParams: function (patch) {
      applyParamsToControls(Object.assign({}, state.params || ENGINE.DEFAULT_PARAMS, patch || {}));
      generate();
      return state.sheet;
    }
  };
  window.FQ = FQ;

  /* ------------------------------- 启动 ------------------------------- */
  function init() {
    el = {
      types: document.getElementById('types'),
      count: $('count'),
      maxValue: $('maxValue'),
      operandCount: $('operandCount'),
      allowParens: $('allowParens'),
      unique: $('unique'),
      seed: $('seed'),
      reseed: $('reseed'),
      regenerate: $('regenerate'),
      showAnswers: $('showAnswers'),
      cols: $('cols'),
      metrics: $('metrics'),
      paper: $('paper'),
      actions: $('actionbar-buttons'),
      printDialog: $('print-dialog'),
      printClose: $('print-close'),
      printCancel: $('print-cancel'),
      printConfirm: $('print-confirm'),
      printColumns: $('print-columns'),
      printFontSize: $('print-font-size'),
      printAnswers: $('print-answers'),
      batchDialog: $('batch-dialog'),
      batchClose: $('batch-close'),
      batchCancel: $('batch-cancel'),
      batchCount: $('batch-count'),
      batchGenerate: $('batch-generate'),
      batchPosition: $('batch-position'),
      batchPrev: $('batch-prev'),
      batchNext: $('batch-next'),
      batchPreview: $('batch-preview'),
      batchDownload: $('batch-download'),
      quizDialog: $('quiz-dialog'),
      quizTitle: $('quiz-title'),
      quizSubtitle: $('quiz-subtitle'),
      quizModeSelect: $('quiz-mode-select'),
      quizModeSelf: $('quiz-mode-self'),
      quizModeRace: $('quiz-mode-race'),
      quizSetup: $('quiz-setup'),
      quizDuration: $('quiz-duration'),
      quizStart: $('quiz-start'),
      quizSetupBack: $('quiz-setup-back'),
      quizStatus: $('quiz-status'),
      quizQuestions: $('quiz-questions'),
      quizTimer: $('quiz-timer'),
      quizProgress: $('quiz-progress'),
      quizResult: $('quiz-result'),
      quizSubmit: $('quiz-submit'),
      quizClose: $('quiz-close'),
      quizRestart: $('quiz-restart'),
      quizHistory: $('quiz-history'),
      raceSetup: $('race-setup'),
      raceStart: $('race-start'),
      raceBack: $('race-back'),
      raceArena: $('race-arena'),
      raceTimer: $('race-timer'),
      racePlayerProgress: $('race-player-progress'),
      racePlayerCount: $('race-player-count'),
      raceBotMascot: $('race-bot-mascot'),
      raceBotName: $('race-bot-name'),
      raceBotProgress: $('race-bot-progress'),
      raceBotCount: $('race-bot-count'),
      raceLive: $('race-live'),
      raceQuestion: $('race-question'),
      raceQuestionNumber: $('race-question-number'),
      raceQuestionExpression: $('race-question-expression'),
      raceAnswer: $('race-answer'),
      raceAnswerSubmit: $('race-answer-submit'),
      raceAnswerFeedback: $('race-answer-feedback'),
      raceResult: $('race-result'),
      raceResultActions: $('race-result-actions'),
      raceAgain: $('race-again'),
      actionHint: $('actionbar-hint'),
      toast: $('toast'),
      engineVersion: $('engine-version')
    };

    el.engineVersion.textContent = '引擎 v' + ENGINE.VERSION;
    el.actionHint.textContent = '可打印当前试卷、自测或批量生成多套题。';

    state.modules.quiz = { run: startQuizWithSheet };
    state.modules.print = { run: openPrintDialog };
    state.modules.batch = { run: openBatchDialog };
    applyParamsToControls(ENGINE.DEFAULT_PARAMS);
    buildActionBar();
    bind();
    generate();

    console.info(
      '[FQ] 出题工作台 v' + ENGINE.VERSION + '\n' +
      '· FQ.getSheet() 取当前题目（含 params / questions / seed / stats）\n' +
      '· FQ.setParams({ maxValue: 20, types: ["arith"] }) 改参数并重新出题\n' +
      '· 在线自测已接入「开始自测」模块入口\n' +
      '· FQ.registerModule("print", { run(sheet) { ... } }) 可替换默认打印处理\n' +
      '· FQ.on("sheet:generated", sheet => {}) 监听重新出题'
    );
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();

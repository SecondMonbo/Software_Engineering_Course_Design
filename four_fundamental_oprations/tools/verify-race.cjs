'use strict';

const Race = require('../src/race.js');

let passed = 0;
const failures = [];

function check(condition, label) {
  if (condition) passed++;
  else failures.push(label);
}

function sequenceRandom(values) {
  let index = 0;
  return () => values[index++ % values.length];
}

for (const difficulty of ['turtle', 'dragon', 'god']) {
  const plan = Race.createBotPlan(difficulty, 10, sequenceRandom([0.1, 0.6, 0.3, 0.8]));
  check(plan.length === 10, difficulty + ' should plan one answer per question');
  check(plan.every((step) => Number.isInteger(step.durationMs) && step.durationMs > 0),
    difficulty + ' should use positive integer answer durations');
  check(plan.filter((step) => step.mistake).length <= 2,
    difficulty + ' should make no more than two intentional mistakes');
}

const fastPlan = Race.createBotPlan('god', 10, () => 0.8);
const slowPlan = Race.createBotPlan('turtle', 10, () => 0.8);
check(slowPlan.filter((step) => step.mistake).length === 2,
  'randomized mistake count should stay within the configured 0–2 range');
check(fastPlan.reduce((total, step) => total + step.durationMs, 0) <
  slowPlan.reduce((total, step) => total + step.durationMs, 0),
'god should be faster than turtle with the same random inputs');
check(new Set(slowPlan.filter((step) => step.mistake).map((step) => step.questionIndex)).size ===
  slowPlan.filter((step) => step.mistake).length,
'intentional mistakes should be assigned to different questions');
check(slowPlan.every((step) => step.durationMs === step.firstTryMs + step.retryMs),
  'mistake retries should be included in the bot finish time');

check(Race.judge({ playerFinished: true, botFinished: true, playerMs: 20000, botMs: 25000 }) === 'player',
  'faster player should win');
check(Race.judge({ playerFinished: true, botFinished: true, playerMs: 30000, botMs: 25000 }) === 'bot',
  'faster bot should win');
check(Race.judge({ playerFinished: true, botFinished: true, playerMs: 25000, botMs: 25000 }) === 'draw',
  'equal finish times should draw');
check(Race.judge({ playerFinished: true, botFinished: false, playerMs: 119000, botMs: null }) === 'player',
  'player should win when the bot runs out of time');
check(Race.judge({ playerFinished: false, botFinished: false, playerMs: null, botMs: null }) === 'draw',
  'neither finisher should draw at the time limit');

console.log('竞速规则验证');
console.log('通过断言：' + passed);
if (failures.length) {
  console.log('\n失败 ' + failures.length + ' 项：');
  failures.forEach((failure) => console.log('  ✗ ' + failure));
  process.exit(1);
}
console.log('竞速规则验证通过 ✓');

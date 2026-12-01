/* 固定题量限时竞速的机器人节奏与胜负判定。 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FQ_RACE = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var DIFFICULTIES = {
    turtle: {
      name: '做题龟',
      mascot: '🐢',
      description: '慢慢思考，适合热身',
      minMs: 7800,
      maxMs: 10500,
      retryMinMs: 1800,
      retryMaxMs: 3200
    },
    dragon: {
      name: '做题龙',
      mascot: '🐉',
      description: '速度适中，来场挑战',
      minMs: 5200,
      maxMs: 7600,
      retryMinMs: 1600,
      retryMaxMs: 2600
    },
    god: {
      name: '做题神',
      mascot: '✨',
      description: '火力全开，看看谁更快',
      minMs: 3400,
      maxMs: 5200,
      retryMinMs: 1200,
      retryMaxMs: 2200
    }
  };

  function randomIndex(random, length) {
    var value = Number(random());
    if (!Number.isFinite(value)) value = 0;
    return Math.min(length - 1, Math.max(0, Math.floor(value * length)));
  }

  function randomBetween(random, min, max) {
    return min + randomIndex(random, max - min + 1);
  }

  function createBotPlan(difficulty, count, random) {
    var config = DIFFICULTIES[difficulty];
    if (!config) throw new Error('未知机器人难度：' + difficulty);
    if (!Number.isInteger(count) || count < 1) throw new Error('题量必须是正整数');
    var nextRandom = typeof random === 'function' ? random : Math.random;
    var positions = Array.from({ length: count }, function (_, index) { return index; });
    for (var i = positions.length - 1; i > 0; i--) {
      var swap = randomIndex(nextRandom, i + 1);
      var value = positions[i];
      positions[i] = positions[swap];
      positions[swap] = value;
    }

    var mistakeCount = Math.min(count, randomIndex(nextRandom, 3));
    var mistakes = Object.create(null);
    positions.slice(0, mistakeCount).forEach(function (position) {
      mistakes[position] = true;
    });

    return Array.from({ length: count }, function (_, index) {
      var mistake = Boolean(mistakes[index]);
      var firstTryMs = randomBetween(nextRandom, config.minMs, config.maxMs);
      var retryMs = mistake ? randomBetween(nextRandom, config.retryMinMs, config.retryMaxMs) : 0;
      return {
        questionIndex: index + 1,
        firstTryMs: firstTryMs,
        retryMs: retryMs,
        durationMs: firstTryMs + retryMs,
        mistake: mistake
      };
    });
  }

  function judge(result) {
    if (result.playerFinished && result.botFinished) {
      if (result.playerMs < result.botMs) return 'player';
      if (result.botMs < result.playerMs) return 'bot';
      return 'draw';
    }
    if (result.playerFinished) return 'player';
    if (result.botFinished) return 'bot';
    return 'draw';
  }

  return {
    DIFFICULTIES: DIFFICULTIES,
    createBotPlan: createBotPlan,
    judge: judge
  };
});

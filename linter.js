/**
 * OneLint — core lint logic.
 *
 * Lints AI coding-agent instruction files (CLAUDE.md, .cursorrules,
 * AGENTS.md, .github/copilot-instructions.md, etc.) for structural and
 * language patterns that are known to degrade how reliably an agent
 * follows the file. Runs entirely on the input text passed to it — no
 * network calls, no storage.
 *
 * Usage:
 *   const { lint } = require('./linter.js');
 *   const result = lint(fileText);
 *   // result.score (0-100), result.grade ('A'-'F'), result.findings ([...])
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.OneLint = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var VAGUE_QUALIFIERS = [
    'try to', 'when possible', 'if you can', 'generally', 'usually',
    'as needed', 'where appropriate', 'as appropriate', 'if needed',
    'ideally', 'preferably'
  ];

  var PLACEHOLDER_PATTERNS = [
    /\bTODO\b/, /\bTBD\b/, /\bFIXME\b/, /\bXXX\b/,
    /<placeholder>/i, /\[insert\s/i, /lorem ipsum/i, /\{\{[^}]*\}\}/
  ];

  var POLARITY_WORDS = ['always', 'never'];

  function splitLines(text) {
    return text.split(/\r\n|\r|\n/);
  }

  function countHeaders(lines) {
    var count = 0;
    for (var i = 0; i < lines.length; i++) {
      if (/^\s{0,3}#{1,6}\s+\S/.test(lines[i])) count++;
    }
    return count;
  }

  function normalizeWords(str) {
    return str
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter(Boolean);
  }

  function sharedRunLength(a, b) {
    // Longest run of consecutive shared words between two word arrays.
    var best = 0;
    for (var i = 0; i < a.length; i++) {
      for (var j = 0; j < b.length; j++) {
        var run = 0;
        while (
          i + run < a.length &&
          j + run < b.length &&
          a[i + run] === b[j + run]
        ) {
          run++;
        }
        if (run > best) best = run;
      }
    }
    return best;
  }

  function findContradictions(lines) {
    var always = [];
    var never = [];
    lines.forEach(function (line, idx) {
      var lower = line.toLowerCase();
      if (/\balways\b/.test(lower)) {
        always.push({ idx: idx, words: normalizeWords(line) });
      }
      if (/\bnever\b/.test(lower)) {
        never.push({ idx: idx, words: normalizeWords(line) });
      }
    });
    var pairs = [];
    always.forEach(function (a) {
      never.forEach(function (n) {
        var run = sharedRunLength(a.words, n.words);
        if (run >= 3) {
          pairs.push({ alwaysLine: a.idx + 1, neverLine: n.idx + 1, sharedWords: run });
        }
      });
    });
    return pairs;
  }

  function findDuplicateLines(lines) {
    var seen = {};
    var duplicates = [];
    lines.forEach(function (line, idx) {
      var trimmed = line.trim();
      if (trimmed.length < 25) return; // ignore short/boilerplate lines
      var key = trimmed.toLowerCase();
      if (seen[key] !== undefined) {
        duplicates.push({ firstLine: seen[key] + 1, dupeLine: idx + 1, text: trimmed });
      } else {
        seen[key] = idx;
      }
    });
    return duplicates;
  }

  function countVagueQualifiers(text) {
    var lower = text.toLowerCase();
    var total = 0;
    var found = {};
    VAGUE_QUALIFIERS.forEach(function (phrase) {
      var re = new RegExp(phrase.replace(/\s+/g, '\\s+'), 'g');
      var matches = lower.match(re);
      if (matches) {
        total += matches.length;
        found[phrase] = matches.length;
      }
    });
    return { total: total, found: found };
  }

  function findPlaceholders(text) {
    var hits = [];
    PLACEHOLDER_PATTERNS.forEach(function (re) {
      var m = text.match(re);
      if (m) hits.push(m[0]);
    });
    return hits;
  }

  function lint(text, opts) {
    opts = opts || {};
    text = text || '';
    var lines = splitLines(text);
    var nonEmptyLines = lines.filter(function (l) { return l.trim().length > 0; });
    var charCount = text.length;
    var lineCount = lines.length;

    var findings = [];
    var score = 100;

    function addFinding(id, severity, message, evidence) {
      findings.push({ id: id, severity: severity, message: message, evidence: evidence || null });
      score -= severity === 'high' ? 15 : severity === 'medium' ? 8 : 4;
    }

    // 1. Length
    var LENGTH_WARN_CHARS = 12000;
    var LENGTH_HIGH_CHARS = 20000;
    if (charCount > LENGTH_HIGH_CHARS) {
      addFinding(
        'too-long',
        'high',
        'File is very long (' + charCount + ' characters). Long instruction ' +
          'files are more likely to be diluted or partially ignored; consider ' +
          'moving detail into linked docs and keeping this file to the essentials.',
        { charCount: charCount }
      );
    } else if (charCount > LENGTH_WARN_CHARS) {
      addFinding(
        'too-long',
        'medium',
        'File is on the long side (' + charCount + ' characters). Worth a pass ' +
          'to trim anything that is not load-bearing.',
        { charCount: charCount }
      );
    }

    // 2. Structure / headers
    var headerCount = countHeaders(lines);
    if (charCount > 2000 && headerCount === 0) {
      addFinding(
        'no-structure',
        'medium',
        'No markdown headers found in a file over 2000 characters. Section ' +
          'headers make it easier for both agents and humans to locate the ' +
          'rule that applies.',
        { headerCount: headerCount }
      );
    }

    // 3. Contradictory directives (always vs never with shared phrasing)
    var contradictions = findContradictions(lines);
    contradictions.forEach(function (pair) {
      addFinding(
        'possible-contradiction',
        'high',
        'Possible contradiction: line ' + pair.alwaysLine + ' uses "always" and ' +
          'line ' + pair.neverLine + ' uses "never" with overlapping wording. ' +
          'Please review — this may be an intentional exception, or leftover ' +
          'from an edit.',
        pair
      );
    });

    // 4. Placeholder / leftover text
    var placeholders = findPlaceholders(text);
    if (placeholders.length > 0) {
      addFinding(
        'leftover-placeholder',
        'high',
        'Leftover placeholder text found (' + placeholders.join(', ') + '). ' +
          'These get read as literal instructions by an agent.',
        { placeholders: placeholders }
      );
    }

    // 5. Vague qualifiers without concrete examples
    var vague = countVagueQualifiers(text);
    var hasExamples = /```/.test(text) || /\be\.g\.|\bfor example\b/i.test(text);
    if (vague.total >= 5 && !hasExamples) {
      addFinding(
        'vague-language',
        'medium',
        'Found ' + vague.total + ' vague qualifiers (e.g. "try to", "when ' +
          'possible") and no examples (no code fences or "e.g."/"for example"). ' +
          'Concrete examples anchor vague guidance far more reliably than prose ' +
          'alone.',
        vague.found
      );
    }

    // 6. Duplicate lines
    var duplicates = findDuplicateLines(lines);
    if (duplicates.length > 0) {
      addFinding(
        'duplicate-lines',
        'low',
        'Found ' + duplicates.length + ' near-duplicate line(s), e.g. line ' +
          duplicates[0].dupeLine + ' repeats line ' + duplicates[0].firstLine +
          '. Redundant lines cost context budget without adding information.',
        { duplicates: duplicates.slice(0, 5) }
      );
    }

    // 7. No examples at all in a substantial file
    if (charCount > 4000 && !hasExamples) {
      addFinding(
        'no-examples',
        'low',
        'No code fences or "e.g."/"for example" found in a substantial file. ' +
          'A concrete example for any non-obvious convention reduces ambiguity.',
        null
      );
    }

    if (score < 0) score = 0;
    if (score > 100) score = 100;

    var grade =
      score >= 90 ? 'A' :
      score >= 75 ? 'B' :
      score >= 60 ? 'C' :
      score >= 40 ? 'D' : 'F';

    return {
      score: score,
      grade: grade,
      stats: {
        charCount: charCount,
        lineCount: lineCount,
        nonEmptyLineCount: nonEmptyLines.length,
        headerCount: headerCount
      },
      findings: findings
    };
  }

  return { lint: lint };
});

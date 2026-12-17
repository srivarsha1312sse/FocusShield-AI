const fs = require('fs');
const path = require('path');

class TestResultStore {
  constructor(resultsDir) {
    this.resultsDir = resultsDir;
    fs.mkdirSync(this.resultsDir, { recursive: true });
    this.results = [];
    this.defects = [];
  }

  addResult(entry) {
    this.results.push({
      testCaseId: entry.testCaseId,
      module: entry.module,
      scenario: entry.scenario,
      steps: entry.steps,
      expectedResult: entry.expectedResult,
      actualResult: entry.actualResult,
      status: entry.status,
      durationMs: entry.durationMs || 0,
      executedAt: entry.executedAt || new Date().toISOString().replace('T', ' ').slice(0, 19),
      screenshot: entry.screenshot || '',
      errorDetails: entry.errorDetails || '',
      evidence: entry.evidence || '',
    });
  }

  addDefect(defect) {
    this.defects.push(defect);
  }

  save(filename = 'appium_results.json', extra = {}) {
    const outPath = path.join(this.resultsDir, filename);
    const payload = {
      executedAt: new Date().toISOString().replace('T', ' ').slice(0, 19),
      ...extra,
      results: this.results,
      defects: this.defects,
    };
    fs.writeFileSync(outPath, JSON.stringify(payload, null, 2), 'utf-8');
    return outPath;
  }
}

module.exports = { TestResultStore };

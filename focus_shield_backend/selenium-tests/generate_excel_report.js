const fs = require('fs');
const path = require('path');
const ExcelJS = require('exceljs');

const REPORTS_DIR = path.join(__dirname, 'reports');
const RESULTS_JSON = path.join(REPORTS_DIR, 'e2e_results.json');
const OUTPUT_XLSX = path.join(REPORTS_DIR, 'FocusShield_Node_Selenium_E2E_Report.xlsx');

function applyCellStyle(cell, { bold = false, color = '0F172A', bg = null, align = 'left', wrap = true, size = 10 } = {}) {
  cell.font = { name: 'Calibri', size, bold, color: { argb: `FF${color}` } };
  if (bg) {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: `FF${bg}` } };
  }
  cell.alignment = { horizontal: align, vertical: 'middle', wrapText: wrap };
  cell.border = {
    top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    right: { style: 'thin', color: { argb: 'FFCBD5E1' } }
  };
}

function addTitleBanner(ws, title, subtitle, colCount) {
  ws.mergeCells(1, 1, 1, colCount);
  ws.mergeCells(2, 1, 2, colCount);

  const c1 = ws.getCell(1, 1);
  c1.value = `FocusShield AI - ${title}`;
  c1.font = { name: 'Calibri', size: 15, bold: true, color: { argb: 'FFFFFFFF' } };
  c1.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
  c1.alignment = { horizontal: 'left', vertical: 'center', indent: 1 };
  ws.getRow(1).height = 30;

  const c2 = ws.getCell(2, 1);
  c2.value = subtitle;
  c2.font = { name: 'Calibri', size: 10, italic: true, color: { argb: 'FFCBD5E1' } };
  c2.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } };
  c2.alignment = { horizontal: 'left', vertical: 'center', indent: 1 };
  ws.getRow(2).height = 20;
}

async function generateExcelReport(dataInput = null) {
  fs.mkdirSync(REPORTS_DIR, { recursive: true });
  const data = dataInput || JSON.parse(fs.readFileSync(RESULTS_JSON, 'utf8'));
  const results = data.results || [];

  const total = results.length;
  const passed = results.filter(r => r.status === 'PASS').length;
  const failed = results.filter(r => r.status === 'FAIL').length;
  const blocked = results.filter(r => r.status === 'BLOCKED').length;
  const executed = passed + failed;
  const passPct = executed > 0 ? ((passed / executed) * 100).toFixed(1) : '0.0';
  const totalMs = results.reduce((acc, r) => acc + (r.durationMs || 0), 0);

  const wb = new ExcelJS.Workbook();
  wb.creator = 'FocusShield AI Node.js Selenium Suite';
  wb.created = new Date();

  // ------------------------------------------------------------------
  // Sheet 1: Executive Summary
  // ------------------------------------------------------------------
  const ws1 = wb.addWorksheet('Executive Summary');
  addTitleBanner(
    ws1,
    'Web Application Selenium E2E Report (Node.js)',
    `Executed: ${data.executedAt} | Target: ${data.webUrl} | Backend: ${data.apiUrl}`,
    5
  );

  const kpiHeaders = ['Metric', 'Value'];
  const kpiRows = [
    ['Project Name', 'FocusShield AI'],
    ['Test Runner', 'Node.js selenium-webdriver + ChromeDriver'],
    ['Target URL', data.webUrl],
    ['Execution Timestamp', data.executedAt],
    ['Total E2E Test Cases', total],
    ['Executed (PASS + FAIL)', executed],
    ['Passed', passed],
    ['Failed', failed],
    ['Blocked (Branded Chrome Policy)', blocked],
    ['Pass Rate of Executed Tests (%)', `${passPct}%`],
    ['Total Execution Time (s)', (totalMs / 1000).toFixed(2)]
  ];

  const hRow1 = ws1.getRow(4);
  kpiHeaders.forEach((h, idx) => {
    const cell = hRow1.getCell(idx + 1);
    cell.value = h;
    applyCellStyle(cell, { bold: true, color: 'FFFFFF', bg: '1E3A5F', align: 'center' });
  });
  hRow1.height = 24;

  kpiRows.forEach((rowVals, i) => {
    const r = ws1.getRow(5 + i);
    const bg = i % 2 === 1 ? 'F8FAFC' : 'FFFFFF';
    rowVals.forEach((v, cIdx) => {
      const cell = r.getCell(cIdx + 1);
      cell.value = v;
      let cellBg = bg;
      let cellColor = '0F172A';
      if (rowVals[0] === 'Passed' && cIdx === 1) {
        cellBg = 'C6EFCE';
        cellColor = '006100';
      } else if (rowVals[0] === 'Failed' && cIdx === 1 && Number(v) > 0) {
        cellBg = 'FFC7CE';
        cellColor = '9C0006';
      }
      applyCellStyle(cell, { bold: cIdx === 0 || cellBg !== bg, color: cellColor, bg: cellBg });
    });
    r.height = 22;
  });

  ws1.getColumn(1).width = 30;
  ws1.getColumn(2).width = 48;

  // ------------------------------------------------------------------
  // Sheet 2: E2E Test Cases
  // ------------------------------------------------------------------
  const ws2 = wb.addWorksheet('E2E Test Cases');
  addTitleBanner(ws2, 'End-to-End Test Case Details', 'Complete Web Application Verification Results', 10);

  const tcHeaders = [
    'Test Case ID', 'Module', 'Scenario', 'Steps', 'Expected Result',
    'Actual Result', 'Status', 'Duration (ms)', 'Executed At', 'Screenshot Evidence'
  ];
  const tcHeadRow = ws2.getRow(4);
  tcHeaders.forEach((h, i) => {
    const cell = tcHeadRow.getCell(i + 1);
    cell.value = h;
    applyCellStyle(cell, { bold: true, color: 'FFFFFF', bg: '1E3A5F', align: 'center' });
  });
  tcHeadRow.height = 26;

  results.forEach((tc, i) => {
    const r = ws2.getRow(5 + i);
    const zebra = i % 2 === 1 ? 'F8FAFC' : 'FFFFFF';
    const vals = [
      tc.testCaseId, tc.module, tc.scenario, tc.steps, tc.expectedResult,
      tc.actualResult, tc.status, tc.durationMs, tc.executedAt, tc.screenshot || '-'
    ];
    vals.forEach((v, cIdx) => {
      const cell = r.getCell(cIdx + 1);
      cell.value = v;
      if (cIdx === 6) {
        const isPass = v === 'PASS';
        const isBlocked = v === 'BLOCKED';
        applyCellStyle(cell, {
          bold: true,
          color: isPass ? '006100' : (isBlocked ? 'C65911' : '9C0006'),
          bg: isPass ? 'C6EFCE' : (isBlocked ? 'FCE4D6' : 'FFC7CE'),
          align: 'center'
        });
      } else {
        applyCellStyle(cell, { bg: zebra, align: cIdx === 7 ? 'right' : 'left' });
      }
    });
    r.height = 46;
  });

  ws2.views = [{ state: 'frozen', ySplit: 4 }];
  ws2.autoFilter = { from: 'A4', to: `J${4 + results.length}` };
  const widths2 = [15, 22, 34, 40, 34, 42, 12, 14, 21, 32];
  widths2.forEach((w, i) => { ws2.getColumn(i + 1).width = w; });

  // ------------------------------------------------------------------
  // Sheet 3: Module Analysis
  // ------------------------------------------------------------------
  const ws3 = wb.addWorksheet('Module Analysis');
  addTitleBanner(ws3, 'Module-wise E2E Analysis', 'Pass Rate & Average Execution Time per Module', 6);
  const modHeaders = ['Module', 'Total Cases', 'Passed', 'Failed', 'Pass Rate (%)', 'Avg Duration (ms)'];
  const mHeadRow = ws3.getRow(4);
  modHeaders.forEach((h, i) => {
    const cell = mHeadRow.getCell(i + 1);
    cell.value = h;
    applyCellStyle(cell, { bold: true, color: 'FFFFFF', bg: '1E3A5F', align: 'center' });
  });
  mHeadRow.height = 24;

  const modules = [...new Set(results.map(r => r.module))];
  modules.forEach((mod, idx) => {
    const sub = results.filter(r => r.module === mod);
    const mp = sub.filter(r => r.status === 'PASS').length;
    const mf = sub.filter(r => r.status === 'FAIL').length;
    const mPct = sub.length ? `${((mp / sub.length) * 100).toFixed(1)}%` : '0.0%';
    const avgDur = sub.length ? Math.round(sub.reduce((a, b) => a + (b.durationMs || 0), 0) / sub.length) : 0;
    const r = ws3.getRow(5 + idx);
    const bg = idx % 2 === 1 ? 'F8FAFC' : 'FFFFFF';
    [mod, sub.length, mp, mf, mPct, avgDur].forEach((v, cIdx) => {
      const cell = r.getCell(cIdx + 1);
      cell.value = v;
      applyCellStyle(cell, { bg, align: cIdx === 0 ? 'left' : 'center', bold: cIdx === 0 });
    });
    r.height = 22;
  });
  ws3.views = [{ state: 'frozen', ySplit: 4 }];
  [26, 14, 12, 12, 16, 18].forEach((w, i) => { ws3.getColumn(i + 1).width = w; });

  // ------------------------------------------------------------------
  // Sheet 4: Failures & Screenshots
  // ------------------------------------------------------------------
  const ws4 = wb.addWorksheet('Failures & Screenshots');
  addTitleBanner(ws4, 'Failed Cases & Screenshot Evidence', 'Failures Detected During Selenium Run', 5);
  const failHeaders = ['Test Case ID', 'Module', 'Scenario', 'Actual Error / Output', 'Screenshot'];
  const fHeadRow = ws4.getRow(4);
  failHeaders.forEach((h, i) => {
    const cell = fHeadRow.getCell(i + 1);
    cell.value = h;
    applyCellStyle(cell, { bold: true, color: 'FFFFFF', bg: '1E3A5F', align: 'center' });
  });
  fHeadRow.height = 24;

  const failures = results.filter(r => r.status === 'FAIL');
  if (failures.length === 0) {
    const r = ws4.getRow(5);
    ws4.mergeCells(5, 1, 5, 5);
    const cell = r.getCell(1);
    cell.value = 'All Node.js Selenium Web E2E test cases passed with 0 failures.';
    applyCellStyle(cell, { bold: true, color: '006100', bg: 'C6EFCE', align: 'center' });
    r.height = 26;
  } else {
    failures.forEach((tc, i) => {
      const r = ws4.getRow(5 + i);
      [tc.testCaseId, tc.module, tc.scenario, tc.actualResult, tc.screenshot || '-'].forEach((v, cIdx) => {
        const cell = r.getCell(cIdx + 1);
        cell.value = v;
        applyCellStyle(cell, { bg: 'FFC7CE', color: '9C0006' });
      });
      r.height = 42;
    });
  }
  [16, 22, 34, 48, 36].forEach((w, i) => { ws4.getColumn(i + 1).width = w; });

  await wb.xlsx.writeFile(OUTPUT_XLSX);
  return OUTPUT_XLSX;
}

if (require.main === module) {
  generateExcelReport()
    .then(out => console.log('Excel report generated:', out))
    .catch(err => {
      console.error('Excel report generation failed:', err);
      process.exit(1);
    });
}

module.exports = { generateExcelReport, OUTPUT_XLSX };

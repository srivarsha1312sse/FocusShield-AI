import json
import os
from datetime import datetime

import openpyxl
from openpyxl.chart import BarChart, LineChart, PieChart, Reference
from openpyxl.formatting.rule import CellIsRule
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter

ROOT_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
LOGS_DIR = os.path.join(os.path.dirname(__file__), "logs")
REPORTS_DIR = os.path.join(ROOT_DIR, "FocusShield_AI_Testing_Reports")
os.makedirs(REPORTS_DIR, exist_ok=True)

PROJECT_NAME = "FocusShield AI"
ENV_DESC = "Windows (Localhost) | Web :3000 | Node.js/SQLite :5000 | Flask AI/Groq :5001 | Chrome MV3 Extension"

# Palette
FILL_NAVY = PatternFill("solid", fgColor="0F172A")
FILL_SUB = PatternFill("solid", fgColor="1E293B")
FILL_HEADER = PatternFill("solid", fgColor="1E3A5F")
FILL_ZEBRA = PatternFill("solid", fgColor="F8FAFC")
FILL_WHITE = PatternFill("solid", fgColor="FFFFFF")
FILL_KPI = PatternFill("solid", fgColor="EFF6FF")

FILL_GREEN = PatternFill("solid", fgColor="C6EFCE")
FONT_GREEN = Font(name="Calibri", size=10, bold=True, color="006100")

FILL_RED = PatternFill("solid", fgColor="FFC7CE")
FONT_RED = Font(name="Calibri", size=10, bold=True, color="9C0006")

FILL_ORANGE = PatternFill("solid", fgColor="FCE4D6")
FONT_ORANGE = Font(name="Calibri", size=10, bold=True, color="C65911")

FILL_YELLOW = PatternFill("solid", fgColor="FFEB9C")
FONT_YELLOW = Font(name="Calibri", size=10, bold=True, color="9C6500")

FILL_BLUE = PatternFill("solid", fgColor="D9E1F2")
FONT_BLUE = Font(name="Calibri", size=10, bold=True, color="1F4E79")

THIN_BORDER = Border(
    left=Side(style="thin", color="CBD5E1"),
    right=Side(style="thin", color="CBD5E1"),
    top=Side(style="thin", color="CBD5E1"),
    bottom=Side(style="thin", color="CBD5E1"),
)

FONT_TITLE = Font(name="Calibri", size=15, bold=True, color="FFFFFF")
FONT_SUBTITLE = Font(name="Calibri", size=10, italic=True, color="CBD5E1")
FONT_TH = Font(name="Calibri", size=10, bold=True, color="FFFFFF")
FONT_TD = Font(name="Calibri", size=10, color="0F172A")
FONT_TD_BOLD = Font(name="Calibri", size=10, bold=True, color="0F172A")


def add_banner(ws, title, subtitle, max_cols=10):
    end_col = get_column_letter(max(max_cols, 6))
    ws.merge_cells(f"A1:{end_col}1")
    ws.merge_cells(f"A2:{end_col}2")
    ws["A1"] = f"{PROJECT_NAME} - {title}"
    ws["A1"].font = FONT_TITLE
    ws["A1"].fill = FILL_NAVY
    ws["A1"].alignment = Alignment(horizontal="left", vertical="center", indent=1)
    ws.row_dimensions[1].height = 30

    ws["A2"] = f"{subtitle} | Date: {datetime.now().strftime('%Y-%m-%d %H:%M')} | Env: {ENV_DESC}"
    ws["A2"].font = FONT_SUBTITLE
    ws["A2"].fill = FILL_SUB
    ws["A2"].alignment = Alignment(horizontal="left", vertical="center", indent=1)
    ws.row_dimensions[2].height = 20


def style_table(ws, header_row, headers, rows, freeze=True, auto_filter=True):
    for col_idx, h in enumerate(headers, start=1):
        c = ws.cell(row=header_row, column=col_idx, value=h)
        c.font = FONT_TH
        c.fill = FILL_HEADER
        c.border = THIN_BORDER
        c.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
    ws.row_dimensions[header_row].height = 26

    for r_offset, row_vals in enumerate(rows, start=1):
        r_idx = header_row + r_offset
        fill = FILL_ZEBRA if r_offset % 2 == 0 else FILL_WHITE
        max_lines = 1
        for col_idx, val in enumerate(row_vals, start=1):
            c = ws.cell(row=r_idx, column=col_idx, value=val)
            c.font = FONT_TD
            c.fill = fill
            c.border = THIN_BORDER
            c.alignment = Alignment(horizontal="left", vertical="top", wrap_text=True)
            txt = str(val or "")
            lines = max(txt.count("\n") + 1, (len(txt) // 42) + 1)
            if lines > max_lines:
                max_lines = lines
        ws.row_dimensions[r_idx].height = min(max(20, max_lines * 14), 110)

    if freeze:
        ws.freeze_panes = f"A{header_row + 1}"
    if auto_filter and rows:
        last_col = get_column_letter(len(headers))
        ws.auto_filter.ref = f"A{header_row}:{last_col}{header_row + len(rows)}"


def auto_fit_columns(ws, min_w=12, max_w=46):
    for col in ws.columns:
        col_letter = get_column_letter(col[0].column)
        longest = min_w
        for cell in col:
            if cell.row <= 2:
                continue
            val = str(cell.value or "")
            line_max = max((len(line) for line in val.split("\n")), default=0)
            if line_max + 3 > longest:
                longest = line_max + 3
        ws.column_dimensions[col_letter].width = min(longest, max_w)


def apply_status_cf(ws, cell_range):
    rules = [
        ('"PASS"', FILL_GREEN, FONT_GREEN),
        ('"Mitigated"', FILL_GREEN, FONT_GREEN),
        ('"FAIL"', FILL_RED, FONT_RED),
        ('"Confirmed"', FILL_RED, FONT_RED),
        ('"Critical"', FILL_RED, FONT_RED),
        ('"High"', FILL_RED, FONT_RED),
        ('"BLOCKED"', FILL_ORANGE, FONT_ORANGE),
        ('"Inconclusive"', FILL_ORANGE, FONT_ORANGE),
        ('"NOT IMPLEMENTED"', FILL_YELLOW, FONT_YELLOW),
        ('"Medium"', FILL_YELLOW, FONT_YELLOW),
        ('"Low"', FILL_BLUE, FONT_BLUE),
        ('"Informational"', FILL_BLUE, FONT_BLUE),
    ]
    for formula_val, fill, font in rules:
        ws.conditional_formatting.add(
            cell_range,
            CellIsRule(operator="equal", formula=[formula_val], fill=fill, font=font),
        )


def load_json(filename):
    path = os.path.join(LOGS_DIR, filename)
    with open(path, "r", encoding="utf-8") as f:
        return json.load(f)


# ==============================================================================
# REPORT 1: SELENIUM E2E REPORT
# ==============================================================================
def build_e2e_report(e2e_data):
    wb = openpyxl.Workbook()
    results = e2e_data["results"]
    defects = e2e_data["defects"]

    # Sheet 1: Test Summary
    ws1 = wb.active
    ws1.title = "Test Summary"
    add_banner(ws1, "Selenium End-to-End Test Report", "Executed via Python Selenium WebDriver + Chrome 158 + Pytest", 8)

    total = len(results)
    passed = sum(1 for r in results if r["status"] == "PASS")
    failed = sum(1 for r in results if r["status"] == "FAIL")
    blocked = sum(1 for r in results if r["status"] == "BLOCKED")
    not_impl = sum(1 for r in results if r["status"] == "NOT IMPLEMENTED")
    executed = passed + failed
    exec_pct = round((executed / total) * 100, 1) if total else 0.0
    pass_pct = round((passed / executed) * 100, 1) if executed else 0.0

    summary_rows = [
        ["Project Name", PROJECT_NAME],
        ["Execution Timestamp", e2e_data.get("executed_at", "")],
        ["Automation Stack", "Selenium 4.55.0 + ChromeDriver 158 + Pytest (Java/TestNG unavailable in environment)"],
        ["Total Test Cases", total],
        ["Executed Test Cases (PASS + FAIL)", executed],
        ["Passed", passed],
        ["Failed", failed],
        ["Blocked (Env/Device/Chrome Policy)", blocked],
        ["Not Implemented Features", not_impl],
        ["Execution Rate (%)", f"{exec_pct}%"],
        ["Pass Rate of Executed Tests (%)", f"{pass_pct}%"],
        ["Logged Defects", len(defects)],
    ]
    style_table(ws1, 4, ["Metric", "Value"], summary_rows, freeze=False, auto_filter=False)

    # Chart table for status distribution
    ws1["D4"] = "Status"
    ws1["E4"] = "Count"
    for c in (ws1["D4"], ws1["E4"]):
        c.font = FONT_TH
        c.fill = FILL_HEADER
        c.border = THIN_BORDER
    chart_rows = [("PASS", passed), ("FAIL", failed), ("BLOCKED", blocked), ("NOT IMPLEMENTED", not_impl)]
    for idx, (st, cnt) in enumerate(chart_rows, start=5):
        ws1.cell(idx, 4, st).border = THIN_BORDER
        ws1.cell(idx, 5, cnt).border = THIN_BORDER
    apply_status_cf(ws1, "D5:D8")

    pie = PieChart()
    pie.title = "E2E Execution Status Distribution"
    pie.add_data(Reference(ws1, min_col=5, min_row=4, max_row=8), titles_from_data=True)
    pie.set_categories(Reference(ws1, min_col=4, min_row=5, max_row=8))
    pie.width = 14
    pie.height = 9
    ws1.add_chart(pie, "D10")
    auto_fit_columns(ws1)

    # Sheet 2: Test Case Details
    ws2 = wb.create_sheet("Test Case Details")
    add_banner(ws2, "Selenium E2E Test Case Details", "All 6 Modules End-to-End Cases", 12)
    tc_headers = [
        "Test Case ID", "Module", "Test Scenario", "Test Steps", "Test Data",
        "Expected Result", "Actual Result", "Execution Status", "Execution Date",
        "Defect ID", "Severity", "Screenshot Evidence"
    ]
    tc_rows = [
        [
            r["test_case_id"], r["module"], r["test_scenario"], r["test_steps"], r["test_data"],
            r["expected_result"], r["actual_result"], r["status"], r["execution_date"],
            r["defect_id"] or "-", r["severity"], r["screenshot"] or "-"
        ]
        for r in results
    ]
    style_table(ws2, 4, tc_headers, tc_rows)
    apply_status_cf(ws2, f"H5:H{4 + len(tc_rows)}")
    apply_status_cf(ws2, f"K5:K{4 + len(tc_rows)}")
    auto_fit_columns(ws2)

    # Sheet 3: Failed Test Cases
    ws3 = wb.create_sheet("Failed Test Cases")
    add_banner(ws3, "Failed Test Cases", "Actual Defects Confirmed During Selenium E2E Execution", 8)
    fail_rows = [
        [r["test_case_id"], r["module"], r["test_scenario"], r["expected_result"], r["actual_result"], r["defect_id"], r["severity"], r["screenshot"] or "-"]
        for r in results if r["status"] == "FAIL"
    ]
    style_table(ws3, 4, ["Test Case ID", "Module", "Test Scenario", "Expected Result", "Actual Result", "Defect ID", "Severity", "Screenshot Evidence"], fail_rows)
    if fail_rows:
        apply_status_cf(ws3, f"G5:G{4 + len(fail_rows)}")
    auto_fit_columns(ws3)

    # Sheet 4: Defect Tracking
    ws4 = wb.create_sheet("Defect Tracking")
    add_banner(ws4, "E2E Defect Tracking Log", "Confirmed Defects Identified During Testing", 8)
    def_rows = [
        [d["defect_id"], d["module"], d["test_case_id"], d["title"], d["severity"], d["status"], d["description"], d["evidence"]]
        for d in defects
    ]
    style_table(ws4, 4, ["Defect ID", "Module", "Test Case ID", "Defect Title", "Severity", "Status", "Description", "Evidence"], def_rows)
    if def_rows:
        apply_status_cf(ws4, f"E5:E{4 + len(def_rows)}")
    auto_fit_columns(ws4)

    # Sheet 5: Module-wise Coverage
    ws5 = wb.create_sheet("Module-wise Coverage")
    add_banner(ws5, "Module-wise E2E Coverage", "Summary Breakdown Across All Six FocusShield Modules", 8)
    modules = []
    for r in results:
        if r["module"] not in modules:
            modules.append(r["module"])
    mod_rows = []
    for m in modules:
        sub = [r for r in results if r["module"] == m]
        p = sum(1 for r in sub if r["status"] == "PASS")
        fl = sum(1 for r in sub if r["status"] == "FAIL")
        bl = sum(1 for r in sub if r["status"] == "BLOCKED")
        ni = sum(1 for r in sub if r["status"] == "NOT IMPLEMENTED")
        ex = p + fl
        ex_pct = round((ex / len(sub)) * 100, 1) if sub else 0.0
        ps_pct = round((p / ex) * 100, 1) if ex else 0.0
        mod_rows.append([m, len(sub), p, fl, bl, ni, f"{ex_pct}%", f"{ps_pct}%"])
    style_table(ws5, 4, ["Module", "Total Cases", "PASS", "FAIL", "BLOCKED", "NOT IMPLEMENTED", "Executed %", "Pass % (Executed)"], mod_rows)

    bar = BarChart()
    bar.type = "col"
    bar.grouping = "stacked"
    bar.title = "Module-wise E2E Status"
    bar.add_data(Reference(ws5, min_col=3, max_col=6, min_row=4, max_row=4 + len(mod_rows)), titles_from_data=True)
    bar.set_categories(Reference(ws5, min_col=1, min_row=5, max_row=4 + len(mod_rows)))
    bar.width = 18
    bar.height = 10
    ws5.add_chart(bar, "A13")
    auto_fit_columns(ws5)

    out = os.path.join(REPORTS_DIR, "FocusShield_Selenium_E2E_Test_Report.xlsx")
    wb.save(out)
    return out


# ==============================================================================
# REPORT 2: SECURITY TEST REPORT
# ==============================================================================
def build_security_report(sec_data):
    wb = openpyxl.Workbook()
    findings = sec_data["findings"]

    # Sheet 1: Security Summary
    ws1 = wb.active
    ws1.title = "Security Summary"
    add_banner(ws1, "Application Security Assessment Report", "Authorized Local Security Audit (OWASP-Aligned)", 8)

    sev_levels = ["Critical", "High", "Medium", "Low", "Informational"]
    sev_counts = {s: sum(1 for f in findings if f["severity"] == s and f["status"] == "Confirmed") for s in sev_levels}
    mitigated = sum(1 for f in findings if f["status"] == "Mitigated")
    confirmed = sum(1 for f in findings if f["status"] == "Confirmed")

    sum_rows = [
        ["Project Name", PROJECT_NAME],
        ["Assessment Date", sec_data.get("executed_at", "")],
        ["Authorized Target", "Localhost (:3000, :5000, :5001), Extension MV3, Android Static Config"],
        ["Total Security Checks", len(findings)],
        ["Confirmed Vulnerabilities / Misconfigurations", confirmed],
        ["Mitigated / Verified Safe Controls", mitigated],
        ["Critical Confirmed", sev_counts["Critical"]],
        ["High Confirmed", sev_counts["High"]],
        ["Medium Confirmed", sev_counts["Medium"]],
        ["Low Confirmed", sev_counts["Low"]],
    ]
    style_table(ws1, 4, ["Security Metric", "Value"], sum_rows, freeze=False, auto_filter=False)

    ws1["D4"] = "Severity (Confirmed)"
    ws1["E4"] = "Count"
    for c in (ws1["D4"], ws1["E4"]):
        c.font = FONT_TH
        c.fill = FILL_HEADER
        c.border = THIN_BORDER
    for idx, sev in enumerate(sev_levels, start=5):
        ws1.cell(idx, 4, sev).border = THIN_BORDER
        ws1.cell(idx, 5, sev_counts[sev]).border = THIN_BORDER
    apply_status_cf(ws1, "D5:D9")

    bar = BarChart()
    bar.title = "Confirmed Findings by Severity"
    bar.add_data(Reference(ws1, min_col=5, min_row=4, max_row=9), titles_from_data=True)
    bar.set_categories(Reference(ws1, min_col=4, min_row=5, max_row=9))
    bar.width = 14
    bar.height = 9
    ws1.add_chart(bar, "D11")
    auto_fit_columns(ws1)

    # Sheet 2: Vulnerability Details
    ws2 = wb.create_sheet("Vulnerability Details")
    add_banner(ws2, "Security Findings & Vulnerability Details", "Evidence-Backed Findings Only", 10)
    v_headers = [
        "Vulnerability ID", "Vulnerability Name", "Affected Component", "Description",
        "Test Method", "Evidence", "Severity", "CVSS Score",
        "Recommended Fix", "Verification Status"
    ]
    v_rows = [
        [
            f["vuln_id"], f["name"], f["component"], f["description"],
            f["test_method"], f["evidence"], f["severity"], f["cvss_score"],
            f["recommendation"], f["status"]
        ]
        for f in findings
    ]
    style_table(ws2, 4, v_headers, v_rows)
    apply_status_cf(ws2, f"G5:G{4 + len(v_rows)}")
    apply_status_cf(ws2, f"J5:J{4 + len(v_rows)}")
    auto_fit_columns(ws2)

    # Sheet 3: OWASP Mapping
    ws3 = wb.create_sheet("OWASP Mapping")
    add_banner(ws3, "OWASP Top 10 (2021) Mapping", "Security Controls & Findings Mapped by Category", 6)
    owasp_rows = [
        [f["owasp_category"], f["vuln_id"], f["name"], f["severity"], f["status"], f["component"]]
        for f in findings
    ]
    style_table(ws3, 4, ["OWASP Category", "Vulnerability ID", "Finding Name", "Severity", "Status", "Affected Component"], owasp_rows)
    apply_status_cf(ws3, f"D5:E{4 + len(owasp_rows)}")
    auto_fit_columns(ws3)

    # Sheet 4: Risk Assessment
    ws4 = wb.create_sheet("Risk Assessment")
    add_banner(ws4, "Risk Assessment Matrix", "Qualitative Impact & Exploitability Evaluation", 6)
    risk_rows = []
    for f in findings:
        if f["status"] == "Mitigated":
            likelihood = "Low (Control Verified)"
            impact = "Low"
            priority = "Monitor"
        elif f["severity"] == "High":
            likelihood = "High (Local/Network Exposed)"
            impact = "High"
            priority = "P1 - Fix Before Public Deployment"
        elif f["severity"] == "Medium":
            likelihood = "Medium"
            impact = "Medium"
            priority = "P2 - Fix in Next Sprint"
        else:
            likelihood = "Low"
            impact = "Low"
            priority = "P3 - Hardening Backlog"
        risk_rows.append([f["vuln_id"], f["name"], f["severity"], likelihood, impact, priority])
    style_table(ws4, 4, ["Vulnerability ID", "Finding", "Severity", "Likelihood", "Impact", "Remediation Priority"], risk_rows)
    apply_status_cf(ws4, f"C5:C{4 + len(risk_rows)}")
    auto_fit_columns(ws4)

    # Sheet 5: Remediation Recommendations
    ws5 = wb.create_sheet("Remediation Recommendations")
    add_banner(ws5, "Security Remediation Roadmap", "Actionable Engineering Fixes", 5)
    rem_rows = [
        [f["vuln_id"], f["severity"], f["component"], f["name"], f["recommendation"]]
        for f in findings if f["status"] != "Mitigated"
    ]
    style_table(ws5, 4, ["Vulnerability ID", "Severity", "Component", "Issue", "Recommended Fix"], rem_rows)
    if rem_rows:
        apply_status_cf(ws5, f"B5:B{4 + len(rem_rows)}")
    auto_fit_columns(ws5)

    out = os.path.join(REPORTS_DIR, "FocusShield_Security_Test_Report.xlsx")
    wb.save(out)
    return out


# ==============================================================================
# REPORT 3: LOAD & PERFORMANCE REPORT
# ==============================================================================
def build_performance_report(perf_data):
    wb = openpyxl.Workbook()
    scenarios = perf_data["load_scenarios"]
    endpoints = perf_data["endpoint_benchmarks"]
    db_bench = perf_data["db_benchmarks"]

    # Sheet 1: Performance Summary
    ws1 = wb.active
    ws1.title = "Performance Summary"
    add_banner(ws1, "Load & Performance Test Report", "Python Concurrent Load Runner + JMeter .jmx Config (JMeter Binary Unavailable)", 9)

    total_reqs = sum(s["total_requests"] for s in scenarios)
    total_ok = sum(s["successful_requests"] for s in scenarios)
    total_429 = sum(s["rate_limited_429"] for s in scenarios)
    avg_all = round(sum(s["avg_ms"] for s in scenarios) / len(scenarios), 2) if scenarios else 0.0
    peak_rps = max((s["throughput_rps"] for s in scenarios), default=0.0)

    sum_rows = [
        ["Project Name", PROJECT_NAME],
        ["Execution Date", perf_data.get("executed_at", "")],
        ["Tooling", "Python ThreadPoolExecutor + requests.Session + psutil (Apache JMeter not installed; .jmx provided)"],
        ["Total Load/Stress Requests Executed", total_reqs],
        ["Total Successful Requests (HTTP 2xx)", total_ok],
        ["Total HTTP 429 Rate-Limited Responses", total_429],
        ["Mean Scenario Response Time (ms)", avg_all],
        ["Peak Observed Throughput (req/s)", peak_rps],
        ["Primary Concurrency Bottleneck", "express-rate-limit (max 100 req / 15 min per IP on /api/* triggers HTTP 429 during >=25 VU bursts)"],
    ]
    style_table(ws1, 4, ["Performance Metric", "Measured Value"], sum_rows, freeze=False, auto_filter=False)
    auto_fit_columns(ws1)

    # Sheet 2: Load Test Results
    ws2 = wb.create_sheet("Load Test Results")
    add_banner(ws2, "Load & Concurrency Test Results", "Baseline, 10 VUs, 25 VUs, 50 VUs, Stress & Stability Measurements", 15)
    l_headers = [
        "Scenario", "VUs", "Total Requests", "Successful (2xx)", "Failed",
        "HTTP 429 Rate-Limited", "Avg (ms)", "Min (ms)", "Max (ms)",
        "P90 (ms)", "P95 (ms)", "Throughput (req/s)", "Error Rate (%)",
        "CPU (%)", "Server Memory RSS (MB)"
    ]
    l_rows = [
        [
            s["scenario"], s["virtual_users"], s["total_requests"], s["successful_requests"],
            s["failed_requests"], s["rate_limited_429"], s["avg_ms"], s["min_ms"],
            s["max_ms"], s["p90_ms"], s["p95_ms"], s["throughput_rps"],
            s["error_rate_pct"], s["cpu_pct"], s["server_rss_mb"]
        ]
        for s in scenarios
    ]
    style_table(ws2, 4, l_headers, l_rows)

    # Charts on Load Test Results
    c1 = BarChart()
    c1.title = "Average & P95 Response Time (ms)"
    c1.add_data(Reference(ws2, min_col=7, max_col=7, min_row=4, max_row=4 + len(l_rows)), titles_from_data=True)
    c1.add_data(Reference(ws2, min_col=11, max_col=11, min_row=4, max_row=4 + len(l_rows)), titles_from_data=True)
    c1.set_categories(Reference(ws2, min_col=1, min_row=5, max_row=4 + len(l_rows)))
    c1.width = 16
    c1.height = 9
    ws2.add_chart(c1, "A14")

    c2 = BarChart()
    c2.title = "Throughput (req/s) & Error Rate (%)"
    c2.add_data(Reference(ws2, min_col=12, max_col=13, min_row=4, max_row=4 + len(l_rows)), titles_from_data=True)
    c2.set_categories(Reference(ws2, min_col=1, min_row=5, max_row=4 + len(l_rows)))
    c2.width = 16
    c2.height = 9
    ws2.add_chart(c2, "I14")
    auto_fit_columns(ws2)

    # Sheet 3: Response Time Analysis
    ws3 = wb.create_sheet("Response Time Analysis")
    add_banner(ws3, "Response Time Percentile Breakdown", "Min, Avg, P90, P95, Max Latency Comparison", 7)
    rt_rows = [[s["scenario"], s["virtual_users"], s["min_ms"], s["avg_ms"], s["p90_ms"], s["p95_ms"], s["max_ms"]] for s in scenarios]
    style_table(ws3, 4, ["Scenario", "VUs", "Min (ms)", "Avg (ms)", "P90 (ms)", "P95 (ms)", "Max (ms)"], rt_rows)
    line = LineChart()
    line.title = "Response Time Distribution Across Load Scenarios (ms)"
    line.add_data(Reference(ws3, min_col=4, max_col=6, min_row=4, max_row=4 + len(rt_rows)), titles_from_data=True)
    line.set_categories(Reference(ws3, min_col=1, min_row=5, max_row=4 + len(rt_rows)))
    line.width = 18
    line.height = 10
    ws3.add_chart(line, "A14")
    auto_fit_columns(ws3)

    # Sheet 4: Stress Test Results (incl DB tests & high VU stress)
    ws4 = wb.create_sheet("Stress Test Results")
    add_banner(ws4, "Stress, Stability & SQLite Database Tests", "Concurrent DB Read/Write & Burst Rate-Limit Behavior", 11)
    stress_items = [s for s in scenarios if "25" in s["scenario"] or "50" in s["scenario"] or "Stress" in s["scenario"] or "Stability" in s["scenario"]] + db_bench
    st_rows = [
        [
            s["scenario"], s["virtual_users"], s["total_requests"], s["successful_requests"],
            s["failed_requests"], s["rate_limited_429"], s["avg_ms"], s["p95_ms"],
            s["throughput_rps"], s["error_rate_pct"], json.dumps(s["status_breakdown"])
        ]
        for s in stress_items
    ]
    style_table(ws4, 4, ["Test", "VUs", "Total", "Success", "Failed", "429 Count", "Avg (ms)", "P95 (ms)", "RPS", "Error %", "HTTP Status Breakdown"], st_rows)
    auto_fit_columns(ws4)

    # Sheet 5: API Performance
    ws5 = wb.create_sheet("API Performance")
    add_banner(ws5, "Endpoint-Level API Response Benchmarks", "Measured Single-User Sequential Latencies per API Route", 10)
    ep_rows = [
        [
            e["scenario"], e["total_requests"], e["successful_requests"], e["failed_requests"],
            e["avg_ms"], e["min_ms"], e["max_ms"], e["p90_ms"], e["p95_ms"], e["throughput_rps"]
        ]
        for e in endpoints
    ]
    style_table(ws5, 4, ["Endpoint", "Requests", "Success", "Failed", "Avg (ms)", "Min (ms)", "Max (ms)", "P90 (ms)", "P95 (ms)", "RPS"], ep_rows)
    auto_fit_columns(ws5)

    # Sheet 6: Performance Recommendations
    ws6 = wb.create_sheet("Performance Recommendations")
    add_banner(ws6, "Performance Optimization Recommendations", "Based on Measured Bottlenecks", 4)
    perf_recs = [
        ["P1", "Node.js Rate Limiting", "Move /api/health outside global 100 req / 15m limiter and tune per-route rate limits (strict on /auth/login, higher burst on /distractions and /sessions).", "Eliminates false 429 errors during legitimate multi-tab dashboard use & health checks."],
        ["P2", "Python Flask AI Service", "Run Flask behind Gunicorn/Waitress WSGI server instead of Werkzeug single-process dev server and add request timeouts in analyticsController.js.", "Prevents blocking and improves concurrent AI request throughput."],
        ["P3", "SQLite Concurrency", "Enable SQLite WAL mode (PRAGMA journal_mode=WAL;) in db.js for non-blocking concurrent reads alongside session writes.", "Reduces write contention under concurrent multi-user traffic."],
        ["P4", "Web Static Assets", "Serve focus_shield_web behind Express or Nginx with gzip compression and explicit cache headers instead of Python http.server.", "Faster initial page load and proper security/caching headers."],
    ]
    style_table(ws6, 4, ["Priority", "Component", "Recommendation", "Expected Impact"], perf_recs)
    auto_fit_columns(ws6)

    out = os.path.join(REPORTS_DIR, "FocusShield_Load_Performance_Test_Report.xlsx")
    wb.save(out)
    return out


# ==============================================================================
# REPORT 4: OVERALL TESTING REPORT
# ==============================================================================
def build_overall_report(e2e_data, sec_data, perf_data):
    wb = openpyxl.Workbook()
    results = e2e_data["results"]
    defects = e2e_data["defects"]
    findings = sec_data["findings"]
    scenarios = perf_data["load_scenarios"]

    total_e2e = len(results)
    p = sum(1 for r in results if r["status"] == "PASS")
    fl = sum(1 for r in results if r["status"] == "FAIL")
    bl = sum(1 for r in results if r["status"] == "BLOCKED")
    ni = sum(1 for r in results if r["status"] == "NOT IMPLEMENTED")
    ex = p + fl
    exec_pct = round((ex / total_e2e) * 100, 1) if total_e2e else 0.0
    pass_pct = round((p / ex) * 100, 1) if ex else 0.0

    # Sheet 1: Executive Summary
    ws1 = wb.active
    ws1.title = "Executive Summary"
    add_banner(ws1, "Overall Software Quality & Testing Report", "Consolidated E2E, Security, and Load/Performance Assessment", 6)

    exec_rows = [
        ["Project Overview", "FocusShield AI: 5-module productivity & distraction-blocking platform (Web, Node/SQLite API, Python/Groq AI, Chrome MV3 Extension, Android Compose)."],
        ["Testing Scope", "6 Core Functional Modules (Web/Backend/Extension/AI live; Android marked BLOCKED without ADB), OWASP Security Checks, and Concurrency/Load Testing."],
        ["Testing Environment", ENV_DESC],
        ["Testing Methodology", "Selenium 4 + Pytest E2E, Evidence-based Security Assessment + npm audit, Multi-threaded Load/Stress Testing + psutil telemetry."],
        ["Total Functional E2E Cases", total_e2e],
        ["Passed Test Cases", p],
        ["Failed Test Cases (Real Bugs Caught)", fl],
        ["Blocked Test Cases (Android ADB / Chrome Policy)", bl],
        ["Not Implemented Features (Honest Gap)", ni],
        ["Test Execution Rate (Executed / Total)", f"{exec_pct}% ({ex}/{total_e2e})"],
        ["Pass Percentage (Passed / Executed)", f"{pass_pct}% ({p}/{ex})"],
        ["Confirmed Security Findings", sum(1 for f in findings if f["status"] == "Confirmed")],
        ["Load Scenarios Executed", len(scenarios)],
        ["Final Quality Assessment", "CONDITIONAL PASS (Web Core & Blocklist Ready; Fix DEF-001/002, Socket.IO Auth, Flask Debug Mode, and Android Timer Bug Before Production)"],
    ]
    style_table(ws1, 4, ["Section", "Summary"], exec_rows, freeze=False, auto_filter=False)
    auto_fit_columns(ws1)

    # Sheet 2: Module-wise Results
    ws2 = wb.create_sheet("Module-wise Results")
    add_banner(ws2, "Module-wise Testing Summary", "Consolidated Coverage & Quality Across 6 Modules", 8)
    modules = []
    for r in results:
        if r["module"] not in modules:
            modules.append(r["module"])
    m_rows = []
    for m in modules:
        sub = [r for r in results if r["module"] == m]
        mp = sum(1 for r in sub if r["status"] == "PASS")
        mfl = sum(1 for r in sub if r["status"] == "FAIL")
        mbl = sum(1 for r in sub if r["status"] == "BLOCKED")
        mni = sum(1 for r in sub if r["status"] == "NOT IMPLEMENTED")
        mex = mp + mfl
        m_rows.append([m, len(sub), mp, mfl, mbl, mni, f"{round((mex / len(sub)) * 100, 1)}%", f"{round((mp / mex) * 100, 1) if mex else 0.0}%"])
    style_table(ws2, 4, ["Module", "Total", "PASS", "FAIL", "BLOCKED", "NOT IMPLEMENTED", "Executed %", "Pass % (Executed)"], m_rows)
    bar = BarChart()
    bar.type = "col"
    bar.grouping = "stacked"
    bar.title = "Module-wise Execution Breakdown"
    bar.add_data(Reference(ws2, min_col=3, max_col=6, min_row=4, max_row=4 + len(m_rows)), titles_from_data=True)
    bar.set_categories(Reference(ws2, min_col=1, min_row=5, max_row=4 + len(m_rows)))
    bar.width = 18
    bar.height = 10
    ws2.add_chart(bar, "A13")
    auto_fit_columns(ws2)

    # Sheet 3: Test Execution Summary
    ws3 = wb.create_sheet("Test Execution Summary")
    add_banner(ws3, "Cross-Suite Execution Summary", "All E2E, Security, and Performance Executions", 7)
    suite_rows = [
        ["Selenium E2E (6 Modules)", total_e2e, p, fl, bl, ni, f"{pass_pct}% of executed"],
        ["Security Assessment", len(findings), sum(1 for f in findings if f["status"] == "Mitigated"), sum(1 for f in findings if f["status"] == "Confirmed"), 0, 0, f"{sum(1 for f in findings if f['status'] == 'Confirmed')} confirmed findings"],
        ["Load & Performance", len(scenarios) + len(perf_data["endpoint_benchmarks"]) + len(perf_data["db_benchmarks"]),
         sum(1 for s in scenarios + perf_data["endpoint_benchmarks"] + perf_data["db_benchmarks"] if s["error_rate_pct"] == 0),
         sum(1 for s in scenarios + perf_data["endpoint_benchmarks"] + perf_data["db_benchmarks"] if s["error_rate_pct"] > 0),
         0, 0, "Failures caused by HTTP 429 rate-limiter threshold (>=25 VUs)"],
    ]
    style_table(ws3, 4, ["Test Suite", "Total Checks", "Pass / Mitigated", "Fail / Confirmed / 429", "Blocked", "Not Implemented", "Notes"], suite_rows)
    auto_fit_columns(ws3)

    # Sheet 4: Defect Summary
    ws4 = wb.create_sheet("Defect Summary")
    add_banner(ws4, "Consolidated Defect & Severity Distribution", "Functional Defects + Code Audit Findings", 6)
    all_defects = [
        [d["defect_id"], d["module"], d["severity"], d["title"], d["status"], d["evidence"]]
        for d in defects
    ] + [
        ["DEF-AND-001", "Android FocusTimerService (Static)", "High", "Completed focus sessions save duration=0 in Room DB (FocusTimerService.kt:146)", "Open (Static Audit)", "timeRemainingSec.value / 60L evaluates to 0 upon session completion."],
        ["DEF-AND-002", "Android Navigation (Static)", "Low", "FocusTimerScreen onLogout callback is empty no-op (AppNavigation.kt:158)", "Open (Static Audit)", "onLogout = {} wired in NavHost."],
    ]
    style_table(ws4, 4, ["Defect ID", "Module / Component", "Severity", "Summary", "Status", "Evidence"], all_defects)
    apply_status_cf(ws4, f"C5:C{4 + len(all_defects)}")
    auto_fit_columns(ws4)

    # Sheet 5: Security Summary
    ws5 = wb.create_sheet("Security Summary")
    add_banner(ws5, "Security Assessment Summary", "Summary of Verified Controls and Confirmed Risks", 6)
    sec_rows = [[f["vuln_id"], f["name"], f["severity"], f["cvss_score"], f["status"], f["component"]] for f in findings]
    style_table(ws5, 4, ["Vulnerability ID", "Name", "Severity", "CVSS", "Status", "Component"], sec_rows)
    apply_status_cf(ws5, f"C5:C{4 + len(sec_rows)}")
    apply_status_cf(ws5, f"E5:E{4 + len(sec_rows)}")
    auto_fit_columns(ws5)

    # Sheet 6: Performance Summary
    ws6 = wb.create_sheet("Performance Summary")
    add_banner(ws6, "Performance & Load Summary", "Throughput, Latency, and Error Rates", 9)
    p_rows = [
        [s["scenario"], s["virtual_users"], s["total_requests"], s["successful_requests"], s["rate_limited_429"], s["avg_ms"], s["p95_ms"], s["throughput_rps"], s["error_rate_pct"]]
        for s in scenarios
    ]
    style_table(ws6, 4, ["Scenario", "VUs", "Requests", "Success", "429s", "Avg (ms)", "P95 (ms)", "RPS", "Error %"], p_rows)
    auto_fit_columns(ws6)

    # Sheet 7: Final Assessment
    ws7 = wb.create_sheet("Final Assessment")
    add_banner(ws7, "Final Quality & Readiness Assessment", "Production Readiness Decision & Next Actions", 4)
    final_rows = [
        ["Web Dashboard & Manage Distractions", "Ready for Demo / Staging", "PASS (Core UI, blocklist persistence, timer, charts, AI coach work cleanly). Fix XSS innerHTML escaping & mocked screen time before public launch.", "P2"],
        ["Node.js Backend & SQLite", "Conditional", "All core endpoints work cleanly under normal load. Fix Socket.IO JWT auth, validate duration > 0 (DEF-001), enable SQLite WAL, tune rate limits.", "P1"],
        ["Python Flask AI Service", "Conditional", "Groq integration (openai/gpt-oss-20b) responds in ~0.7-1.0s. Disable debug=True on 0.0.0.0 and reject empty /chat prompts (DEF-002).", "P1"],
        ["Chrome Extension (MV3)", "Ready for Local Use", "Blocks websites & aliases reliably during active focus sessions. Note Selenium headless branded Chrome restricts --load-extension.", "P3"],
        ["Schedule Management & Web Push", "Not Implemented", "Schedule creation/editing/activation and Browser Notification API are absent from codebase and flagged honestly as NOT IMPLEMENTED.", "Backlog"],
        ["Android App (focus_shield)", "Blocked (Device) / Fix Required", "No ADB/device available for execution. Static audit fixed hardcoded Groq key; fix FocusTimerService duration=0 bug before APK release.", "P1"],
    ]
    style_table(ws7, 4, ["Component / Area", "Verdict", "Assessment Details", "Priority"], final_rows)
    auto_fit_columns(ws7)

    out = os.path.join(REPORTS_DIR, "FocusShield_Overall_Testing_Report.xlsx")
    wb.save(out)
    return out


if __name__ == "__main__":
    e2e_data = load_json("e2e_results.json")
    sec_data = load_json("security_results.json")
    perf_data = load_json("performance_results.json")

    paths = [
        build_e2e_report(e2e_data),
        build_security_report(sec_data),
        build_performance_report(perf_data),
        build_overall_report(e2e_data, sec_data, perf_data),
    ]
    for p in paths:
        wb_check = openpyxl.load_workbook(p)
        print(f"VERIFIED WORKBOOK: {p} | Sheets: {wb_check.sheetnames}")

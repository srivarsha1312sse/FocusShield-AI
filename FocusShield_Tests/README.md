# FocusShield AI – Automated QA, Security, Performance & Reporting Suite

This folder contains the automated End-to-End (Selenium + Pytest), Application Security, Load/Performance, and Excel Report Generation suites for **FocusShield AI**.

## Folder Structure

- `test_e2e_selenium.py` — Selenium WebDriver + Pytest E2E suite covering all 6 core modules (`App & Website Blocking`, `Focus Session`, `Notifications`, `Schedule Management`, `AI Distraction Detection`, `Usage Analytics`).
- `test_security.py` — Local security assessment covering Werkzeug debug exposure, unauthenticated Socket.IO room joining, JWT revocation/alg=none checks, SQLi, Stored/DOM XSS, CORS, security headers, client storage, Manifest V3 permissions, `npm audit`, and rate limiting.
- `test_load_performance.py` — Concurrent load runner (`Baseline`, `10`, `25`, `50`, `75` VUs, endpoint latencies, SQLite read/write concurrency, stability, CPU/RAM via `psutil`).
- `FocusShield_Load_Test_Plan.jmx` — Ready-to-import Apache JMeter 5.6.3 test plan for local HTTP load tests.
- `generate_excel_reports.py` — Generates all four formatted Excel workbooks in `../FocusShield_AI_Testing_Reports/`.
- `logs/` — JSON evidence outputs and execution logs (`e2e_results.json`, `security_results.json`, `performance_results.json`, `e2e_pytest.log`, `security.log`, `performance.log`).
- `screenshots/` — Failure and diagnostic PNG screenshots captured by Selenium WebDriver.

## Prerequisites

1. **Python 3.10+** (verified on Python `3.14.2`)
2. **Node.js 18+** (verified on `v22.23.5`)
3. **Google Chrome** + matching ChromeDriver (auto-resolved by Selenium Manager or cached in `~/.cache/selenium`)
4. FocusShield services running locally:
   - Python Flask AI (`focus_shield_ai/app.py`) on `http://127.0.0.1:5001` (with `focus_shield_ai/.env` configured)
   - Node.js Backend (`focus_shield_backend/src/server.js`) on `http://localhost:5000` (with `focus_shield_backend/.env` configured)
   - Web Frontend (`focus_shield_web`) on `http://localhost:3000` (`python -m http.server 3000`)

## Setup

```powershell
cd D:\focus_shield_project\FocusShield_Tests
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
```

## Executing Tests

```powershell
# 1. Selenium E2E Suite
.\.venv\Scripts\pytest.exe -v -s test_e2e_selenium.py

# 2. Security Assessment
.\.venv\Scripts\python.exe test_security.py

# 3. Load & Performance Suite
.\.venv\Scripts\python.exe test_load_performance.py

# 4. Generate All 4 Excel Reports
.\.venv\Scripts\python.exe generate_excel_reports.py
```

Generated reports are saved in `D:\focus_shield_project\FocusShield_AI_Testing_Reports\`:
1. `FocusShield_Selenium_E2E_Test_Report.xlsx`
2. `FocusShield_Security_Test_Report.xlsx`
3. `FocusShield_Load_Performance_Test_Report.xlsx`
4. `FocusShield_Overall_Testing_Report.xlsx`

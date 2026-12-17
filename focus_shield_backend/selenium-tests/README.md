# FocusShield AI – Node.js Selenium Web E2E Suite & Excel Analysis

This standalone Node.js test folder inside `focus_shield_backend/selenium-tests/` runs comprehensive end-to-end Selenium WebDriver tests against the **FocusShield AI** web application (`http://localhost:3000`) and generates a multi-sheet Excel analysis report (`reports/FocusShield_Node_Selenium_E2E_Report.xlsx`).

## Covered End-to-End Scenarios (12 Suites)
1. **Authentication**: Landing screen, tab switching, user registration, logout, login, and post-refresh JWT auto-login.
2. **Dashboard & Analytics**: Metric cards, Chart.js rendering, AI Relapse Risk Predictor.
3. **AI Features**: Personalized AI Insights and live Floating AI Coach Chat.
4. **Live Focus Timer**: Preset buttons, start/countdown, interruption logging, pause/freeze, resume, stop/abandon.
5. **Manage Distractions**: All 11 preset app cards, live search + clear, ON/OFF toggle + custom URL addition + SQLite persistence across reload, remove controls + invalid URL alert.
6. **Leaderboard & Session History**: Global Leaderboard rows and Session History All/Completed/Abandoned filters.

## Setup & Execution

Ensure the 3 FocusShield servers are running (`:5001` Flask AI, `:5000` Node backend, `:3000` Web app), then run:

```powershell
cd D:\focus_shield_project\focus_shield_backend\selenium-tests
npm.cmd install
node run_selenium_e2e.js
```

## Outputs
- Excel Report: `reports/FocusShield_Node_Selenium_E2E_Report.xlsx` (4 sheets: `Executive Summary`, `E2E Test Cases`, `Module Analysis`, `Failures & Screenshots`)
- Raw JSON Results: `reports/e2e_results.json`
- Failure Screenshots (if any): `screenshots/*.png`

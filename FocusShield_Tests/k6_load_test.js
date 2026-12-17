import http from 'k6/http';
import { check, sleep } from 'k6';
import { Counter } from 'k6/metrics';

const BASE_URL = __ENV.API_URL || 'http://localhost:5000';

export const status2xx = new Counter('http_status_2xx');
export const status429 = new Counter('http_status_429');
export const status4xxOther = new Counter('http_status_4xx_other');
export const status5xx = new Counter('http_status_5xx');

export const options = {
  stages: [
    { duration: '15s', target: 100 }, // Controlled ramp-up to 100 VUs
    { duration: '60s', target: 100 }, // Exactly 100 concurrent virtual users for 60 seconds
    { duration: '10s', target: 0 },   // Controlled ramp-down
  ],
  summaryTrendStats: ['avg', 'min', 'med', 'max', 'p(90)', 'p(95)', 'p(99)'],
};

export function setup() {
  const email = `qa_k6_${Date.now()}@example.com`;
  const password = 'K6LoadPassword123!';
  const res = http.post(
    `${BASE_URL}/api/auth/register`,
    JSON.stringify({ name: 'K6 Load User', email, password }),
    { headers: { 'Content-Type': 'application/json' } }
  );
  const body = res.json();
  if (!body || !body.token) {
    throw new Error(`k6 setup registration failed: status=${res.status} body=${res.body}`);
  }
  return {
    token: body.token,
    userId: body.user.id,
    email,
  };
}

function trackStatus(res) {
  if (res.status >= 200 && res.status < 300) status2xx.add(1);
  else if (res.status === 429) status429.add(1);
  else if (res.status >= 400 && res.status < 500) status4xxOther.add(1);
  else status5xx.add(1);
}

export default function (data) {
  const params = {
    headers: {
      Authorization: `Bearer ${data.token}`,
      'Content-Type': 'application/json',
    },
  };

  const r1 = http.get(`${BASE_URL}/api/health`);
  trackStatus(r1);
  check(r1, { 'health status 200': (r) => r.status === 200 });

  const r2 = http.get(`${BASE_URL}/api/distractions`, params);
  trackStatus(r2);
  check(r2, { 'distractions status 200': (r) => r.status === 200 });

  const r3 = http.get(`${BASE_URL}/api/sessions/history`, params);
  trackStatus(r3);
  check(r3, { 'history status 200': (r) => r.status === 200 });

  const r4 = http.get(`${BASE_URL}/api/analytics/leaderboard`, params);
  trackStatus(r4);
  check(r4, { 'leaderboard status 200': (r) => r.status === 200 });

  sleep(1);
}

export function handleSummary(data) {
  return {
    stdout: JSON.stringify(data.metrics, null, 2),
  };
}

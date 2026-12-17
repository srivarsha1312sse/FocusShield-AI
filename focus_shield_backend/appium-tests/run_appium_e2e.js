const { spawnSync } = require('child_process');
const path = require('path');
const fs = require('fs');

const mochaBin = path.join(__dirname, 'node_modules', '.bin', 'mocha.cmd');
const specFile = path.join(__dirname, 'tests', 'e2e.spec.js');

if (!fs.existsSync(mochaBin)) {
  console.error('Mocha not installed. Run npm install inside appium-tests first.');
  process.exit(1);
}

const result = spawnSync('cmd.exe', ['/c', mochaBin, specFile, '--timeout', '240000'], {
  cwd: __dirname,
  stdio: 'inherit',
  env: {
    ...process.env,
    PATH: `C:\\Users\\Dell\\AppData\\Local\\Programs\\nodejs;${process.env.PATH || ''}`,
  },
});

process.exit(result.status ?? 1);

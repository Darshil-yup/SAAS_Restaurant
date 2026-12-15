import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '../..');
const DEPLOY_DIR = path.join(PROJECT_ROOT, 'deploy', 'windows');

test('Windows installer files exist and are non-empty', () => {
  const expectedFiles = [
    'install-hub.ps1',
    'uninstall-hub.ps1',
    'status-hub.ps1',
    'install-hub.bat',
    'uninstall-hub.bat',
    'status-hub.bat'
  ];

  for (const file of expectedFiles) {
    const fullPath = path.join(DEPLOY_DIR, file);
    assert.ok(fs.existsSync(fullPath), `Expected ${file} to exist in deploy/windows/`);
    const stats = fs.statSync(fullPath);
    assert.ok(stats.size > 50, `Expected ${file} to be non-trivial (size > 50 bytes)`);
  }
});

// Windows PowerShell exists only on Windows; CI runs on Linux, so this runs on the Windows machines that ship the installer.
test('PowerShell scripts pass syntax parsing check', { skip: process.platform !== 'win32' && 'Windows PowerShell is only on Windows' }, () => {
  const scripts = ['install-hub.ps1', 'uninstall-hub.ps1', 'status-hub.ps1'];
  
  for (const script of scripts) {
    const scriptPath = path.join(DEPLOY_DIR, script).replace(/\\/g, '\\\\');
    // Call PowerShell parser directly
    const command = `powershell -NoProfile -Command "$errors = $null; [Management.Automation.Language.Parser]::ParseFile('${scriptPath}', [ref]$null, [ref]$errors); if ($errors.Count -gt 0) { exit 1 } else { exit 0 }"`;
    
    try {
      execSync(command, { stdio: 'pipe' });
    } catch (err) {
      assert.fail(`PowerShell script ${script} failed syntax check: ${err.message}`);
    }
  }
});

test('Configuration constants are consistent across install, uninstall, and status', () => {
  const installContent = fs.readFileSync(path.join(DEPLOY_DIR, 'install-hub.ps1'), 'utf8');
  const uninstallContent = fs.readFileSync(path.join(DEPLOY_DIR, 'uninstall-hub.ps1'), 'utf8');
  const statusContent = fs.readFileSync(path.join(DEPLOY_DIR, 'status-hub.ps1'), 'utf8');

  // Task name consistency
  assert.match(installContent, /KullinaPOSHubService/);
  assert.match(uninstallContent, /KullinaPOSHubService/);
  assert.match(statusContent, /KullinaPOSHubService/);

  // Port default consistency
  assert.match(installContent, /Port\s*=\s*4000/);
  assert.match(uninstallContent, /Port\s*=\s*4000/);
  assert.match(statusContent, /Port\s*=\s*4000/);

  // Firewall rule naming
  assert.match(installContent, /Kullina POS Hub Server \(Port/);
  assert.match(uninstallContent, /Kullina POS Hub Server \(Port/);
});

test('Invariant: Uninstaller preserves operational restaurant data in hub_server/data/', () => {
  const uninstallContent = fs.readFileSync(path.join(DEPLOY_DIR, 'uninstall-hub.ps1'), 'utf8');
  
  // Must NOT delete or remove hub_server data directory
  assert.doesNotMatch(uninstallContent, /Remove-Item.*hub_server[\\/]data/i);
  assert.match(uninstallContent, /PRESERVED/i);
});

test('Batch files invoke their corresponding PowerShell scripts with ExecutionPolicy Bypass', () => {
  const pairs = [
    ['install-hub.bat', 'install-hub.ps1'],
    ['uninstall-hub.bat', 'uninstall-hub.ps1'],
    ['status-hub.bat', 'status-hub.ps1']
  ];

  for (const [batFile, ps1File] of pairs) {
    const content = fs.readFileSync(path.join(DEPLOY_DIR, batFile), 'utf8');
    assert.match(content, /powershell\.exe/i);
    assert.match(content, /-ExecutionPolicy Bypass/i);
    assert.ok(content.includes(ps1File), `${batFile} should invoke ${ps1File}`);
  }
});

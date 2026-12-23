const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

function buildPtyBridgeMac() {
  if (process.platform !== 'darwin') {
    console.log('Skipping macOS pty bridge build on non-macOS platform.');
    return;
  }

  const root = path.resolve(__dirname, '..');
  const srcFile = path.join(root, 'native', 'macos', 'pty-bridge.c');
  const outDir = path.join(root, 'build', 'bin');
  const outFile = path.join(outDir, 'pty-bridge-darwin');

  fs.mkdirSync(outDir, { recursive: true });

  execFileSync(
    'clang',
    ['-arch', 'arm64', '-O2', '-Wall', '-Wextra', '-mmacosx-version-min=11.0', srcFile, '-o', outFile],
    { stdio: 'inherit' }
  );

  fs.chmodSync(outFile, 0o755);
  console.log(`macOS arm64 pty bridge compiled: ${outFile}`);
}

buildPtyBridgeMac();

const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

function buildSerialBridgeMac() {
  if (process.platform !== 'darwin') {
    console.log('Skipping macOS serial bridge build on non-macOS platform.');
    return;
  }

  const root = path.resolve(__dirname, '..');
  const srcFile = path.join(root, 'native', 'macos', 'serial-bridge.c');
  const outDir = path.join(root, 'build', 'bin');
  const outFile = path.join(outDir, 'serial-bridge-darwin');

  fs.mkdirSync(outDir, { recursive: true });

  execFileSync(
    'clang',
    [
      '-arch',
      'arm64',
      '-O2',
      '-Wall',
      '-Wextra',
      '-mmacosx-version-min=11.0',
      srcFile,
      '-framework',
      'IOKit',
      '-framework',
      'CoreFoundation',
      '-o',
      outFile
    ],
    { stdio: 'inherit' }
  );

  fs.chmodSync(outFile, 0o755);
  console.log(`macOS arm64 serial bridge compiled: ${outFile}`);
}

buildSerialBridgeMac();

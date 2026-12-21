const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

exports.default = async function afterSign(context) {
  if (context.electronPlatformName !== 'darwin') return;

  const appName = context.packager.appInfo.productFilename;
  const appPath = path.join(context.appOutDir, `${appName}.app`);
  const bridgePath = path.join(appPath, 'Contents', 'Resources', 'bin', 'serial-bridge-darwin');

  if (fs.existsSync(bridgePath)) {
    fs.chmodSync(bridgePath, 0o755);
    execFileSync('codesign', ['--force', '--sign', '-', bridgePath], { stdio: 'inherit' });
  }

  // Re-sign the whole .app bundle with ad-hoc signature so Apple Silicon macOS never reports "damaged"
  execFileSync('codesign', ['--force', '--deep', '--sign', '-', appPath], { stdio: 'inherit' });
  execFileSync('codesign', ['--verify', '--deep', '--strict', appPath], { stdio: 'inherit' });
  console.log(`Ad-hoc signed & verified: ${appPath}`);
};

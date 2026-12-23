const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

exports.default = async function afterSign(context) {
  if (context.electronPlatformName !== 'darwin') return;

  const appName = context.packager.appInfo.productFilename;
  const appPath = path.join(context.appOutDir, `${appName}.app`);
  const binDir = path.join(appPath, 'Contents', 'Resources', 'bin');

  // Every helper binary shipped in Resources/bin (serial-bridge-darwin, pty-bridge-darwin, ...)
  // must be executable and individually ad-hoc signed before the whole bundle is re-signed.
  if (fs.existsSync(binDir)) {
    for (const name of fs.readdirSync(binDir)) {
      const binPath = path.join(binDir, name);
      let stat;
      try {
        stat = fs.statSync(binPath);
      } catch {
        continue;
      }
      if (!stat.isFile()) continue;
      fs.chmodSync(binPath, 0o755);
      execFileSync('codesign', ['--force', '--sign', '-', binPath], { stdio: 'inherit' });
    }
  }

  // Re-sign the whole .app bundle with ad-hoc signature so Apple Silicon macOS never reports "damaged"
  execFileSync('codesign', ['--force', '--deep', '--sign', '-', appPath], { stdio: 'inherit' });
  execFileSync('codesign', ['--verify', '--deep', '--strict', appPath], { stdio: 'inherit' });
  console.log(`Ad-hoc signed & verified: ${appPath}`);
};

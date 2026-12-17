const esbuild = require('esbuild');

async function buildElectron() {
  await esbuild.build({
    entryPoints: ['electron/main.ts'],
    bundle: true,
    platform: 'node',
    target: 'node18',
    outfile: 'dist-electron/main.js',
    external: ['electron', 'cpu-features', './crypto/build/Release/sshcrypto.node']
  });
  await esbuild.build({
    entryPoints: ['electron/preload.ts'],
    bundle: true,
    platform: 'node',
    target: 'node18',
    outfile: 'dist-electron/preload.js',
    external: ['electron']
  });
  console.log('Electron main & preload bundled cleanly.');
}

buildElectron().catch((err) => {
  console.error(err);
  process.exit(1);
});

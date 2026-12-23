import { app, BrowserWindow, clipboard, dialog, ipcMain, Menu } from 'electron';
import { execFile } from 'child_process';
import fs from 'fs';
import path from 'path';
import iconv from 'iconv-lite';
import { configStore } from './services/store';
import { sshManager, FileProtocol } from './services/sshManager';
import { ftpManager } from './services/ftpManager';
import { scpManager } from './services/scpManager';
import { serialManager } from './services/serialManager';
import { localTerminalManager } from './services/localTerminalManager';
import { localFileManager } from './services/localFileManager';
import { aiService } from './services/aiService';

const sessionFileProtocol = new Map<string, FileProtocol | 'local'>();
const serialSessions = new Set<string>();
const localSessions = new Set<string>();

let mainWindow: BrowserWindow | null = null;

function setupMacMenu(): void {
  if (process.platform !== 'darwin') return;
  const template: Electron.MenuItemConstructorOptions[] = [
    {
      label: app.name,
      submenu: [
        { role: 'about' },
        { type: 'separator' },
        { role: 'services' },
        { type: 'separator' },
        { role: 'hide' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        { role: 'quit' }
      ]
    },
    {
      label: '编辑',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' }
      ]
    },
    {
      label: '视图',
      submenu: [
        { role: 'reload' },
        { role: 'forceReload' },
        { role: 'toggleDevTools' },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' }
      ]
    },
    {
      label: '窗口',
      submenu: [
        { role: 'minimize' },
        { role: 'zoom' },
        { type: 'separator' },
        { role: 'front' }
      ]
    }
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function createWindow(): void {
  const isMac = process.platform === 'darwin';
  mainWindow = new BrowserWindow({
    width: 1480,
    height: 900,
    minWidth: 1024,
    minHeight: 640,
    ...(isMac
      ? {
          titleBarStyle: 'hiddenInset' as const,
          trafficLightPosition: { x: 12, y: 11 }
        }
      : {
          frame: false
        }),
    backgroundColor: '#0c0d0f',
    title: 'AITerminal',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    mainWindow.loadURL(devUrl);
  } else {
    mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
  }

  mainWindow.on('closed', () => {
    sshManager.disconnectAll();
    ftpManager.disconnectAll();
    serialManager.disconnectAll();
    localTerminalManager.disconnectAll();
    mainWindow = null;
  });
}

function registerIpc(): void {
  // Window controls
  ipcMain.handle('win:minimize', () => mainWindow?.minimize());
  ipcMain.handle('win:maximize', () => {
    if (!mainWindow) return;
    if (mainWindow.isMaximized()) mainWindow.unmaximize();
    else mainWindow.maximize();
  });
  ipcMain.handle('win:close', () => mainWindow?.close());

  // Config
  ipcMain.handle('config:get', () => configStore.getAll());
  ipcMain.handle('config:getMeta', () => configStore.getMeta());
  ipcMain.handle('config:saveAi', (_e, ai) => configStore.updateAi(ai));
  ipcMain.handle('config:saveHosts', (_e, hosts) => configStore.saveHosts(hosts));
  ipcMain.handle('config:saveHostFolders', (_e, folders) => configStore.saveHostFolders(folders));
  ipcMain.handle('config:savePasswordTemplates', (_e, templates) => configStore.savePasswordTemplates(templates));
  ipcMain.handle('config:saveQuickCommands', (_e, cmds) => configStore.saveQuickCommands(cmds));
  ipcMain.handle('config:addHistory', (_e, cmd, desc) => configStore.addHistory(cmd, desc));
  ipcMain.handle('config:saveFavorites', (_e, hostKey, paths) => configStore.saveFavorites(hostKey, paths));
  ipcMain.handle('config:saveTerminalAppearance', (_e, patch) => configStore.saveTerminalAppearance(patch));

  // Native Electron Clipboard (never fails due to browser focus permissions)
  ipcMain.handle('clipboard:readText', () => clipboard.readText());
  ipcMain.handle('clipboard:writeText', (_e, text: string) => {
    clipboard.writeText(String(text ?? ''));
  });

  // Dialogs
  ipcMain.handle('dialog:pickUploadFiles', async () => {
    if (!mainWindow) return [];
    const res = await dialog.showOpenDialog(mainWindow, {
      title: '选择要上传到服务器的本地文件',
      properties: ['openFile', 'multiSelections']
    });
    return res.canceled ? [] : res.filePaths;
  });

  ipcMain.handle('dialog:pickPrivateKey', async () => {
    if (!mainWindow) return '';
    const res = await dialog.showOpenDialog(mainWindow, {
      title: '选择 SSH 私钥文件',
      properties: ['openFile']
    });
    return res.canceled ? '' : res.filePaths[0] || '';
  });

  ipcMain.handle('dialog:pickDownloadPath', async (_e, defaultName: string) => {
    if (!mainWindow) return '';
    const res = await dialog.showSaveDialog(mainWindow, {
      title: '保存远程文件到本地',
      defaultPath: defaultName
    });
    return res.canceled ? '' : res.filePath || '';
  });

  ipcMain.handle('dialog:saveTextFile', async (_e, { defaultName, content }: { defaultName: string; content: string }) => {
    if (!mainWindow) return { saved: false };
    const res = await dialog.showSaveDialog(mainWindow, {
      title: '保存终端输出日志',
      defaultPath: defaultName,
      filters: [
        { name: '日志文件 (*.log)', extensions: ['log'] },
        { name: '文本文档 (*.txt)', extensions: ['txt'] },
        { name: '所有文件', extensions: ['*'] }
      ]
    });
    if (res.canceled || !res.filePath) return { saved: false };
    fs.writeFileSync(res.filePath, content, 'utf-8');
    return { saved: true, filePath: res.filePath };
  });

  ipcMain.handle('dialog:saveJsonFile', async (_e, { defaultName, content }: { defaultName: string; content: string }) => {
    if (!mainWindow) return { saved: false };
    const res = await dialog.showSaveDialog(mainWindow, {
      title: '导出连接配置 (JSON)',
      defaultPath: defaultName,
      filters: [{ name: 'JSON 配置文件 (*.json)', extensions: ['json'] }]
    });
    if (res.canceled || !res.filePath) return { saved: false };
    fs.writeFileSync(res.filePath, content, 'utf-8');
    return { saved: true, filePath: res.filePath };
  });

  ipcMain.handle('dialog:pickJsonFile', async () => {
    if (!mainWindow) return '';
    const res = await dialog.showOpenDialog(mainWindow, {
      title: '导入连接配置 (JSON)',
      properties: ['openFile'],
      filters: [{ name: 'JSON 配置文件 (*.json)', extensions: ['json'] }]
    });
    if (res.canceled || !res.filePaths[0]) return '';
    return fs.readFileSync(res.filePaths[0], 'utf-8');
  });

  ipcMain.handle('net:traceroute', async (_e, targetHost: string) => {
    const clean = (targetHost || '').trim();
    if (!clean || !/^[a-zA-Z0-9._:-]{1,128}$/.test(clean)) {
      throw new Error('无效的主机地址');
    }
    const isWin = process.platform === 'win32';
    const cmd = isWin ? 'tracert' : 'traceroute';
    const args = isWin ? ['-d', '-w', '1000', '-h', '15', clean] : ['-n', '-w', '1', '-m', '15', clean];
    return await new Promise<string>((resolve, reject) => {
      execFile(cmd, args, { encoding: 'buffer', timeout: 25000, windowsHide: true }, (err, stdout, stderr) => {
        const decode = (buf: Buffer | string) => {
          const b = Buffer.isBuffer(buf) ? buf : Buffer.from(buf || '');
          return isWin ? iconv.decode(b, 'gbk') : b.toString('utf-8');
        };
        const out = decode(stdout).trim();
        const errText = decode(stderr).trim();
        if (out) resolve(out);
        else if (err) reject(new Error(errText || err.message));
        else resolve('未收到路由追踪响应');
      });
    });
  });

  ipcMain.handle('dialog:pickFolder', async (_e, title?: string) => {
    if (!mainWindow) return '';
    const res = await dialog.showOpenDialog(mainWindow, {
      title: title || '选择文件夹',
      properties: ['openDirectory']
    });
    return res.canceled ? '' : res.filePaths[0] || '';
  });

  ipcMain.handle('dialog:pickBackgroundImage', async () => {
    if (!mainWindow) return '';
    const res = await dialog.showOpenDialog(mainWindow, {
      title: '选择终端背景图片',
      properties: ['openFile'],
      filters: [{ name: '图片文件', extensions: ['png', 'jpg', 'jpeg', 'webp', 'bmp'] }]
    });
    if (res.canceled || !res.filePaths[0]) return '';
    const filePath = res.filePaths[0];
    const stat = fs.statSync(filePath);
    if (stat.size > 15 * 1024 * 1024) {
      throw new Error('图片文件不能超过 15MB');
    }
    const ext = path.extname(filePath).toLowerCase().replace('.', '');
    const mime = ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : ext === 'webp' ? 'image/webp' : ext === 'bmp' ? 'image/bmp' : 'image/png';
    const b64 = fs.readFileSync(filePath).toString('base64');
    return `data:${mime};base64,${b64}`;
  });

  // SSH + SFTP/SCP/FTP
  ipcMain.handle('ssh:connect', async (_e, opts) => {
    const requestedProto: FileProtocol =
      opts.fileProtocol === 'ftp' ? 'ftp' : opts.fileProtocol === 'scp' ? 'scp' : 'sftp';
    const sshRes = await sshManager.connect({ ...opts, fileProtocol: requestedProto });
    try {
      const effectiveProto: FileProtocol =
        requestedProto === 'sftp' && sshRes.sftpFallbackToScp ? 'scp' : requestedProto;
      sessionFileProtocol.set(opts.sessionId, effectiveProto);

      let fileProtocolWarning: string | undefined;
      if (requestedProto === 'sftp' && sshRes.sftpFallbackToScp) {
        fileProtocolWarning = '远端服务器未开启 SFTP 子系统，已自动切换为 SCP 兼容模式';
      } else if (effectiveProto === 'ftp') {
        try {
          const useSame = opts.ftpSameAsSsh !== false;
          await ftpManager.connect(opts.sessionId, {
            host: opts.host,
            port: Number(opts.ftpPort) || 21,
            user: useSame ? opts.username : (opts.ftpUsername || opts.username),
            password: useSame ? (opts.password || '') : (opts.ftpPassword || ''),
            secure: Boolean(opts.ftpSecure)
          });
        } catch (err: any) {
          fileProtocolWarning = `FTP (${opts.host}:${opts.ftpPort || 21}) 连接失败：${err?.message || err}`;
        }
      }

      return {
        ...sshRes,
        fileProtocol: effectiveProto,
        fileProtocolWarning
      };
    } catch (err) {
      sessionFileProtocol.delete(opts.sessionId);
      ftpManager.disconnect(opts.sessionId);
      sshManager.disconnect(opts.sessionId);
      throw err;
    }
  });
  // Serial Port (COM)
  ipcMain.handle('serial:listPorts', () => serialManager.listPorts());
  ipcMain.handle('serial:connect', async (_e, opts) => {
    const res = await serialManager.connect(opts);
    serialSessions.add(opts.sessionId);
    return res;
  });

  // Local Terminal (macOS forkpty / Windows ConPTY)
  ipcMain.handle('local:listShells', () => localTerminalManager.listAvailableShells());
  ipcMain.handle('local:homeDir', () => localTerminalManager.getHomeDir());
  ipcMain.handle('local:connect', async (_e, opts) => {
    const res = await localTerminalManager.connect(opts);
    localSessions.add(opts.sessionId);
    sessionFileProtocol.set(opts.sessionId, 'local');
    return res;
  });

  ipcMain.handle('ssh:cancelConnect', (_e, sessionId: string) => {
    if (localSessions.has(sessionId)) {
      localSessions.delete(sessionId);
      sessionFileProtocol.delete(sessionId);
      localFileManager.clearSession(sessionId);
      localTerminalManager.disconnect(sessionId);
      return true;
    }
    if (serialSessions.has(sessionId)) {
      serialSessions.delete(sessionId);
      serialManager.disconnect(sessionId);
      return true;
    }
    return sshManager.cancelConnect(sessionId);
  });
  ipcMain.handle('ssh:disconnect', (_e, sessionId: string) => {
    if (localSessions.has(sessionId)) {
      localSessions.delete(sessionId);
      sessionFileProtocol.delete(sessionId);
      localFileManager.clearSession(sessionId);
      localTerminalManager.disconnect(sessionId);
      return;
    }
    if (serialSessions.has(sessionId)) {
      serialSessions.delete(sessionId);
      serialManager.disconnect(sessionId);
      return;
    }
    sessionFileProtocol.delete(sessionId);
    ftpManager.disconnect(sessionId);
    sshManager.cancelConnect(sessionId);
    return sshManager.disconnect(sessionId);
  });
  ipcMain.on('ssh:write', (_e, { sessionId, data }) => {
    try {
      if (localSessions.has(sessionId)) {
        localTerminalManager.write(sessionId, data);
      } else if (serialSessions.has(sessionId)) {
        serialManager.write(sessionId, data);
      } else {
        sshManager.writeShell(sessionId, data);
      }
    } catch {
      // ignore if disconnected
    }
  });
  ipcMain.on('ssh:resize', (_e, { sessionId, cols, rows }) => {
    if (localSessions.has(sessionId)) {
      localTerminalManager.resize(sessionId, cols, rows);
      return;
    }
    if (serialSessions.has(sessionId)) return;
    sshManager.resizeShell(sessionId, cols, rows);
  });
  ipcMain.handle('ssh:exec', (_e, { sessionId, command }) => sshManager.execCommand(sessionId, command));

  // File operations (routed transparently to SFTP, SCP, FTP, or Local FS per session)
  const getFileBackend = (sessionId: string) => {
    if (localSessions.has(sessionId)) return localFileManager;
    const proto = sessionFileProtocol.get(sessionId);
    if (proto === 'local') return localFileManager;
    if (proto === 'ftp') return ftpManager;
    if (proto === 'scp') return scpManager;
    return sshManager;
  };

  ipcMain.handle('sftp:list', (_e, { sessionId, dirPath }) => getFileBackend(sessionId).listDir(sessionId, dirPath));
  ipcMain.handle('sftp:readFile', (_e, { sessionId, filePath, encoding }) =>
    getFileBackend(sessionId).readFile(sessionId, filePath, encoding)
  );
  ipcMain.handle('sftp:writeFile', (_e, { sessionId, filePath, content, encoding, eol }) =>
    getFileBackend(sessionId).writeFile(sessionId, filePath, content, encoding, eol)
  );
  ipcMain.handle('sftp:mkdir', (_e, { sessionId, dirPath }) => getFileBackend(sessionId).mkdir(sessionId, dirPath));
  ipcMain.handle('sftp:createFile', (_e, { sessionId, filePath }) =>
    getFileBackend(sessionId).createFile(sessionId, filePath)
  );
  ipcMain.handle('sftp:rename', (_e, { sessionId, oldPath, newPath }) =>
    getFileBackend(sessionId).rename(sessionId, oldPath, newPath)
  );
  ipcMain.handle('sftp:chmod', (_e, { sessionId, targetPath, octalMode }) =>
    getFileBackend(sessionId).chmod(sessionId, targetPath, octalMode)
  );
  ipcMain.handle('sftp:delete', (_e, { sessionId, targetPath, isDir }) =>
    getFileBackend(sessionId).deleteEntry(sessionId, targetPath, isDir)
  );
  ipcMain.handle('sftp:upload', (_e, { sessionId, localPath, remoteDir }) =>
    getFileBackend(sessionId).uploadFile(sessionId, localPath, remoteDir)
  );
  ipcMain.handle('sftp:download', (_e, { sessionId, remotePath, localPath }) =>
    getFileBackend(sessionId).downloadFile(sessionId, remotePath, localPath)
  );

  // Telemetry & Process Manager
  ipcMain.handle('telemetry:get', (_e, { sessionId }) =>
    localSessions.has(sessionId) ? localFileManager.getTelemetry(sessionId) : sshManager.getTelemetry(sessionId)
  );
  ipcMain.handle('process:list', (_e, { sessionId }) =>
    localSessions.has(sessionId) ? localFileManager.listProcesses(sessionId) : sshManager.listProcesses(sessionId)
  );
  ipcMain.handle('process:kill', (_e, { sessionId, pid, signal }) =>
    localSessions.has(sessionId)
      ? localFileManager.killProcess(sessionId, pid, signal)
      : sshManager.killProcess(sessionId, pid, signal)
  );

  // AI
  ipcMain.handle('ai:test', (_e, cfg) => aiService.testConnection(cfg));
  ipcMain.handle('ai:plan', (_e, { sessionId, prompt }) => {
    const cfg = configStore.getAll().ai;
    const ctx = localSessions.has(sessionId)
      ? localTerminalManager.getContext(sessionId)
      : serialSessions.has(sessionId)
        ? serialManager.getContext(sessionId)
        : sshManager.getContext(sessionId);
    return aiService.generateCommandPlan(sessionId, prompt, ctx, cfg);
  });
  ipcMain.handle('ai:reset', (_e, { sessionId }) => aiService.resetSession(sessionId));

  // Forward SSH/Serial/Local/SFTP/SCP/FTP push events to renderer
  sshManager.on('data', (payload) => mainWindow?.webContents.send('ssh:data', payload));
  sshManager.on('cwd', (payload) => mainWindow?.webContents.send('ssh:cwd', payload));
  sshManager.on('closed', (payload) => {
    sessionFileProtocol.delete(payload.sessionId);
    ftpManager.disconnect(payload.sessionId);
    mainWindow?.webContents.send('ssh:closed', payload);
  });
  serialManager.on('data', (payload) => mainWindow?.webContents.send('ssh:data', payload));
  serialManager.on('closed', (payload) => {
    serialSessions.delete(payload.sessionId);
    mainWindow?.webContents.send('ssh:closed', payload);
  });
  localTerminalManager.on('data', (payload) => mainWindow?.webContents.send('ssh:data', payload));
  localTerminalManager.on('cwd', (payload) => mainWindow?.webContents.send('ssh:cwd', payload));
  localTerminalManager.on('closed', (payload) => {
    localSessions.delete(payload.sessionId);
    sessionFileProtocol.delete(payload.sessionId);
    localFileManager.clearSession(payload.sessionId);
    mainWindow?.webContents.send('ssh:closed', payload);
  });
  sshManager.on('transfer', (payload) => mainWindow?.webContents.send('sftp:transfer', { ...payload, protocol: 'sftp' }));
  scpManager.on('transfer', (payload) => mainWindow?.webContents.send('sftp:transfer', { ...payload, protocol: 'scp' }));
  ftpManager.on('transfer', (payload) => mainWindow?.webContents.send('sftp:transfer', { ...payload, protocol: 'ftp' }));
  localFileManager.on('transfer', (payload) =>
    mainWindow?.webContents.send('sftp:transfer', { ...payload, protocol: 'local' })
  );
}

app.whenReady().then(() => {
  setupMacMenu();
  registerIpc();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('before-quit', () => {
  sshManager.disconnectAll();
  ftpManager.disconnectAll();
  serialManager.disconnectAll();
  localTerminalManager.disconnectAll();
});

app.on('window-all-closed', () => {
  sshManager.disconnectAll();
  ftpManager.disconnectAll();
  serialManager.disconnectAll();
  localTerminalManager.disconnectAll();
  if (process.platform !== 'darwin') app.quit();
});

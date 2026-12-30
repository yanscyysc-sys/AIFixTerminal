import { contextBridge, ipcRenderer, webUtils } from 'electron';

const api = {
  platform: process.platform,

  // Window controls
  windowMinimize: () => ipcRenderer.invoke('win:minimize'),
  windowMaximize: () => ipcRenderer.invoke('win:maximize'),
  windowClose: () => ipcRenderer.invoke('win:close'),

  // Config & persistence
  getConfig: () => ipcRenderer.invoke('config:get'),
  getConfigMeta: () => ipcRenderer.invoke('config:getMeta'),
  saveAiConfig: (ai: any) => ipcRenderer.invoke('config:saveAi', ai),
  saveHosts: (hosts: any[]) => ipcRenderer.invoke('config:saveHosts', hosts),
  saveHostFolders: (folders: any[]) => ipcRenderer.invoke('config:saveHostFolders', folders),
  savePasswordTemplates: (templates: any[]) => ipcRenderer.invoke('config:savePasswordTemplates', templates),
  saveQuickCommands: (commands: any[]) => ipcRenderer.invoke('config:saveQuickCommands', commands),
  addCommandHistory: (cmd: string, desc?: string) => ipcRenderer.invoke('config:addHistory', cmd, desc),
  saveFavorites: (hostKey: string, paths: string[]) => ipcRenderer.invoke('config:saveFavorites', hostKey, paths),
  saveTerminalAppearance: (patch: any) => ipcRenderer.invoke('config:saveTerminalAppearance', patch),
  clipboardReadText: () => ipcRenderer.invoke('clipboard:readText'),
  clipboardWriteText: (text: string) => ipcRenderer.invoke('clipboard:writeText', text),

  // Native dialogs & file path helpers
  getPathForFile: (file: File): string => {
    try {
      if (webUtils && typeof webUtils.getPathForFile === 'function') {
        const p = webUtils.getPathForFile(file);
        if (p) return p;
      }
    } catch {
      // Fallback for synthetic File objects
    }
    return (file as any)?.path || '';
  },
  pickUploadFiles: () => ipcRenderer.invoke('dialog:pickUploadFiles'),
  pickPrivateKey: () => ipcRenderer.invoke('dialog:pickPrivateKey'),
  pickDownloadPath: (defaultName: string) => ipcRenderer.invoke('dialog:pickDownloadPath', defaultName),
  saveTextFile: (defaultName: string, content: string) =>
    ipcRenderer.invoke('dialog:saveTextFile', { defaultName, content }),
  saveJsonFile: (defaultName: string, content: string) =>
    ipcRenderer.invoke('dialog:saveJsonFile', { defaultName, content }),
  pickJsonFile: () => ipcRenderer.invoke('dialog:pickJsonFile'),
  pickBackgroundImage: () => ipcRenderer.invoke('dialog:pickBackgroundImage'),
  pickFolder: (title?: string) => ipcRenderer.invoke('dialog:pickFolder', title),
  localListShells: () => ipcRenderer.invoke('local:listShells'),
  localHomeDir: () => ipcRenderer.invoke('local:homeDir'),
  localConnect: (opts: any) => ipcRenderer.invoke('local:connect', opts),
  traceroute: (host: string) => ipcRenderer.invoke('net:traceroute', host),

  // SSH & Serial sessions
  sshConnect: (opts: any) => ipcRenderer.invoke('ssh:connect', opts),
  sshCancelConnect: (sessionId: string) => ipcRenderer.invoke('ssh:cancelConnect', sessionId),
  serialListPorts: () => ipcRenderer.invoke('serial:listPorts'),
  serialConnect: (opts: any) => ipcRenderer.invoke('serial:connect', opts),
  sshDisconnect: (sessionId: string) => ipcRenderer.invoke('ssh:disconnect', sessionId),
  sshWrite: (sessionId: string, data: string) => ipcRenderer.send('ssh:write', { sessionId, data }),
  sshResize: (sessionId: string, cols: number, rows: number) => ipcRenderer.send('ssh:resize', { sessionId, cols, rows }),
  sshExec: (sessionId: string, command: string) => ipcRenderer.invoke('ssh:exec', { sessionId, command }),

  // SFTP
  sftpList: (sessionId: string, dirPath: string) => ipcRenderer.invoke('sftp:list', { sessionId, dirPath }),
  sftpReadFile: (sessionId: string, filePath: string, encoding?: string) =>
    ipcRenderer.invoke('sftp:readFile', { sessionId, filePath, encoding }),
  sftpWriteFile: (sessionId: string, filePath: string, content: string, encoding?: string, eol?: 'LF' | 'CRLF') =>
    ipcRenderer.invoke('sftp:writeFile', { sessionId, filePath, content, encoding, eol }),
  sftpMkdir: (sessionId: string, dirPath: string) => ipcRenderer.invoke('sftp:mkdir', { sessionId, dirPath }),
  sftpCreateFile: (sessionId: string, filePath: string) => ipcRenderer.invoke('sftp:createFile', { sessionId, filePath }),
  sftpRename: (sessionId: string, oldPath: string, newPath: string) =>
    ipcRenderer.invoke('sftp:rename', { sessionId, oldPath, newPath }),
  sftpChmod: (sessionId: string, targetPath: string, octalMode: string) =>
    ipcRenderer.invoke('sftp:chmod', { sessionId, targetPath, octalMode }),
  sftpDelete: (sessionId: string, targetPath: string, isDir: boolean) =>
    ipcRenderer.invoke('sftp:delete', { sessionId, targetPath, isDir }),
  sftpUpload: (sessionId: string, localPath: string, remoteDir: string) =>
    ipcRenderer.invoke('sftp:upload', { sessionId, localPath, remoteDir }),
  sftpDownload: (sessionId: string, remotePath: string, localPath: string) =>
    ipcRenderer.invoke('sftp:download', { sessionId, remotePath, localPath }),

  // Telemetry & Processes
  telemetryGet: (sessionId: string) => ipcRenderer.invoke('telemetry:get', { sessionId }),
  processList: (sessionId: string) => ipcRenderer.invoke('process:list', { sessionId }),
  processKill: (sessionId: string, pid: number, signal: 'TERM' | 'KILL') =>
    ipcRenderer.invoke('process:kill', { sessionId, pid, signal }),

  // AI
  aiTest: (cfg: any) => ipcRenderer.invoke('ai:test', cfg),
  aiPlan: (sessionId: string, prompt: string) => ipcRenderer.invoke('ai:plan', { sessionId, prompt }),
  aiReset: (sessionId: string) => ipcRenderer.invoke('ai:reset', { sessionId }),

  // Events
  onSshData: (cb: (payload: { sessionId: string; data: string }) => void) => {
    const handler = (_e: any, payload: any) => cb(payload);
    ipcRenderer.on('ssh:data', handler);
    return () => ipcRenderer.removeListener('ssh:data', handler);
  },
  onSshCwd: (cb: (payload: { sessionId: string; cwd: string }) => void) => {
    const handler = (_e: any, payload: any) => cb(payload);
    ipcRenderer.on('ssh:cwd', handler);
    return () => ipcRenderer.removeListener('ssh:cwd', handler);
  },
  onSshClosed: (cb: (payload: { sessionId: string; reason?: string }) => void) => {
    const handler = (_e: any, payload: any) => cb(payload);
    ipcRenderer.on('ssh:closed', handler);
    return () => ipcRenderer.removeListener('ssh:closed', handler);
  },
  onSftpTransfer: (cb: (payload: any) => void) => {
    const handler = (_e: any, payload: any) => cb(payload);
    ipcRenderer.on('sftp:transfer', handler);
    return () => ipcRenderer.removeListener('sftp:transfer', handler);
  }
};

contextBridge.exposeInMainWorld('aiterm', api);

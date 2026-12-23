import React, { useState, useEffect, useCallback } from 'react';
import { ConnectionType, FileProtocol, HostFolder, LocalShellInfo, PasswordTemplate, SavedHost, SerialPortInfo } from '../types';
import { Cpu, FolderOpen, HardDrive, Loader2, Plus, RefreshCw, Server, Settings, Terminal, X } from 'lucide-react';

const KeyIcon: React.FC<{ className?: string }> = ({ className = 'w-3.5 h-3.5' }) => (
  <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="7.5" cy="15.5" r="5.5" />
    <path d="m21 2-9.6 9.6" />
    <path d="m15.5 7.5 3 3L22 7l-3-3" />
  </svg>
);

interface Props {
  open: boolean;
  initialHost?: SavedHost | null;
  folders?: HostFolder[];
  passwordTemplates?: PasswordTemplate[];
  defaultFolderId?: string | null;
  defaultConnectionType?: ConnectionType;
  defaultAutoReconnectSec?: number;
  editOnly?: boolean;
  connecting: boolean;
  errorMsg: string | null;
  onClose: () => void;
  onConnect: (host: SavedHost, saveToHosts: boolean) => Promise<void>;
  onSaveOnly?: (host: SavedHost) => Promise<void>;
  onSavePasswordTemplates?: (list: PasswordTemplate[]) => Promise<void>;
  onOpenTemplateManager?: () => void;
  onToast?: (msg: string, tone?: 'info' | 'success' | 'warning' | 'error') => void;
}

const BAUD_PRESETS = [9600, 19200, 38400, 57600, 115200, 230400, 460800, 921600, 1500000];

export const NewSshModal: React.FC<Props> = ({
  open,
  initialHost,
  folders = [],
  passwordTemplates = [],
  defaultFolderId = null,
  defaultConnectionType = 'ssh',
  defaultAutoReconnectSec = 30,
  editOnly = false,
  connecting,
  errorMsg,
  onClose,
  onConnect,
  onSaveOnly,
  onSavePasswordTemplates,
  onOpenTemplateManager,
  onToast
}) => {
  const [connType, setConnType] = useState<ConnectionType>('ssh');
  const [name, setName] = useState('');
  const [folderId, setFolderId] = useState<string>('');
  const [saveToHosts, setSaveToHosts] = useState(true);
  const [selectedTemplateId, setSelectedTemplateId] = useState('');
  const [savingTplOpen, setSavingTplOpen] = useState(false);
  const [quickTplName, setQuickTplName] = useState('');

  // SSH fields
  const [host, setHost] = useState('');
  const [port, setPort] = useState('22');
  const [connectTimeoutSec, setConnectTimeoutSec] = useState('60');
  const [autoReconnectSec, setAutoReconnectSec] = useState(String(defaultAutoReconnectSec));
  const [username, setUsername] = useState('root');
  const [authType, setAuthType] = useState<'password' | 'privateKey'>('password');
  const [password, setPassword] = useState('');
  const [privateKeyPath, setPrivateKeyPath] = useState('');
  const [passphrase, setPassphrase] = useState('');
  const [fileProtocol, setFileProtocol] = useState<FileProtocol>('sftp');
  const [ftpPort, setFtpPort] = useState('21');
  const [ftpSameAsSsh, setFtpSameAsSsh] = useState(true);
  const [ftpUsername, setFtpUsername] = useState('');
  const [ftpPassword, setFtpPassword] = useState('');
  const [ftpSecure, setFtpSecure] = useState(false);

  // Serial fields (Xshell-complete parameter set)
  const isMac = window.aiterm?.platform === 'darwin';
  const defaultSerialPort = isMac ? '' : 'COM1';
  const [detectedPorts, setDetectedPorts] = useState<SerialPortInfo[]>([]);
  const [loadingPorts, setLoadingPorts] = useState(false);
  const [serialPort, setSerialPort] = useState(defaultSerialPort);
  const [baudRate, setBaudRate] = useState('115200');
  const [dataBits, setDataBits] = useState<5 | 6 | 7 | 8>(8);
  const [stopBits, setStopBits] = useState<'1' | '1.5' | '2'>('1');
  const [parity, setParity] = useState<'none' | 'odd' | 'even' | 'mark' | 'space'>('none');
  const [flowControl, setFlowControl] = useState<'none' | 'rtscts' | 'xonxoff' | 'both'>('none');

  // Local terminal fields
  const [localShells, setLocalShells] = useState<LocalShellInfo[]>([]);
  const [loadingShells, setLoadingShells] = useState(false);
  const [localShell, setLocalShell] = useState('');
  const [localCwd, setLocalCwd] = useState('');

  const loadLocalShells = useCallback(async () => {
    setLoadingShells(true);
    try {
      const list = await window.aiterm.localListShells();
      setLocalShells(Array.isArray(list) ? list : []);
    } catch {
      setLocalShells([]);
    } finally {
      setLoadingShells(false);
    }
  }, []);

  const refreshSerialPorts = useCallback(async (autoPickFirst = false) => {
    setLoadingPorts(true);
    try {
      const list = await window.aiterm.serialListPorts();
      setDetectedPorts(list);
      if (autoPickFirst && list.length > 0) {
        setSerialPort((cur) => (list.some((p) => p.path === cur) ? cur : list[0].path));
      }
    } catch {
      setDetectedPorts([]);
    } finally {
      setLoadingPorts(false);
    }
  }, []);

  useEffect(() => {
    if (open) {
      setSelectedTemplateId('');
      setSavingTplOpen(false);
      setQuickTplName('');
      if (initialHost) {
        const ct: ConnectionType =
          initialHost.connectionType === 'serial' ? 'serial' : initialHost.connectionType === 'local' ? 'local' : 'ssh';
        setConnType(ct);
        setName(initialHost.name);
        setHost(initialHost.host);
        setPort(String(initialHost.port || 22));
        setLocalShell(initialHost.localShell || '');
        setLocalCwd(initialHost.localCwd || '');
        setConnectTimeoutSec(String(initialHost.connectTimeoutSec || 60));
        setAutoReconnectSec(
          String(
            typeof initialHost.autoReconnectSec === 'number'
              ? initialHost.autoReconnectSec
              : defaultAutoReconnectSec
          )
        );
        setUsername(initialHost.username);
        setAuthType(initialHost.authType || 'password');
        setPassword(initialHost.password || '');
        setPrivateKeyPath(initialHost.privateKeyPath || '');
        setPassphrase(initialHost.passphrase || '');
        setFileProtocol(initialHost.fileProtocol || 'sftp');
        setFtpPort(String(initialHost.ftpPort || 21));
        setFtpSameAsSsh(initialHost.ftpSameAsSsh !== false);
        setFtpUsername(initialHost.ftpUsername || '');
        setFtpPassword(initialHost.ftpPassword || '');
        setFtpSecure(Boolean(initialHost.ftpSecure));
        setSerialPort(initialHost.serialPort || defaultSerialPort);
        setBaudRate(String(initialHost.baudRate || 115200));
        setDataBits(initialHost.dataBits || 8);
        setStopBits(initialHost.stopBits || '1');
        setParity(initialHost.parity || 'none');
        setFlowControl(initialHost.flowControl || 'none');
        setFolderId(initialHost.folderId || '');
        if (ct === 'serial') refreshSerialPorts(false);
        if (ct === 'local') loadLocalShells();
      } else {
        setConnType(defaultConnectionType);
        setLocalShell('');
        setLocalCwd('');
        setName('');
        setHost('');
        setPort('22');
        setConnectTimeoutSec('60');
        setAutoReconnectSec(String(defaultAutoReconnectSec));
        setUsername('root');
        setAuthType('password');
        setPassword('');
        setPrivateKeyPath('');
        setPassphrase('');
        setFileProtocol('sftp');
        setFtpPort('21');
        setFtpSameAsSsh(true);
        setFtpUsername('');
        setFtpPassword('');
        setFtpSecure(false);
        setSerialPort(defaultSerialPort);
        setBaudRate('115200');
        setDataBits(8);
        setStopBits('1');
        setParity('none');
        setFlowControl('none');
        setFolderId(defaultFolderId || '');
        if (defaultConnectionType === 'serial') refreshSerialPorts(true);
        if (defaultConnectionType === 'local') loadLocalShells();
      }
    }
  }, [open, initialHost, defaultFolderId, defaultConnectionType, defaultAutoReconnectSec, refreshSerialPorts, loadLocalShells]);

  if (!open) return null;

  const buildHostItem = (): SavedHost => {
    if (connType === 'local') {
      return {
        id: initialHost?.id || `local-${Date.now()}`,
        name: name.trim() || '本机终端',
        connectionType: 'local',
        host: 'localhost',
        port: 0,
        username: '',
        authType: 'password',
        localShell: localShell.trim(),
        localCwd: localCwd.trim(),
        folderId: folderId || null,
        fileProtocol: 'local',
        deleted: false
      };
    }
    if (connType === 'serial') {
      const rawPort = serialPort.trim();
      const cleanPort = isMac ? rawPort : rawPort.toUpperCase() || 'COM1';
      const parsedBaud = parseInt(baudRate, 10) || 115200;
      const parsedReconnect = parseInt(autoReconnectSec, 10);
      return {
        id: initialHost?.id || `serial-${Date.now()}`,
        name: name.trim() || `${cleanPort} (${parsedBaud})`,
        connectionType: 'serial',
        host: cleanPort,
        port: parsedBaud,
        autoReconnectSec: Number.isFinite(parsedReconnect)
          ? Math.max(0, Math.min(300, parsedReconnect))
          : defaultAutoReconnectSec,
        username: `${dataBits}-${parity === 'none' ? 'N' : parity[0].toUpperCase()}-${stopBits}`,
        authType: 'password',
        serialPort: cleanPort,
        baudRate: parsedBaud,
        dataBits,
        stopBits,
        parity,
        flowControl,
        folderId: folderId || null,
        deleted: false
      };
    }

    const parsedReconnect = parseInt(autoReconnectSec, 10);
    return {
      id: initialHost?.id || `host-${Date.now()}`,
      name: name.trim() || `${username.trim()}@${host.trim()}`,
      connectionType: 'ssh',
      host: host.trim(),
      port: parseInt(port, 10) || 22,
      connectTimeoutSec: Math.max(5, Math.min(300, parseInt(connectTimeoutSec, 10) || 60)),
      autoReconnectSec: Number.isFinite(parsedReconnect)
        ? Math.max(0, Math.min(300, parsedReconnect))
        : defaultAutoReconnectSec,
      username: username.trim(),
      authType,
      password: authType === 'password' ? password : '',
      privateKeyPath: authType === 'privateKey' ? privateKeyPath : '',
      passphrase: authType === 'privateKey' ? passphrase : '',
      fileProtocol,
      ftpPort: parseInt(ftpPort, 10) || 21,
      ftpSameAsSsh,
      ftpUsername: ftpSameAsSsh ? '' : ftpUsername.trim(),
      ftpPassword: ftpSameAsSsh ? '' : ftpPassword,
      ftpSecure,
      folderId: folderId || null,
      deleted: false
    };
  };

  const canSubmit =
    connType === 'local'
      ? true
      : connType === 'serial'
        ? Boolean(serialPort.trim())
        : Boolean(host.trim() && username.trim());

  const handlePickCwd = async () => {
    try {
      const p = await window.aiterm.pickFolder('选择初始目录');
      if (p) setLocalCwd(p);
    } catch {
      /* ignore */
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    const item = buildHostItem();
    if (editOnly && onSaveOnly) {
      await onSaveOnly(item);
      onClose();
    } else {
      await onConnect(item, saveToHosts);
    }
  };

  const handlePickKey = async () => {
    const p = await window.aiterm.pickPrivateKey();
    if (p) setPrivateKeyPath(p);
  };

  const handleApplyTemplate = (tplId: string) => {
    setSelectedTemplateId(tplId);
    const tpl = passwordTemplates.find((t) => t.id === tplId);
    if (!tpl) return;
    if (tpl.username) setUsername(tpl.username);
    setAuthType(tpl.authType || 'password');
    if (tpl.authType === 'privateKey') {
      setPrivateKeyPath(tpl.privateKeyPath || '');
      setPassphrase(tpl.passphrase || '');
    } else {
      setPassword(tpl.password || '');
    }
    onToast?.(`已应用密码模板：${tpl.name}`, 'success');
  };

  const handleQuickSaveTemplate = async () => {
    const clean = quickTplName.trim();
    if (!clean || !onSavePasswordTemplates) return;
    const item: PasswordTemplate = {
      id: `tpl-${Date.now()}`,
      name: clean,
      username: username.trim() || undefined,
      authType,
      password: authType === 'password' ? password : '',
      privateKeyPath: authType === 'privateKey' ? privateKeyPath.trim() : '',
      passphrase: authType === 'privateKey' ? passphrase : ''
    };
    await onSavePasswordTemplates([item, ...passwordTemplates]);
    setSelectedTemplateId(item.id);
    setSavingTplOpen(false);
    setQuickTplName('');
    onToast?.(`已保存为密码模板：${clean}`, 'success');
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-[2px] flex items-center justify-center p-4">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-[480px] rounded-xl bg-[#18191d] border border-[#2a2c34] shadow-2xl overflow-hidden flex flex-col"
      >
        <div className="px-5 py-3.5 border-b border-[#26282e] flex items-center justify-between">
          <div>
            <h2 className="text-[13px] font-semibold text-[#eceef1]">
              {editOnly
                ? `编辑连接配置 · ${initialHost?.name || ''}`
                : initialHost
                  ? `${connType === 'local' ? '打开' : '连接'} · ${initialHost.name}`
                  : connType === 'local'
                    ? '新建本机终端'
                    : '新建会话连接'}
            </h2>
            <p className="text-[11px] text-[#7a808c] mt-0.5">
              {isMac
                ? '支持 SSH 远程主机（SFTP/SCP/FTP）、本机终端与本地串口调试 (/dev/cu.*)'
                : '支持 SSH 远程主机（SFTP/SCP/FTP）、本机终端与本地 COM 串口调试'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-7 h-7 rounded-md hover:bg-[#22242a] flex items-center justify-center text-[#8e939e] hover:text-[#eceef1] transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-3.5 text-xs max-h-[75vh] overflow-y-auto">
          {/* Connection Type Switcher: SSH vs Serial */}
          <div>
            <label className="block text-[#9a9fa8] mb-1.5 font-medium">连接方式</label>
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => setConnType('ssh')}
                className={`flex items-center gap-2.5 px-3 py-2 rounded-lg border text-left transition-colors ${
                  connType === 'ssh'
                    ? 'border-[#3b82f6] bg-[#3b82f6]/12 text-[#eceef1]'
                    : 'border-[#26282e] bg-[#101114] text-[#9a9fa8] hover:border-[#353842] hover:text-[#eceef1]'
                }`}
              >
                <Server className={`w-4 h-4 shrink-0 ${connType === 'ssh' ? 'text-[#3b82f6]' : 'text-[#636873]'}`} />
                <div className="min-w-0">
                  <div className="font-medium text-xs">SSH 远程主机</div>
                  <div className="text-[10px] text-[#7a808c] truncate">终端 + SFTP/SCP/FTP</div>
                </div>
              </button>
              <button
                type="button"
                onClick={() => {
                  setConnType('serial');
                  refreshSerialPorts(!initialHost);
                }}
                className={`flex items-center gap-2.5 px-3 py-2 rounded-lg border text-left transition-colors ${
                  connType === 'serial'
                    ? 'border-[#c084fc] bg-[#c084fc]/12 text-[#eceef1]'
                    : 'border-[#26282e] bg-[#101114] text-[#9a9fa8] hover:border-[#353842] hover:text-[#eceef1]'
                }`}
              >
                <Cpu className={`w-4 h-4 shrink-0 ${connType === 'serial' ? 'text-[#c084fc]' : 'text-[#636873]'}`} />
                <div className="min-w-0">
                  <div className="font-medium text-xs">串口调试 (Serial)</div>
                  <div className="text-[10px] text-[#7a808c] truncate">
                    {isMac ? '/dev/cu.* · 波特率调试' : 'COM 端口 · 波特率调试'}
                  </div>
                </div>
              </button>
              <button
                type="button"
                onClick={() => {
                  setConnType('local');
                  loadLocalShells();
                }}
                className={`flex items-center gap-2.5 px-3 py-2 rounded-lg border text-left transition-colors ${
                  connType === 'local'
                    ? 'border-[#4ade80] bg-[#4ade80]/12 text-[#eceef1]'
                    : 'border-[#26282e] bg-[#101114] text-[#9a9fa8] hover:border-[#353842] hover:text-[#eceef1]'
                }`}
              >
                <Terminal className={`w-4 h-4 shrink-0 ${connType === 'local' ? 'text-[#4ade80]' : 'text-[#636873]'}`} />
                <div className="min-w-0">
                  <div className="font-medium text-xs">本机终端 Local</div>
                  <div className="text-[10px] text-[#7a808c] truncate">
                    {isMac ? 'zsh / bash · 本地 Shell' : 'PowerShell / CMD'}
                  </div>
                </div>
              </button>
            </div>
          </div>

          {/* Name + Group */}
          <div className="grid grid-cols-3 gap-2.5">
            <div className={folders.filter((f) => !f.deleted).length > 0 ? 'col-span-2' : 'col-span-3'}>
              <label className="block text-[#9a9fa8] mb-1.5 font-medium">会话名称</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={connType === 'serial' ? '例如：RK3568 调试串口' : connType === 'local' ? '本机终端' : '例如：Linux 开发机'}
                className="w-full px-3 py-2 rounded-lg bg-[#101114] border border-[#26282e] outline-none focus:border-[#3b82f6] text-[#eceef1] placeholder:text-[#555a66] transition-colors"
              />
            </div>
            {folders.filter((f) => !f.deleted).length > 0 && (
              <div>
                <label className="block text-[#9a9fa8] mb-1.5 font-medium">所属分组</label>
                <select
                  value={folderId}
                  onChange={(e) => setFolderId(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-lg bg-[#101114] border border-[#26282e] outline-none focus:border-[#3b82f6] text-[#eceef1]"
                >
                  <option value="">根目录</option>
                  {folders
                    .filter((f) => !f.deleted)
                    .map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name}
                      </option>
                    ))}
                </select>
              </div>
            )}
          </div>

          {connType === 'local' ? (
            /* ===== LOCAL TERMINAL CONFIGURATION ===== */
            <div className="space-y-3 pt-1">
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-[#9a9fa8] font-medium">Shell</label>
                  <button
                    type="button"
                    onClick={loadLocalShells}
                    className="text-[11px] text-[#60a5fa] hover:underline flex items-center gap-1"
                  >
                    <RefreshCw className={`w-3 h-3 ${loadingShells ? 'animate-spin' : ''}`} />
                    <span>{loadingShells ? '扫描中...' : '刷新'}</span>
                  </button>
                </div>
                <select
                  value={localShell}
                  onChange={(e) => setLocalShell(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-[#101114] border border-[#26282e] outline-none focus:border-[#4ade80] text-[#eceef1]"
                >
                  <option value="">默认 Shell (自动)</option>
                  {localShell && !localShells.some((sh) => sh.path === localShell) && (
                    <option value={localShell}>{localShell}</option>
                  )}
                  {localShells.map((sh) => (
                    <option key={sh.id + sh.path} value={sh.path}>
                      {sh.name} — {sh.path}
                      {sh.isDefault ? ' (系统默认)' : ''}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[#9a9fa8] mb-1.5 font-medium">初始目录</label>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={localCwd}
                    onChange={(e) => setLocalCwd(e.target.value)}
                    placeholder="默认：用户主目录 (~)"
                    className="flex-1 min-w-0 px-3 py-2 rounded-lg bg-[#101114] border border-[#26282e] outline-none focus:border-[#4ade80] font-mono text-[#eceef1] placeholder:text-[#555a66]"
                  />
                  <button
                    type="button"
                    onClick={handlePickCwd}
                    className="px-2.5 rounded-lg border border-[#26282e] bg-[#22242a] hover:border-[#4ade80] text-[#9a9fa8] hover:text-[#eceef1] flex items-center gap-1.5 shrink-0"
                  >
                    <FolderOpen className="w-4 h-4" />
                    <span>选择文件夹</span>
                  </button>
                </div>
              </div>
              <p className="text-[11px] text-[#636873]">
                本机终端直接在本机启动真实 PTY，无需账号密码；左侧文件树将显示本机文件系统。
              </p>
            </div>
          ) : connType === 'serial' ? (
            /* ===== SERIAL PORT CONFIGURATION (Xshell-complete) ===== */
            <div className="space-y-3 pt-1">
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-[#9a9fa8] font-medium">端口号 (P)</label>
                  <button
                    type="button"
                    onClick={() => refreshSerialPorts(true)}
                    className="text-[11px] text-[#60a5fa] hover:underline flex items-center gap-1"
                  >
                    <RefreshCw className={`w-3 h-3 ${loadingPorts ? 'animate-spin' : ''}`} />
                    <span>{loadingPorts ? '扫描中...' : '刷新串口'}</span>
                  </button>
                </div>
                <div className="flex gap-2">
                  <select
                    value={detectedPorts.some((p) => p.path === serialPort) ? serialPort : '__custom__'}
                    onChange={(e) => {
                      if (e.target.value !== '__custom__') setSerialPort(e.target.value);
                    }}
                    className="flex-1 min-w-0 px-3 py-2 rounded-lg bg-[#101114] border border-[#26282e] outline-none focus:border-[#c084fc] text-[#eceef1]"
                  >
                    {detectedPorts.length === 0 ? (
                      <option value="__custom__">
                        {isMac ? '未检测到已连接串口（可右侧手动输入 /dev/cu.*）' : '未检测到已连接 COM 口（可右侧手动输入）'}
                      </option>
                    ) : (
                      <>
                        {detectedPorts.map((p) => (
                          <option key={p.path} value={p.path}>
                            {p.friendlyName}
                          </option>
                        ))}
                        <option value="__custom__">手动输入端口...</option>
                      </>
                    )}
                  </select>
                  <input
                    type="text"
                    value={serialPort}
                    onChange={(e) => setSerialPort(isMac ? e.target.value : e.target.value.toUpperCase())}
                    placeholder={isMac ? '/dev/cu.usbserial' : 'COM1'}
                    className={`${isMac ? 'w-44 text-left' : 'w-24 text-center'} px-2.5 py-2 rounded-lg bg-[#101114] border border-[#26282e] outline-none focus:border-[#c084fc] font-mono text-[#eceef1]`}
                  />
                </div>
              </div>

              {/* Password Template Quick Selector */}
              <div className="p-2.5 rounded-lg bg-[#121317] border border-[#26282e] space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-[#9a9fa8] font-medium">
                    <KeyIcon className="w-3.5 h-3.5 text-[#fbbf24]" />
                    <span>密码模板</span>
                  </span>
                  <div className="flex items-center gap-2">
                    {onSavePasswordTemplates && (
                      <button
                        type="button"
                        onClick={() => {
                          setSavingTplOpen((v) => !v);
                          if (!quickTplName) setQuickTplName(name.trim() || `${username || 'root'} 密码模板`);
                        }}
                        className="text-[11px] text-[#4ade80] hover:underline flex items-center gap-1"
                        title="把当前填写的用户名与密码存为可复用模板"
                      >
                        <Plus className="w-3 h-3" />
                        <span>存为模板</span>
                      </button>
                    )}
                    {onOpenTemplateManager && (
                      <button
                        type="button"
                        onClick={onOpenTemplateManager}
                        className="text-[11px] text-[#60a5fa] hover:underline flex items-center gap-1"
                        title="在系统设置中新增、编辑或删除密码模板"
                      >
                        <Settings className="w-3 h-3" />
                        <span>管理模板</span>
                      </button>
                    )}
                  </div>
                </div>
                <select
                  value={selectedTemplateId}
                  onChange={(e) => handleApplyTemplate(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-md bg-[#101114] border border-[#26282e] outline-none focus:border-[#3b82f6] text-[#eceef1]"
                >
                  <option value="">
                    {passwordTemplates.length > 0
                      ? '-- 选择已有密码模板一键填充 --'
                      : '-- 暂无密码模板（可点右上角「存为模板」或「管理模板」）--'}
                  </option>
                  {passwordTemplates.map((tpl) => (
                    <option key={tpl.id} value={tpl.id}>
                      {tpl.name}
                      {tpl.username ? ` (${tpl.username})` : ''}
                      {tpl.authType === 'privateKey' ? ' [私钥]' : ' [密码]'}
                    </option>
                  ))}
                </select>
                {savingTplOpen && (
                  <div className="flex items-center gap-1.5 pt-0.5">
                    <input
                      type="text"
                      value={quickTplName}
                      onChange={(e) => setQuickTplName(e.target.value)}
                      placeholder="输入模板名称，例如：板卡通用 Root"
                      className="flex-1 px-2.5 py-1.5 rounded-md bg-[#101114] border border-[#3b82f6]/60 outline-none text-[#eceef1] text-[11px]"
                    />
                    <button
                      type="button"
                      onClick={handleQuickSaveTemplate}
                      className="px-2.5 py-1.5 rounded-md bg-[#3b82f6] hover:bg-[#2563eb] text-white text-[11px] font-medium shrink-0"
                    >
                      保存
                    </button>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[#9a9fa8] mb-1.5 font-medium">波特率 (B)</label>
                  <div className="flex gap-1.5">
                    <select
                      value={BAUD_PRESETS.includes(Number(baudRate)) ? baudRate : '__custom__'}
                      onChange={(e) => {
                        if (e.target.value !== '__custom__') setBaudRate(e.target.value);
                      }}
                      className="flex-1 px-2.5 py-2 rounded-lg bg-[#101114] border border-[#26282e] outline-none focus:border-[#c084fc] font-mono text-[#eceef1]"
                    >
                      {BAUD_PRESETS.map((b) => (
                        <option key={b} value={String(b)}>
                          {b}
                        </option>
                      ))}
                      <option value="__custom__">自定义</option>
                    </select>
                    <input
                      type="text"
                      value={baudRate}
                      onChange={(e) => setBaudRate(e.target.value.replace(/\D/g, ''))}
                      className="w-20 px-2 py-2 rounded-lg bg-[#101114] border border-[#26282e] outline-none focus:border-[#c084fc] font-mono text-[#eceef1] text-center"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[#9a9fa8] mb-1.5 font-medium">数据位 (D)</label>
                  <select
                    value={String(dataBits)}
                    onChange={(e) => setDataBits(Number(e.target.value) as 5 | 6 | 7 | 8)}
                    className="w-full px-3 py-2 rounded-lg bg-[#101114] border border-[#26282e] outline-none focus:border-[#c084fc] font-mono text-[#eceef1]"
                  >
                    <option value="8">8</option>
                    <option value="7">7</option>
                    <option value="6">6</option>
                    <option value="5">5</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-[#9a9fa8] mb-1.5 font-medium">停止位 (S)</label>
                  <select
                    value={stopBits}
                    onChange={(e) => setStopBits(e.target.value as '1' | '1.5' | '2')}
                    className="w-full px-2.5 py-2 rounded-lg bg-[#101114] border border-[#26282e] outline-none focus:border-[#c084fc] font-mono text-[#eceef1]"
                  >
                    <option value="1">1</option>
                    <option value="1.5">1.5</option>
                    <option value="2">2</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[#9a9fa8] mb-1.5 font-medium">奇偶校验 (A)</label>
                  <select
                    value={parity}
                    onChange={(e) => setParity(e.target.value as any)}
                    className="w-full px-2.5 py-2 rounded-lg bg-[#101114] border border-[#26282e] outline-none focus:border-[#c084fc] text-[#eceef1]"
                  >
                    <option value="none">无 (None)</option>
                    <option value="odd">奇校验 (Odd)</option>
                    <option value="even">偶校验 (Even)</option>
                    <option value="mark">标记 (Mark)</option>
                    <option value="space">空格 (Space)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[#9a9fa8] mb-1.5 font-medium">流控制 (F)</label>
                  <select
                    value={flowControl}
                    onChange={(e) => setFlowControl(e.target.value as any)}
                    className="w-full px-2.5 py-2 rounded-lg bg-[#101114] border border-[#26282e] outline-none focus:border-[#c084fc] text-[#eceef1]"
                  >
                    <option value="none">无 (None)</option>
                    <option value="rtscts">RTS/CTS</option>
                    <option value="xonxoff">XON/XOFF</option>
                    <option value="both">RTS/CTS + XON</option>
                  </select>
                </div>
              </div>
            </div>
          ) : (
            /* ===== SSH + FILE PROTOCOL CONFIGURATION ===== */
            <>
              <div className="grid grid-cols-12 gap-2.5">
                <div className="col-span-8">
                  <label className="block text-[#9a9fa8] mb-1.5 font-medium">主机 IP / 域名</label>
                  <input
                    type="text"
                    required
                    value={host}
                    onChange={(e) => setHost(e.target.value)}
                    placeholder="192.168.1.100"
                    className="w-full px-3 py-2 rounded-lg bg-[#101114] border border-[#26282e] outline-none focus:border-[#3b82f6] font-mono text-[#eceef1] transition-colors"
                  />
                </div>
                <div className="col-span-4">
                  <label className="block text-[#9a9fa8] mb-1.5 font-medium">SSH 端口</label>
                  <input
                    type="text"
                    value={port}
                    onChange={(e) => setPort(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-[#101114] border border-[#26282e] outline-none focus:border-[#3b82f6] font-mono text-[#eceef1] transition-colors"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[#9a9fa8] mb-1.5 font-medium" title="SSH 握手与 TCP 连接超时时间（5~300 秒）">
                    超时 (秒)
                  </label>
                  <input
                    type="number"
                    min={5}
                    max={300}
                    value={connectTimeoutSec}
                    onChange={(e) => setConnectTimeoutSec(e.target.value)}
                    placeholder="60"
                    className="w-full px-2.5 py-2 rounded-lg bg-[#101114] border border-[#26282e] outline-none focus:border-[#3b82f6] font-mono text-[#eceef1] transition-colors"
                  />
                </div>
                <div>
                  <label
                    className="flex items-center justify-between text-[#9a9fa8] mb-1.5 font-medium"
                    title="断线后后台无缝自动重连窗口时长（0~300 秒，填 0 关闭自动重连）"
                  >
                    <span>断线自动重连 (秒)</span>
                    <span className="text-[10px] font-normal text-[#636873]">0=关闭</span>
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={300}
                    value={autoReconnectSec}
                    onChange={(e) => setAutoReconnectSec(e.target.value)}
                    placeholder="30"
                    className="w-full px-2.5 py-2 rounded-lg bg-[#101114] border border-[#26282e] outline-none focus:border-[#3b82f6] font-mono text-[#eceef1] transition-colors"
                  />
                </div>
              </div>

              {/* Password Template Quick Selector */}
              <div className="p-2.5 rounded-lg bg-[#121317] border border-[#26282e] space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-[#9a9fa8] font-medium">
                    <KeyIcon className="w-3.5 h-3.5 text-[#fbbf24]" />
                    <span>密码模板</span>
                  </span>
                  <div className="flex items-center gap-2">
                    {onSavePasswordTemplates && (
                      <button
                        type="button"
                        onClick={() => {
                          setSavingTplOpen((v) => !v);
                          if (!quickTplName) setQuickTplName(name.trim() || `${username || 'root'} 密码模板`);
                        }}
                        className="text-[11px] text-[#4ade80] hover:underline flex items-center gap-1"
                        title="把当前填写的用户名与密码存为可复用模板"
                      >
                        <Plus className="w-3 h-3" />
                        <span>存为模板</span>
                      </button>
                    )}
                    {onOpenTemplateManager && (
                      <button
                        type="button"
                        onClick={onOpenTemplateManager}
                        className="text-[11px] text-[#60a5fa] hover:underline flex items-center gap-1"
                        title="在系统设置中新增、编辑或删除密码模板"
                      >
                        <Settings className="w-3 h-3" />
                        <span>管理模板</span>
                      </button>
                    )}
                  </div>
                </div>
                <select
                  value={selectedTemplateId}
                  onChange={(e) => handleApplyTemplate(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-md bg-[#101114] border border-[#26282e] outline-none focus:border-[#3b82f6] text-[#eceef1]"
                >
                  <option value="">
                    {passwordTemplates.length > 0
                      ? '-- 选择已有密码模板一键填充 --'
                      : '-- 暂无密码模板（可点右上角「存为模板」或「管理模板」）--'}
                  </option>
                  {passwordTemplates.map((tpl) => (
                    <option key={tpl.id} value={tpl.id}>
                      {tpl.name}
                      {tpl.username ? ` (${tpl.username})` : ''}
                      {tpl.authType === 'privateKey' ? ' [私钥]' : ' [密码]'}
                    </option>
                  ))}
                </select>
                {savingTplOpen && (
                  <div className="flex items-center gap-1.5 pt-0.5">
                    <input
                      type="text"
                      value={quickTplName}
                      onChange={(e) => setQuickTplName(e.target.value)}
                      placeholder="输入模板名称，例如：板卡通用 Root"
                      className="flex-1 px-2.5 py-1.5 rounded-md bg-[#101114] border border-[#3b82f6]/60 outline-none text-[#eceef1] text-[11px]"
                    />
                    <button
                      type="button"
                      onClick={handleQuickSaveTemplate}
                      className="px-2.5 py-1.5 rounded-md bg-[#3b82f6] hover:bg-[#2563eb] text-white text-[11px] font-medium shrink-0"
                    >
                      保存
                    </button>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[#9a9fa8] mb-1.5 font-medium">用户名</label>
                  <input
                    type="text"
                    required
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-[#101114] border border-[#26282e] outline-none focus:border-[#3b82f6] font-mono text-[#eceef1] transition-colors"
                  />
                </div>
                <div>
                  <label className="block text-[#9a9fa8] mb-1.5 font-medium">认证方式</label>
                  <select
                    value={authType}
                    onChange={(e) => setAuthType(e.target.value as 'password' | 'privateKey')}
                    className="w-full px-3 py-2 rounded-lg bg-[#101114] border border-[#26282e] outline-none focus:border-[#3b82f6] text-[#eceef1]"
                  >
                    <option value="password">密码认证</option>
                    <option value="privateKey">SSH 私钥文件</option>
                  </select>
                </div>
              </div>

              {authType === 'password' ? (
                <div>
                  <label className="block text-[#9a9fa8] mb-1.5 font-medium">密码</label>
                  <input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="输入 SSH 登录密码"
                    autoFocus
                    className="w-full px-3 py-2 rounded-lg bg-[#101114] border border-[#26282e] outline-none focus:border-[#3b82f6] font-mono text-[#eceef1] placeholder:text-[#555a66] transition-colors"
                  />
                </div>
              ) : (
                <div className="space-y-2.5">
                  <div>
                    <label className="block text-[#9a9fa8] mb-1.5 font-medium">私钥文件路径</label>
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        value={privateKeyPath}
                        onChange={(e) => setPrivateKeyPath(e.target.value)}
                        placeholder="C:\Users\...\id_ed25519"
                        className="flex-1 px-3 py-2 rounded-lg bg-[#101114] border border-[#26282e] outline-none focus:border-[#3b82f6] font-mono text-[#eceef1]"
                      />
                      <button
                        type="button"
                        onClick={handlePickKey}
                        className="px-2.5 rounded-lg border border-[#26282e] bg-[#22242a] hover:border-[#3b82f6] text-[#9a9fa8] hover:text-[#eceef1]"
                      >
                        <FolderOpen className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                  <div>
                    <label className="block text-[#9a9fa8] mb-1.5 font-medium">私钥密码（可选）</label>
                    <input
                      type="password"
                      value={passphrase}
                      onChange={(e) => setPassphrase(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg bg-[#101114] border border-[#26282e] outline-none focus:border-[#3b82f6] font-mono text-[#eceef1]"
                    />
                  </div>
                </div>
              )}

              {/* File Tree Protocol Selector: SFTP vs SCP vs FTP */}
              <div className="pt-3 border-t border-[#26282e] space-y-2.5">
                <label className="block text-[#9a9fa8] font-medium">左侧文件树同步方式</label>
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => setFileProtocol('sftp')}
                    className={`flex flex-col gap-1 px-2.5 py-2 rounded-lg border text-left transition-colors ${
                      fileProtocol === 'sftp'
                        ? 'border-[#3b82f6] bg-[#3b82f6]/12 text-[#eceef1]'
                        : 'border-[#26282e] bg-[#101114] text-[#9a9fa8] hover:border-[#353842] hover:text-[#eceef1]'
                    }`}
                  >
                    <div className="flex items-center gap-1.5">
                      <Server className={`w-3.5 h-3.5 shrink-0 ${fileProtocol === 'sftp' ? 'text-[#3b82f6]' : 'text-[#636873]'}`} />
                      <span className="font-medium text-xs">SFTP</span>
                    </div>
                    <div className="text-[10px] text-[#7a808c] truncate">SSH 加密子系统</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setFileProtocol('scp')}
                    className={`flex flex-col gap-1 px-2.5 py-2 rounded-lg border text-left transition-colors ${
                      fileProtocol === 'scp'
                        ? 'border-[#3b82f6] bg-[#3b82f6]/12 text-[#eceef1]'
                        : 'border-[#26282e] bg-[#101114] text-[#9a9fa8] hover:border-[#353842] hover:text-[#eceef1]'
                    }`}
                  >
                    <div className="flex items-center gap-1.5">
                      <Terminal className={`w-3.5 h-3.5 shrink-0 ${fileProtocol === 'scp' ? 'text-[#3b82f6]' : 'text-[#636873]'}`} />
                      <span className="font-medium text-xs">SCP</span>
                    </div>
                    <div className="text-[10px] text-[#7a808c] truncate">兼容无 SFTP 设备</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setFileProtocol('ftp')}
                    className={`flex flex-col gap-1 px-2.5 py-2 rounded-lg border text-left transition-colors ${
                      fileProtocol === 'ftp'
                        ? 'border-[#3b82f6] bg-[#3b82f6]/12 text-[#eceef1]'
                        : 'border-[#26282e] bg-[#101114] text-[#9a9fa8] hover:border-[#353842] hover:text-[#eceef1]'
                    }`}
                  >
                    <div className="flex items-center gap-1.5">
                      <HardDrive className={`w-3.5 h-3.5 shrink-0 ${fileProtocol === 'ftp' ? 'text-[#3b82f6]' : 'text-[#636873]'}`} />
                      <span className="font-medium text-xs">FTP / FTPS</span>
                    </div>
                    <div className="text-[10px] text-[#7a808c] truncate">独立 FTP 端口</div>
                  </button>
                </div>

                {fileProtocol === 'ftp' && (
                  <div className="p-3 rounded-lg bg-[#121317] border border-[#26282e] space-y-2.5">
                    <div className="grid grid-cols-2 gap-2.5 items-end">
                      <div>
                        <label className="block text-[#9a9fa8] mb-1 text-[11px]">FTP 端口</label>
                        <input
                          type="text"
                          value={ftpPort}
                          onChange={(e) => setFtpPort(e.target.value)}
                          placeholder="21"
                          className="w-full px-2.5 py-1.5 rounded-md bg-[#101114] border border-[#26282e] outline-none focus:border-[#3b82f6] font-mono text-[#eceef1]"
                        />
                      </div>
                      <label className="flex items-center gap-2 pb-1.5 cursor-pointer text-[#9a9fa8] text-[11px]">
                        <input
                          type="checkbox"
                          checked={ftpSecure}
                          onChange={(e) => setFtpSecure(e.target.checked)}
                          className="accent-[#3b82f6]"
                        />
                        <span>启用 FTPS (TLS 加密)</span>
                      </label>
                    </div>

                    <label className="flex items-center gap-2 cursor-pointer text-[#9a9fa8] text-[11px]">
                      <input
                        type="checkbox"
                        checked={ftpSameAsSsh}
                        onChange={(e) => setFtpSameAsSsh(e.target.checked)}
                        className="accent-[#3b82f6]"
                      />
                      <span>使用与 SSH 相同的账号和密码</span>
                    </label>

                    {!ftpSameAsSsh && (
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          type="text"
                          value={ftpUsername}
                          onChange={(e) => setFtpUsername(e.target.value)}
                          placeholder="FTP 用户名"
                          className="px-2.5 py-1.5 rounded-md bg-[#101114] border border-[#26282e] outline-none focus:border-[#3b82f6] font-mono text-[#eceef1] placeholder:text-[#555a66]"
                        />
                        <input
                          type="password"
                          value={ftpPassword}
                          onChange={(e) => setFtpPassword(e.target.value)}
                          placeholder="FTP 密码"
                          className="px-2.5 py-1.5 rounded-md bg-[#101114] border border-[#26282e] outline-none focus:border-[#3b82f6] font-mono text-[#eceef1] placeholder:text-[#555a66]"
                        />
                      </div>
                    )}
                  </div>
                )}
              </div>
            </>
          )}

          {!editOnly && (
            <label className="flex items-center gap-2 pt-1 cursor-pointer text-[#9a9fa8]">
              <input
                type="checkbox"
                checked={saveToHosts}
                onChange={(e) => setSaveToHosts(e.target.checked)}
                className="accent-[#3b82f6]"
              />
              <span>保存到本地连接管理器</span>
            </label>
          )}

          {errorMsg && (
            <div className="p-2.5 rounded-lg bg-[#ef4444]/10 border border-[#ef4444]/35 text-[#f87171] text-xs break-all">
              {errorMsg}
            </div>
          )}
        </div>

        <div className="px-5 py-3 border-t border-[#26282e] bg-[#141518] flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-1.5 rounded-lg border border-[#26282e] bg-[#1b1c20] hover:bg-[#22242a] text-xs text-[#eceef1] transition-colors"
          >
            取消
          </button>
          {onSaveOnly && !editOnly && (
            <button
              type="button"
              disabled={connecting || !canSubmit}
              onClick={async () => {
                if (!canSubmit) return;
                await onSaveOnly(buildHostItem());
                onClose();
              }}
              className="px-3.5 py-1.5 rounded-lg border border-[#2e313a] bg-[#22242a] hover:bg-[#2b2e38] text-xs text-[#eceef1] transition-colors disabled:opacity-50"
            >
              仅保存
            </button>
          )}
          <button
            type="submit"
            disabled={connecting || !canSubmit}
            className={`px-4 py-1.5 rounded-lg text-white text-xs font-medium flex items-center gap-1.5 transition-colors disabled:opacity-50 ${
              connType === 'serial'
                ? 'bg-[#9333ea] hover:bg-[#7e22ce]'
                : connType === 'local'
                  ? 'bg-[#16a34a] hover:bg-[#15803d]'
                  : 'bg-[#3b82f6] hover:bg-[#2563eb]'
            }`}
          >
            {connecting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>
              {editOnly
                ? '保存修改'
                : connecting
                  ? connType === 'local' ? '正在启动...' : '正在连接...'
                  : connType === 'serial'
                    ? '打开串口终端'
                    : connType === 'local'
                      ? '打开本机终端'
                      : '连接并打开终端'}
            </span>
          </button>
        </div>
      </form>
    </div>
  );
};

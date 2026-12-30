/**
 * Windows ConPTY bridge (zero node-gyp / zero native Node addon).
 *
 * A tiny PowerShell host script P/Invokes kernel32 ConPTY APIs (CreatePseudoConsole / ResizePseudoConsole /
 * ClosePseudoConsole) through an in-memory `Add-Type` C# class, spawns the requested shell attached to the
 * pseudo console and pumps bytes:
 *
 *   parent stdin  --(framed)-->  ConPTY input pipe      frame = 1 byte type + 4 byte LE length + payload
 *                                  'D' raw input bytes (UTF-8)
 *                                  'R' resize: uint16 cols, uint16 rows
 *                                  'X' terminate
 *   ConPTY output pipe  -->  parent stdout (raw UTF-8 VT stream)
 *   status lines on stderr: __PTY_READY__:<pid> / __PTY_EXIT__:<code> / __PTY_ERR__:<message>
 *
 * IMPORTANT: this script must stay pure ASCII (Windows PowerShell 5.1 reads BOM-less files as ANSI)
 * and C# 5 compatible (csc.exe shipped with .NET Framework 4.x is used by Windows PowerShell 5.1).
 * It must not contain backticks or the "${" sequence (it is embedded in a JS template literal).
 */
export const CONPTY_BRIDGE_PS1 = String.raw`param(
  [int]$Cols = 120,
  [int]$Rows = 30,
  [string]$CwdB64 = '',
  [string]$CmdB64 = ''
)
$ErrorActionPreference = 'Stop'
function Decode-B64([string]$s) {
  if ([string]::IsNullOrEmpty($s)) { return '' }
  return [System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($s))
}
$cwd = Decode-B64 $CwdB64
$cmdline = Decode-B64 $CmdB64

$src = @'
using System;
using System.IO;
using System.Text;
using System.Threading;
using System.Runtime.InteropServices;
using Microsoft.Win32.SafeHandles;

namespace AitConPty
{
    public static class Host
    {
        [StructLayout(LayoutKind.Sequential)]
        struct COORD { public short X; public short Y; }

        [StructLayout(LayoutKind.Sequential)]
        struct PROCESS_INFORMATION
        {
            public IntPtr hProcess;
            public IntPtr hThread;
            public int dwProcessId;
            public int dwThreadId;
        }

        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        struct STARTUPINFO
        {
            public int cb;
            public string lpReserved;
            public string lpDesktop;
            public string lpTitle;
            public int dwX;
            public int dwY;
            public int dwXSize;
            public int dwYSize;
            public int dwXCountChars;
            public int dwYCountChars;
            public int dwFillAttribute;
            public int dwFlags;
            public short wShowWindow;
            public short cbReserved2;
            public IntPtr lpReserved2;
            public IntPtr hStdInput;
            public IntPtr hStdOutput;
            public IntPtr hStdError;
        }

        [StructLayout(LayoutKind.Sequential)]
        struct STARTUPINFOEX
        {
            public STARTUPINFO StartupInfo;
            public IntPtr lpAttributeList;
        }

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode)]
        static extern IntPtr GetModuleHandle(string lpModuleName);

        [DllImport("kernel32.dll", CharSet = CharSet.Ansi, ExactSpelling = true)]
        static extern IntPtr GetProcAddress(IntPtr hModule, string lpProcName);

        [DllImport("kernel32.dll", SetLastError = true)]
        static extern bool CreatePipe(out IntPtr hReadPipe, out IntPtr hWritePipe, IntPtr lpPipeAttributes, int nSize);

        [DllImport("kernel32.dll")]
        static extern int CreatePseudoConsole(COORD size, IntPtr hInput, IntPtr hOutput, uint dwFlags, out IntPtr phPC);

        [DllImport("kernel32.dll")]
        static extern int ResizePseudoConsole(IntPtr hPC, COORD size);

        [DllImport("kernel32.dll")]
        static extern void ClosePseudoConsole(IntPtr hPC);

        [DllImport("kernel32.dll", SetLastError = true)]
        static extern bool InitializeProcThreadAttributeList(IntPtr lpAttributeList, int dwAttributeCount, int dwFlags, ref IntPtr lpSize);

        [DllImport("kernel32.dll", SetLastError = true)]
        static extern bool UpdateProcThreadAttribute(IntPtr lpAttributeList, uint dwFlags, IntPtr attribute, IntPtr lpValue, IntPtr cbSize, IntPtr lpPreviousValue, IntPtr lpReturnSize);

        [DllImport("kernel32.dll")]
        static extern void DeleteProcThreadAttributeList(IntPtr lpAttributeList);

        [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode, EntryPoint = "CreateProcessW")]
        static extern bool CreateProcess(string lpApplicationName, StringBuilder lpCommandLine, IntPtr lpProcessAttributes, IntPtr lpThreadAttributes, bool bInheritHandles, uint dwCreationFlags, IntPtr lpEnvironment, string lpCurrentDirectory, ref STARTUPINFOEX lpStartupInfo, out PROCESS_INFORMATION lpProcessInformation);

        [DllImport("kernel32.dll", SetLastError = true)]
        static extern bool CloseHandle(IntPtr hObject);

        [DllImport("kernel32.dll", SetLastError = true)]
        static extern uint WaitForSingleObject(IntPtr hHandle, uint dwMilliseconds);

        [DllImport("kernel32.dll", SetLastError = true)]
        static extern bool GetExitCodeProcess(IntPtr hProcess, out uint lpExitCode);

        [DllImport("kernel32.dll", SetLastError = true)]
        static extern bool TerminateProcess(IntPtr hProcess, uint uExitCode);

        const uint EXTENDED_STARTUPINFO_PRESENT = 0x00080000;
        const int PROC_THREAD_ATTRIBUTE_PSEUDOCONSOLE = 0x00020016;

        static void Err(string s)
        {
            Console.Error.WriteLine(s);
            Console.Error.Flush();
        }

        static bool ReadExact(Stream s, byte[] buf, int count)
        {
            int off = 0;
            while (off < count)
            {
                int n;
                try { n = s.Read(buf, off, count - off); }
                catch (Exception) { return false; }
                if (n <= 0) return false;
                off += n;
            }
            return true;
        }

        static COORD MakeCoord(int cols, int rows)
        {
            COORD c;
            c.X = (short)Math.Max(1, Math.Min(32767, cols));
            c.Y = (short)Math.Max(1, Math.Min(32767, rows));
            return c;
        }

        public static bool IsSupported()
        {
            try
            {
                IntPtr h = GetModuleHandle("kernel32.dll");
                if (h == IntPtr.Zero) return false;
                return GetProcAddress(h, "CreatePseudoConsole") != IntPtr.Zero;
            }
            catch (Exception) { return false; }
        }

        public static int Run(int cols, int rows, string cwd, string cmdline)
        {
            if (!IsSupported())
            {
                Err("__PTY_ERR__:CONPTY_UNSUPPORTED");
                return 2;
            }

            IntPtr inRead, inWrite, outRead, outWrite;
            if (!CreatePipe(out inRead, out inWrite, IntPtr.Zero, 0) || !CreatePipe(out outRead, out outWrite, IntPtr.Zero, 0))
            {
                Err("__PTY_ERR__:CreatePipe failed (" + Marshal.GetLastWin32Error() + ")");
                return 2;
            }

            IntPtr hPC;
            int hr = CreatePseudoConsole(MakeCoord(cols, rows), inRead, outWrite, 0, out hPC);
            if (hr != 0)
            {
                Err("__PTY_ERR__:CreatePseudoConsole failed (HRESULT 0x" + hr.ToString("X8") + ")");
                return 2;
            }
            // The pseudo console owns these two ends now.
            CloseHandle(inRead);
            CloseHandle(outWrite);

            IntPtr attrSize = IntPtr.Zero;
            InitializeProcThreadAttributeList(IntPtr.Zero, 1, 0, ref attrSize);
            IntPtr attrList = Marshal.AllocHGlobal(attrSize);
            if (!InitializeProcThreadAttributeList(attrList, 1, 0, ref attrSize))
            {
                Err("__PTY_ERR__:InitializeProcThreadAttributeList failed (" + Marshal.GetLastWin32Error() + ")");
                return 2;
            }
            if (!UpdateProcThreadAttribute(attrList, 0, (IntPtr)PROC_THREAD_ATTRIBUTE_PSEUDOCONSOLE, hPC, (IntPtr)IntPtr.Size, IntPtr.Zero, IntPtr.Zero))
            {
                Err("__PTY_ERR__:UpdateProcThreadAttribute failed (" + Marshal.GetLastWin32Error() + ")");
                return 2;
            }

            STARTUPINFOEX si = new STARTUPINFOEX();
            si.StartupInfo.cb = Marshal.SizeOf(typeof(STARTUPINFOEX));
            si.lpAttributeList = attrList;

            PROCESS_INFORMATION pi;
            string workDir = (!string.IsNullOrEmpty(cwd) && Directory.Exists(cwd)) ? cwd : null;
            StringBuilder cl = new StringBuilder(cmdline);
            if (!CreateProcess(null, cl, IntPtr.Zero, IntPtr.Zero, false, EXTENDED_STARTUPINFO_PRESENT, IntPtr.Zero, workDir, ref si, out pi))
            {
                int le = Marshal.GetLastWin32Error();
                Err("__PTY_ERR__:CreateProcess failed (" + le + "): " + cmdline);
                return 2;
            }
            DeleteProcThreadAttributeList(attrList);
            CloseHandle(pi.hThread);

            Stream stdin = Console.OpenStandardInput();
            Stream stdout = Console.OpenStandardOutput();
            FileStream ptyIn = new FileStream(new SafeFileHandle(inWrite, true), FileAccess.Write, 4096, false);
            FileStream ptyOut = new FileStream(new SafeFileHandle(outRead, true), FileAccess.Read, 4096, false);

            Err("__PTY_READY__:" + pi.dwProcessId);

            int exitCode = 0;
            IntPtr hProc = pi.hProcess;
            ManualResetEvent exited = new ManualResetEvent(false);
            ManualResetEvent stdinClosed = new ManualResetEvent(false);
            object inLock = new object();

            Thread tOut = new Thread(delegate ()
            {
                byte[] b = new byte[16384];
                try
                {
                    while (true)
                    {
                        int n = ptyOut.Read(b, 0, b.Length);
                        if (n <= 0) break;
                        stdout.Write(b, 0, n);
                        stdout.Flush();
                    }
                }
                catch (Exception) { }
            });
            tOut.IsBackground = true;
            tOut.Start();

            Thread tWait = new Thread(delegate ()
            {
                WaitForSingleObject(hProc, 0xFFFFFFFF);
                uint code;
                if (GetExitCodeProcess(hProc, out code)) exitCode = unchecked((int)code);
                exited.Set();
            });
            tWait.IsBackground = true;
            tWait.Start();

            Thread tIn = new Thread(delegate ()
            {
                byte[] hdr = new byte[5];
                try
                {
                    while (true)
                    {
                        if (!ReadExact(stdin, hdr, 5)) break;
                        char t = (char)hdr[0];
                        int len = BitConverter.ToInt32(hdr, 1);
                        if (len < 0 || len > (1 << 24)) break;
                        byte[] payload = new byte[len];
                        if (len > 0 && !ReadExact(stdin, payload, len)) break;
                        if (t == 'D')
                        {
                            lock (inLock)
                            {
                                ptyIn.Write(payload, 0, len);
                                ptyIn.Flush();
                            }
                        }
                        else if (t == 'R' && len >= 4)
                        {
                            int c = BitConverter.ToUInt16(payload, 0);
                            int r = BitConverter.ToUInt16(payload, 2);
                            ResizePseudoConsole(hPC, MakeCoord(c, r));
                        }
                        else if (t == 'X')
                        {
                            break;
                        }
                    }
                }
                catch (Exception) { }
                stdinClosed.Set();
            });
            tIn.IsBackground = true;
            tIn.Start();

            int which = WaitHandle.WaitAny(new WaitHandle[] { exited, stdinClosed });
            if (which == 1)
            {
                // Parent hung up: terminate the shell and wait for it.
                TerminateProcess(hProc, 1);
                exited.WaitOne(3000);
            }

            // Closing the pseudo console flushes the remaining output and ends the output pipe.
            Thread tClose = new Thread(delegate ()
            {
                try { ClosePseudoConsole(hPC); } catch (Exception) { }
            });
            tClose.IsBackground = true;
            tClose.Start();
            tOut.Join(2500);
            try { stdout.Flush(); } catch (Exception) { }

            Err("__PTY_EXIT__:" + exitCode);
            return exitCode;
        }
    }
}
'@

try {
  Add-Type -TypeDefinition $src -Language CSharp
  [Environment]::SetEnvironmentVariable('COLORTERM', 'truecolor', 'Process')
  $code = [AitConPty.Host]::Run($Cols, $Rows, $cwd, $cmdline)
  exit $code
} catch {
  [Console]::Error.WriteLine('__PTY_ERR__:' + $_.Exception.Message)
  exit 1
}
`;

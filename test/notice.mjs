// Shows the PC's "viewing" note for a few seconds and checks how it behaves: node test/notice.mjs
import { spawn, execFileSync } from 'node:child_process';
const api = `Add-Type 'using System;using System.Runtime.InteropServices;public static class W{[DllImport("user32.dll")]public static extern IntPtr GetForegroundWindow();[DllImport("user32.dll",CharSet=CharSet.Unicode)]public static extern IntPtr FindWindow(string c,string t);[DllImport("user32.dll")]public static extern bool GetWindowDisplayAffinity(IntPtr h,out uint a);[DllImport("user32.dll")]public static extern bool IsWindowVisible(IntPtr h);[DllImport("user32.dll")]public static extern bool EnumChildWindows(IntPtr h,P p,IntPtr l);public delegate bool P(IntPtr h,IntPtr l);[DllImport("user32.dll",CharSet=CharSet.Unicode)]public static extern int GetWindowText(IntPtr h,System.Text.StringBuilder s,int n);[DllImport("user32.dll")]public static extern bool PostMessage(IntPtr h,uint m,IntPtr w,IntPtr l);public static void Press(IntPtr h,string t){EnumChildWindows(h,(c,l)=>{var s=new System.Text.StringBuilder(64);GetWindowText(c,s,64);if(s.ToString()==t)PostMessage(c,0xF5,IntPtr.Zero,IntPtr.Zero);return true;},IntPtr.Zero);}}'; `;
const ps = c => execFileSync('powershell.exe', ['-NoProfile', '-Command', api + c]).toString().trim();
const show = (n, ok, x = '') => { console.log(ok ? 'PASS' : 'FAIL', n, x); if (!ok) process.exitCode = 1; };
const run = mode => { const p = spawn('powershell.exe', ['-NoProfile', '-STA', '-ExecutionPolicy', 'Bypass', '-File', 'notice.ps1', '-Mode', mode, '-Who', 'iPhone']); p.out = ''; p.stdout.on('data', d => p.out += d); p.stderr.on('data', d => console.log('notice:', String(d))); p.gone = new Promise(r => p.on('exit', () => r(true))); return p; };
const until = async f => { for (let i = 0; i < 80; i++) { if (f()) return true; await new Promise(r => setTimeout(r, 100)); } return false; };
const soon = p => Promise.race([p.gone, new Promise(r => setTimeout(r, 4000, false))]);
const front = ps('[W]::GetForegroundWindow()');
const a = run('view'); show('the note appears', await until(() => /SHOWN/.test(a.out)));
const [vis, aff, now] = ps(`$h=[W]::FindWindow([NullString]::Value,'BedRemote notice'); $x=0; [void][W]::GetWindowDisplayAffinity($h,[ref]$x); [W]::IsWindowVisible($h); $x; [W]::GetForegroundWindow()`).split(/\s+/);
show('it is visible, and left out of captures', vis === 'True' && aff === '17', aff); show('it does not take the keyboard', now === front);
ps(`[W]::Press([W]::FindWindow([NullString]::Value,'BedRemote notice'),'Stop')`); show('Stop reports back and closes', await soon(a) && /STOP/.test(a.out));
const b = run('paired'); await until(() => /SHOWN/.test(b.out)); b.stdin.end(); show('it goes when the server goes', await soon(b)); b.kill();
process.exit();

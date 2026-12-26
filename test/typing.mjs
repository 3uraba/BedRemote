// Types into a small text box of its own through native.ps1: node test/typing.mjs
import { spawn } from 'node:child_process';
const form = `
Add-Type -AssemblyName System.Windows.Forms
Add-Type 'using System; using System.Runtime.InteropServices; public static class F { [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow(); [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h); [DllImport("user32.dll")] public static extern void keybd_event(byte k, byte s, uint f, UIntPtr e); }'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
$f = New-Object Windows.Forms.Form; $f.Text = 'BedRemote typing test'; $f.TopMost = $true
$t = New-Object Windows.Forms.TextBox; $t.Multiline = $true; $t.Dock = 'Fill'; $f.Controls.Add($t)
$t.Add_TextChanged({ [Console]::WriteLine('TEXT ' + ($t.Text | ConvertTo-Json -Compress)) })
$f.Add_Shown({ [F]::keybd_event(0x87,0x76,0,[UIntPtr]::Zero); [F]::keybd_event(0x87,0x76,2,[UIntPtr]::Zero); [void][F]::SetForegroundWindow($f.Handle); $t.Focus()
  [Console]::WriteLine($(if ([F]::GetForegroundWindow() -eq $f.Handle) { 'READY' } else { 'NOFOCUS' })) })
$f.Add_Deactivate({ [Console]::WriteLine('NOFOCUS') })
[void]$f.ShowDialog()`;
const box = spawn('powershell.exe', ['-NoProfile', '-STA', '-EncodedCommand', Buffer.from(form, 'utf16le').toString('base64')]);
const native = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', 'native.ps1']);
native.stderr.on('data', d => console.log('native:', String(d)));
let out = ''; box.stdout.on('data', d => out += d);
const until = async f => { for (let i = 0; i < 150; i++) { if (f()) return true; await new Promise(r => setTimeout(r, 100)); } return false; };
const send = m => native.stdin.write(JSON.stringify(m) + '\n');
const text = () => { const l = out.split(/\r?\n/).filter(l => l.startsWith('TEXT ')).at(-1); return l ? JSON.parse(l.slice(5)) : ''; };
const want = 'héllo "wörld" 🎬\r\nab';
try {
  // Only type once our own box is in front, never into something else.
  if (!await until(() => /READY|NOFOCUS/.test(out)) || out.includes('NOFOCUS')) { console.log('FAIL could not focus the test box'); process.exitCode = 1; }
  else {
    send({ op: 'type', back: 0, text: 'xyz' }); send({ op: 'type', back: 3, text: 'héllo "wörld" 🎬' });
    send({ op: 'key', vk: 13 }); send({ op: 'type', back: 0, text: 'b' }); send({ op: 'key', vk: 37 }); send({ op: 'type', back: 0, text: 'a' });
    const ok = await until(() => text() === want);
    console.log(ok ? 'PASS' : 'FAIL', 'typed text, accents, emoji, backspace, enter and arrows', JSON.stringify(text())); if (!ok) process.exitCode = 1;
  }
} finally { box.kill(); native.kill(); process.exit(); }

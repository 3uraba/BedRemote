// Types into a small text box of its own through native.ps1: node test/typing.mjs
import { spawn } from 'node:child_process';
const form = `
Add-Type -AssemblyName System.Windows.Forms
Add-Type 'using System; using System.Runtime.InteropServices; public static class F { [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow(); [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h); [DllImport("user32.dll")] public static extern void keybd_event(byte k, byte s, uint f, UIntPtr e); }'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
$f = New-Object Windows.Forms.Form; $f.Text = 'BedRemote typing test'; $f.TopMost = $true
$t = New-Object Windows.Forms.TextBox; $t.Multiline = $true; $t.Dock = 'Fill'; $f.Controls.Add($t)
$old = [Windows.Forms.Cursor]::Position
$t.Add_TextChanged({ if ($t.Text.Contains('~')) { [Windows.Forms.Cursor]::Position = $old }
  [Console]::WriteLine('TEXT ' + ($t.Text | ConvertTo-Json -Compress)) })
$t.Add_MouseDown({ $p = [Windows.Forms.Cursor]::Position; [Console]::WriteLine("CLICK $($p.X) $($p.Y)") })
$f.Add_Shown({ $b = [Windows.Forms.Screen]::PrimaryScreen.Bounds; $m = $t.PointToScreen((New-Object Drawing.Point 60, 90)); [Console]::WriteLine("SPOT $($m.X) $($m.Y) $($b.Width) $($b.Height)"); [F]::keybd_event(0x87,0x76,0,[UIntPtr]::Zero); [F]::keybd_event(0x87,0x76,2,[UIntPtr]::Zero); [void][F]::SetForegroundWindow($f.Handle); $t.Focus(); [Windows.Forms.Cursor]::Position = $t.PointToScreen((New-Object Drawing.Point 1, 8))
  [Console]::WriteLine($(if ([F]::GetForegroundWindow() -eq $f.Handle) { 'READY' } else { 'NOFOCUS' })) })
$f.Add_Deactivate({ [Console]::WriteLine('NOFOCUS') })
[void]$f.ShowDialog()`;
const box = spawn('powershell.exe', ['-NoProfile', '-STA', '-EncodedCommand', Buffer.from(form, 'utf16le').toString('base64')]);
const native = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', 'native.ps1']);
native.stderr.on('data', d => console.log('native:', String(d)));
let out = ''; box.stdout.on('data', d => out += d);
const until = async f => { for (let i = 0; i < 60; i++) { if (f()) return true; await new Promise(r => setTimeout(r, 100)); } return false; };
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
    // Drag across the first line with the real mouse and type over it, then undo. The clipboard is left alone.
    const rest = ms => new Promise(r => setTimeout(r, ms));
    send({ op: 'down' }); await rest(100); for (let i = 0; i < 10; i++) { send({ op: 'move', x: 20, y: 0 }); await rest(15); } send({ op: 'up' }); await rest(150);
    send({ op: 'type', back: 0, text: 'Z' });
    const over = await until(() => text() === 'Z\r\nab'); console.log(over ? 'PASS' : 'FAIL', 'drag selects text', JSON.stringify(text()));
    send({ op: 'key', vk: 90, ctrl: true });
    const undone = await until(() => text() === want); console.log(undone ? 'PASS' : 'FAIL', 'Ctrl+Z', JSON.stringify(text()));
    const [X, Y, W, H] = out.match(/SPOT (.+)/)[1].trim().split(' ').map(Number), clicks = () => [...out.matchAll(/CLICK (\d+) (\d+)/g)].at(-1)?.slice(1).map(Number) || [];
    send({ op: 'tap', x: X / W, y: Y / H });
    const spot = await until(() => Math.abs(clicks()[0] - X) <= 2 && Math.abs(clicks()[1] - Y) <= 2); console.log(spot ? 'PASS' : 'FAIL', 'a tap clicks the right spot', `wanted ${X},${Y} got ${clicks()}`);
    if (!over || !undone || !spot) process.exitCode = 1;
    send({ op: 'type', back: 0, text: '~' }); await rest(300); // puts the mouse back
  }
} finally { box.kill(); native.kill(); process.exit(); }

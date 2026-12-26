// Captures a small window of its own with screen.ps1 and measures speed: node test/screen.mjs [file to save the window's picture]
import { spawn } from 'node:child_process';
import fs from 'node:fs';
const form = `
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
Add-Type 'using System.Runtime.InteropServices; public static class D { [DllImport("user32.dll")] public static extern bool SetProcessDPIAware(); }'; [void][D]::SetProcessDPIAware()
$s = [Windows.Forms.Screen]::PrimaryScreen.Bounds
$f = New-Object Windows.Forms.Form; $f.FormBorderStyle = 'None'; $f.TopMost = $true; $f.ShowInTaskbar = $false; $f.StartPosition = 'Manual'
$f.SetBounds([int]($s.Width * .4), [int]($s.Height * .4), [int]($s.Width * .2), [int]($s.Height * .2)); $f.BackColor = 'Red'
$l = New-Object Windows.Forms.Label; $l.Text = 'BedRemote screen test'; $l.Dock = 'Fill'; $l.ForeColor = 'White'; $l.Font = New-Object Drawing.Font 'Segoe UI', 14; $f.Controls.Add($l)
$n = 0; $t = New-Object Windows.Forms.Timer; $t.Interval = 30; $t.Add_Tick({ $script:n++; if ($n -gt 100 -and $n -lt 220) { $l.Text = "BedRemote screen test $n" } })
$f.Add_Shown({ [Console]::WriteLine('READY'); $t.Start() }); [void]$f.ShowDialog()`;
const box = spawn('powershell.exe', ['-NoProfile', '-STA', '-EncodedCommand', Buffer.from(form, 'utf16le').toString('base64')]);
await new Promise(r => box.stdout.on('data', d => /READY/.test(d) && r()));
const cap = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', 'screen.ps1']);
cap.stderr.on('data', d => console.log('screen:', String(d)));
const t0 = Date.now(), got = []; let buf = Buffer.alloc(0);
cap.stdout.on('data', d => {
  buf = Buffer.concat([buf, d]);
  while (buf.length >= 4 && buf.length >= 4 + buf.readUInt32LE(0)) {
    const m = buf.subarray(4, 4 + buf.readUInt32LE(0)); buf = buf.subarray(4 + m.length);
    const h = m.readUInt32LE(0), head = JSON.parse(m.subarray(4, 4 + h)), jpg = Buffer.from(m.subarray(4 + h));
    got.push({ t: Date.now() - t0, head, jpg }); if (jpg.length) cap.stdin.write('N\n');
  }
});
cap.stdin.write('V 0.4 0.4 0.2 1000\n'); // only ever looks at its own window
await new Promise(r => setTimeout(r, 9000));
const show = (name, ok, extra) => { console.log(ok ? 'PASS' : 'FAIL', name, extra ?? ''); if (!ok) process.exitCode = 1; };
const pics = got.filter(g => g.jpg.length), h = pics.at(-1)?.head;
show('pictures arrive', pics.length > 5 && pics.every(p => p.jpg[0] === 0xff && p.jpg[1] === 0xd8), `${pics.length}, first after ${pics[0]?.t} ms, about ${Math.round(pics.reduce((a, p) => a + p.jpg.length, 0) / pics.length / 1024)} KB each`);
show('it shows the part asked for', h && Math.abs(h.x - 0.4) < 0.002 && Math.abs(h.w - 0.2) < 0.002, JSON.stringify(h));
const gaps = pics.slice(1).map((p, i) => p.t - pics[i].t).filter(g => g < 400).sort((a, b) => a - b);
show('smooth while things change', gaps[gaps.length >> 1] < 160, `${Math.round(1000 / gaps[gaps.length >> 1])} pictures a second`);
const end = got.at(-1).t; show('sends nothing while nothing changes', pics.filter(p => p.t > 8300).length === 0, `last picture at ${pics.at(-1).t} ms`);
if (process.argv[2]) fs.writeFileSync(process.argv[2], pics.at(-1).jpg);
const gone = new Promise(r => cap.on('exit', () => r(true))); cap.stdin.end();
show('stops when the server goes', await Promise.race([gone, new Promise(r => setTimeout(r, 3000, false))]));
box.kill(); cap.kill(); process.exit();

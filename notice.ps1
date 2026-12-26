# A small note at the top of the PC's screen. It never takes the keyboard, and the live view doesn't include it.
# -Mode view: stays while a phone is watching, prints STOP when its button is pressed. -Mode paired: goes after 15 seconds.
param([ValidateSet('view','paired')][string]$Mode = 'view', [ValidateSet('iPhone','iPad','Android phone','Phone')][string]$Who = 'Phone')
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
Add-Type -ReferencedAssemblies System.Windows.Forms, System.Drawing @'
using System; using System.Threading; using System.Runtime.InteropServices; using System.Windows.Forms;
public class Note : Form {
  [DllImport("user32.dll")] static extern bool SetWindowDisplayAffinity(IntPtr h, uint a);
  protected override bool ShowWithoutActivation { get { return true; } }
  protected override CreateParams CreateParams { get { var c = base.CreateParams; c.ExStyle |= 0x08000088; return c; } } // no focus, tool window, on top
  protected override void OnHandleCreated(EventArgs e) { base.OnHandleCreated(e); SetWindowDisplayAffinity(Handle, 0x11); } // leave it out of captures
  public void CloseWithParent() { var t = new Thread(() => { while (Console.In.ReadLine() != null) {} Environment.Exit(0); }); t.IsBackground = true; t.Start(); }
}
'@
$f = New-Object Note; $f.FormBorderStyle = 'None'; $f.ShowInTaskbar = $false; $f.StartPosition = 'Manual'; $f.AutoSize = $true; $f.AutoSizeMode = 'GrowAndShrink'
$f.Text = 'BedRemote notice'; $f.BackColor = [Drawing.Color]::FromArgb(27,24,22); $f.ForeColor = [Drawing.Color]::FromArgb(244,237,230); $f.Font = New-Object Drawing.Font 'Segoe UI', 10
$p = New-Object Windows.Forms.FlowLayoutPanel; $p.AutoSize = $true; $p.WrapContents = $false; $p.Padding = 8; $f.Controls.Add($p)
$l = New-Object Windows.Forms.Label; $l.AutoSize = $true; $l.Margin = '4,7,8,4'
$l.Text = if ($Mode -eq 'view') { "$Who is viewing this screen" } else { "$Who was just paired with BedRemote. Not you? Remove it at localhost:8787/pair" }
$b = New-Object Windows.Forms.Button; $b.AutoSize = $true; $b.FlatStyle = 'Flat'; $b.Text = if ($Mode -eq 'view') { 'Stop' } else { 'OK' }; $b.ForeColor = [Drawing.Color]::FromArgb(255,179,92)
$b.Add_Click({ if ($Mode -eq 'view') { [Console]::WriteLine('STOP') }; $f.Close() })
$p.Controls.AddRange(@($l, $b))
$f.Add_Load({ $s = [Windows.Forms.Screen]::PrimaryScreen.WorkingArea; $f.Location = New-Object Drawing.Point ([int]($s.Left + ($s.Width - $f.Width) / 2)), $s.Top })
$f.Add_Shown({ [Console]::WriteLine('SHOWN') })
if ($Mode -eq 'paired') { $t = New-Object Windows.Forms.Timer; $t.Interval = 15000; $t.Add_Tick({ $f.Close() }); $t.Start() }
$f.CloseWithParent(); [Windows.Forms.Application]::Run($f)

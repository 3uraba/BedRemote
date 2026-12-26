# Reads one JSON command per line on stdin: move, click, scroll, focus, activate.
$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = [Text.UTF8Encoding]::new($false)
Add-Type @'
using System; using System.Text; using System.Runtime.InteropServices;
public static class N {
  [DllImport("user32.dll")] static extern void mouse_event(uint f, int x, int y, int d, UIntPtr e);
  [DllImport("user32.dll")] static extern void keybd_event(byte k, byte s, uint f, UIntPtr e);
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int c);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc p, IntPtr l);
  public static void Move(int x, int y) { mouse_event(1, x, y, 0, UIntPtr.Zero); }
  public static void Click(bool right) { uint d = right ? 8u : 2u; mouse_event(d,0,0,0,UIntPtr.Zero); mouse_event(d*2,0,0,0,UIntPtr.Zero); }
  public static void Scroll(int d) { mouse_event(0x800, 0, 0, d, UIntPtr.Zero); }
  static void Key(byte k) { keybd_event(k,0x76,0,UIntPtr.Zero); keybd_event(k,0x76,2,UIntPtr.Zero); } // 0x76 = F24 scan code
  public static bool Focus(string title) {
    IntPtr found = IntPtr.Zero;
    EnumWindows((h, l) => {
      if (!IsWindowVisible(h)) return true;
      var c = new StringBuilder(64); GetClassName(h, c, 64);
      if (c.ToString() != "Chrome_WidgetWin_1") return true;
      var t = new StringBuilder(1024); GetWindowText(h, t, 1024);
      if (t.ToString().StartsWith(title, StringComparison.Ordinal)) { found = h; return false; }
      return true;
    }, IntPtr.Zero);
    if (found == IntPtr.Zero) return false;
    if (IsIconic(found)) ShowWindow(found, 9);
    if (GetForegroundWindow() == found) return true;
    Key(0x87);                 // F24: recent input is what lets us change the front window
    SetForegroundWindow(found);
    for (int i = 0; i < 20 && GetForegroundWindow() != found; i++) System.Threading.Thread.Sleep(15);
    return GetForegroundWindow() == found;
  }
  public static bool Activate(string title) { if (!Focus(title)) return false; Key(0x87); return true; }
}
'@
while ($null -ne ($line = [Console]::In.ReadLine())) {
  try {
    $m = $line | ConvertFrom-Json
    $ok = $true
    switch ($m.op) {
      'move'     { [N]::Move($m.x, $m.y) }
      'click'    { [N]::Click([bool]$m.right) }
      'scroll'   { [N]::Scroll($m.d) }
      'focus'    { $ok = [N]::Focus($m.title) }
      'activate' { $ok = [N]::Activate($m.title) }
    }
    if ($m.id) { [Console]::Out.WriteLine((@{ id = $m.id; ok = $ok } | ConvertTo-Json -Compress)) }
  } catch { [Console]::Error.WriteLine($_.Exception.Message) }
}

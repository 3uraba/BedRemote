# Reads one JSON command per line on stdin: move, click, tap, down, up, scroll, type, key, focus, activate, screenoff, suspend.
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
  public static void Tap(double x, double y) { mouse_event(0x8001, (int)(x * 65535), (int)(y * 65535), 0, UIntPtr.Zero); Click(false); } // a spot on the main screen
  public static void Hold(bool down) { mouse_event(down ? 2u : 4u,0,0,0,UIntPtr.Zero); }
  public static void Scroll(int d) { mouse_event(0x800, 0, 0, d, UIntPtr.Zero); }
  static void Key(byte k) { keybd_event(k,0x76,0,UIntPtr.Zero); keybd_event(k,0x76,2,UIntPtr.Zero); } // 0x76 = F24 scan code
  [StructLayout(LayoutKind.Sequential)] struct KEY { public ushort vk, scan; public uint flags, time; public IntPtr extra; }
  [StructLayout(LayoutKind.Sequential)] struct MOUSE { public int x, y; public uint data, flags, time; public IntPtr extra; }
  [StructLayout(LayoutKind.Explicit)] struct UNION { [FieldOffset(0)] public MOUSE mouse; [FieldOffset(0)] public KEY key; }
  [StructLayout(LayoutKind.Sequential)] struct INPUT { public uint type; public UNION u; }
  [DllImport("user32.dll", SetLastError=true)] static extern uint SendInput(uint n, INPUT[] i, int size);
  static INPUT Make(ushort vk, ushort scan, uint flags) { var i = new INPUT(); i.type = 1; i.u.key.vk = vk; i.u.key.scan = scan; i.u.key.flags = flags; return i; }
  static void Send(INPUT[] a) { if (a.Length > 0) SendInput((uint)a.Length, a, Marshal.SizeOf(typeof(INPUT))); }
  public static void Combo(int vk) { Send(new[] { Make(0x11,0,0), Make((ushort)vk,0,0), Make((ushort)vk,0,2), Make(0x11,0,2) }); } // with Ctrl
  public static void Press(int vk, int times) {
    uint ext = vk >= 0x25 && vk <= 0x28 ? 1u : 0u;   // arrow keys are "extended" keys
    var a = new INPUT[times * 2];
    for (int i = 0; i < times; i++) { a[i*2] = Make((ushort)vk, 0, ext); a[i*2+1] = Make((ushort)vk, 0, ext | 2); }
    Send(a);
  }
  // Sends characters, not keys, so any language or emoji works whatever the PC's keyboard layout.
  public static void Type(string s) {
    var a = new INPUT[s.Length * 2];
    for (int i = 0; i < s.Length; i++) { a[i*2] = Make(0, s[i], 4); a[i*2+1] = Make(0, s[i], 6); }
    Send(a);
  }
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
  [DllImport("user32.dll")] static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
  [DllImport("powrprof.dll")] static extern bool SetSuspendState(bool hibernate, bool force, bool noWake);
  public static void ScreenOff() { PostMessage((IntPtr)0xFFFF, 0x112, (IntPtr)0xF170, (IntPtr)2); } // moving the mouse wakes it
  public static void Suspend() { SetSuspendState(false, false, false); }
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
      'tap'      { [N]::Tap([double]$m.x, [double]$m.y) }
      'down'     { [N]::Hold($true) }
      'up'       { [N]::Hold($false) }
      'scroll'   { [N]::Scroll($m.d) }
      'type'     { if ($m.back) { [N]::Press(8, [int]$m.back) }; if ($m.text) { [N]::Type([string]$m.text) } }
      'key'      { if ($m.ctrl) { [N]::Combo([int]$m.vk) } else { [N]::Press([int]$m.vk, 1) } }
      'screenoff' { [N]::ScreenOff() }
      'suspend'  { [N]::Suspend() }
      'focus'    { $ok = [N]::Focus($m.title) }
      'activate' { $ok = [N]::Activate($m.title) }
    }
    if ($m.id) { [Console]::Out.WriteLine((@{ id = $m.id; ok = $ok } | ConvertTo-Json -Compress)) }
  } catch { [Console]::Error.WriteLine($_.Exception.Message) }
}

# Streams the main screen to stdout for the live view. server.js runs one of these per watching phone.
# stdin:  "V x y w px" = show this part (0..1 of the screen), at most px wide.  "N" = the phone is ready for another picture.
# stdout: 4 bytes total size, 4 bytes header size, JSON header, then a JPEG (missing when only the pointer moved).
$ErrorActionPreference = 'Stop'
Add-Type -ReferencedAssemblies System.Drawing @'
using System; using System.Drawing; using System.Drawing.Imaging; using System.Globalization; using System.IO; using System.Runtime.InteropServices; using System.Text; using System.Threading;
public static class S {
  [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] static extern int GetSystemMetrics(int i);
  [DllImport("user32.dll")] static extern bool GetCursorPos(out Point p);
  [DllImport("user32.dll")] static extern IntPtr GetDC(IntPtr h);
  [DllImport("user32.dll")] static extern int ReleaseDC(IntPtr h, IntPtr dc);
  [DllImport("gdi32.dll")] static extern int SetStretchBltMode(IntPtr dc, int m);
  [DllImport("gdi32.dll", SetLastError=true)] static extern bool StretchBlt(IntPtr d, int x, int y, int w, int h, IntPtr s, int sx, int sy, int sw, int sh, uint op);
  [DllImport("msvcrt.dll", CallingConvention=CallingConvention.Cdecl)] static extern int memcmp(IntPtr a, byte[] b, UIntPtr n);
  static double vx = 0, vy = 0, vw = 1; static int px = 1000, wanted = 2; static bool moved = true;
  static readonly object gate = new object();
  static void Listen() {
    string l; var c = CultureInfo.InvariantCulture;
    while ((l = Console.In.ReadLine()) != null) {
      try {
        if (l.StartsWith("N")) lock (gate) wanted = Math.Min(2, wanted + 1);
        else if (l.StartsWith("V")) { var p = l.Split(' '); lock (gate) { vx = double.Parse(p[1], c); vy = double.Parse(p[2], c); vw = double.Parse(p[3], c); px = int.Parse(p[4], c); moved = true; } }
      } catch (FormatException) {}
    }
    Environment.Exit(0); // the server went away
  }
  static void Put(Stream o, string head, byte[] jpg, int n) {
    var h = Encoding.UTF8.GetBytes(head);
    o.Write(BitConverter.GetBytes(4 + h.Length + n), 0, 4); o.Write(BitConverter.GetBytes(h.Length), 0, 4); o.Write(h, 0, h.Length); if (n > 0) o.Write(jpg, 0, n); o.Flush();
  }
  public static void Run() {
    SetProcessDPIAware();
    var t = new Thread(Listen); t.IsBackground = true; t.Start();
    var o = Console.OpenStandardOutput(); var c = CultureInfo.InvariantCulture;
    ImageCodecInfo jpeg = null; foreach (var e in ImageCodecInfo.GetImageEncoders()) if (e.MimeType == "image/jpeg") jpeg = e;
    var q = new EncoderParameters(1); q.Param[0] = new EncoderParameter(System.Drawing.Imaging.Encoder.Quality, 55L);
    Bitmap b = null; byte[] last = null; var ms = new MemoryStream(); Point was = new Point(-1, -1); bool blocked = false; int next = 0;
    while (true) {
      int start = Environment.TickCount, W = GetSystemMetrics(0), H = GetSystemMetrics(1);
      Point p; if (!GetCursorPos(out p)) p = was;
      string cur = string.Format(c, "\"cx\":{0:0.####},\"cy\":{1:0.####}", (double)p.X / W, (double)p.Y / H);
      bool sent = false, go, fresh; double x, y, w; int limit;
      lock (gate) { go = wanted > 0; fresh = moved; x = vx; y = vy; w = vw; limit = px; }
      if (go && (fresh || start - next >= 0)) {
        next = start + 90; // about 11 pictures a second at most
        lock (gate) moved = false;
        int sw = Math.Max(16, (int)Math.Round(W * w)), sh = Math.Max(16, (int)Math.Round(H * w));
        int sx = Math.Max(0, Math.Min(W - sw, (int)Math.Round(W * x))), sy = Math.Max(0, Math.Min(H - sh, (int)Math.Round(H * y)));
        int dw = Math.Min(limit, sw), dh = Math.Max(1, (int)Math.Round((double)dw * sh / sw));
        if (b == null || b.Width != dw || b.Height != dh) { if (b != null) b.Dispose(); b = new Bitmap(dw, dh, PixelFormat.Format24bppRgb); last = null; }
        bool ok; IntPtr s = GetDC(IntPtr.Zero);
        using (var g = Graphics.FromImage(b)) { IntPtr d = g.GetHdc(); SetStretchBltMode(d, 4); ok = StretchBlt(d, 0, 0, dw, dh, s, sx, sy, sw, sh, 0x00CC0020); g.ReleaseHdc(d); }
        ReleaseDC(IntPtr.Zero, s);
        if (!ok) { if (!blocked) { blocked = true; last = null; Put(o, "{\"blocked\":true}", null, 0); } } // lock screen or a permission prompt
        else {
          var k = b.LockBits(new Rectangle(0, 0, dw, dh), ImageLockMode.ReadOnly, b.PixelFormat); int size = k.Stride * dh;
          bool same = !fresh && !blocked && last != null && last.Length == size && memcmp(k.Scan0, last, (UIntPtr)size) == 0;
          if (!same) { if (last == null || last.Length != size) last = new byte[size]; Marshal.Copy(k.Scan0, last, 0, size); }
          b.UnlockBits(k); blocked = false;
          if (!same) {
            ms.SetLength(0); b.Save(ms, jpeg, q);
            Put(o, string.Format(c, "{{{0},\"x\":{1:0.#####},\"y\":{2:0.#####},\"w\":{3:0.#####},\"W\":{4},\"H\":{5}}}", cur, (double)sx / W, (double)sy / H, (double)sw / W, W, H), ms.GetBuffer(), (int)ms.Length);
            lock (gate) wanted--; sent = true;
          }
        }
      }
      if (!sent && !blocked && p != was) Put(o, "{" + cur + "}", null, 0);
      was = p;
      Thread.Sleep(Math.Max(5, 33 - (Environment.TickCount - start)));
    }
  }
}
'@
try { [S]::Run() } catch [IO.IOException] {}

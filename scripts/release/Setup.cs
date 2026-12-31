// Windows 11 x64, .NET Framework 4.8. 설치와 제거는 같은 설치 파일의 확인 창에서만 가능하다.
using System;
using System.Collections.Generic;
using System.Drawing;
using System.Globalization;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Win32.SafeHandles;

[assembly: AssemblyTitle("AI 협업실 설치 및 제거")]
[assembly: AssemblyProduct("AI 협업실")]
[assembly: AssemblyDescription("Windows x64 · 모의 실행과 사용자 인계 전용")]

internal sealed class Package : IDisposable
{
    private const string AppName = "AI-Collab.exe";
    private static readonly StringComparer Fold = StringComparer.OrdinalIgnoreCase;
    private readonly Dictionary<string, Item> items = new Dictionary<string, Item>(Fold);
    private readonly HashSet<string> folders = new HashSet<string>(StringComparer.Ordinal);
    private readonly ZipArchive zip;

    private sealed class Item
    {
        public string Name;
        public string Digest;
        public long Size;
        public ZipArchiveEntry Entry;
    }

    internal static void Check(bool condition)
    {
        if (!condition) throw new InvalidDataException("설치 자료 또는 대상 폴더를 확인하세요.");
    }

    internal static string Target(string local)
    {
        Check(Regex.IsMatch(BuildInfo.Version, @"\A[0-9]+\.[0-9]+\.[0-9]+\z"));
        return Path.Combine(local, "Programs", "AI-Collab-Local", BuildInfo.Version + "-x64");
    }

    private static Stream Resource(string name)
    {
        Stream stream = Assembly.GetExecutingAssembly().GetManifestResourceStream(name);
        Check(stream != null && stream.Length > 0);
        return stream;
    }

    internal static void CheckName(string name)
    {
        Check(name.Length <= 220);
        foreach (string piece in name.Split('/'))
        {
            Check(Regex.IsMatch(piece, @"\A[0-9A-Za-z@_+. -]+\z") && piece.Trim() == piece &&
                !piece.EndsWith(".", StringComparison.Ordinal) && !Regex.IsMatch(piece,
                @"\A(?:con|prn|aux|nul|com[0-9]|lpt[0-9]) *(?:\.|\z)", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant));
        }
    }

    internal Package()
    {
        long total = 0;
        using (var reader = new StreamReader(Resource("inventory.tsv"), new UTF8Encoding(false, true), false))
        {
            string row;
            while ((row = reader.ReadLine()) != null)
            {
                string[] parts = row.Split('\t');
                Check(parts.Length == 3 && Regex.IsMatch(parts[0], @"\A[0-9a-f]{64}\z"));
                string name = parts[2];
                CheckName(name);
                long size = long.Parse(parts[1], NumberStyles.None, CultureInfo.InvariantCulture);
                Check(size > 0 && size <= 536870912 && (total += size) <= 1073741824 && items.Count < 4096);
                items.Add(name, new Item { Name = name, Size = size, Digest = parts[0] });
                for (int slash = name.IndexOf('/'); slash >= 0; slash = name.IndexOf('/', slash + 1))
                    folders.Add(name.Substring(0, slash));
            }
        }
        Check(items.ContainsKey(AppName) && items.ContainsKey("resources/app/package.json"));
        Check(!folders.Any(items.ContainsKey) && folders.Count == folders.Distinct(Fold).Count());
        zip = new ZipArchive(Resource("payload.zip"), ZipArchiveMode.Read);
        try
        {
            Check(zip.Entries.Count == items.Count);
            foreach (ZipArchiveEntry entry in zip.Entries)
            {
                Item item = items[entry.FullName];
                Check(item.Name == entry.FullName && item.Entry == null && item.Size == entry.Length);
                item.Entry = entry;
            }
        }
        catch { zip.Dispose(); throw; }
    }

    // 파일마다 선언한 길이까지만 읽는다. ZIP 파일명으로 직접 압축을 풀지 않는다.
    private static void Compare(Item item, Stream source, Stream destination)
    {
        using (SHA256 sha = SHA256.Create())
        {
            byte[] buffer = new byte[81920];
            long remaining = item.Size;
            while (remaining > 0)
            {
                int n = source.Read(buffer, 0, (int)Math.Min(remaining, buffer.Length));
                Check(n > 0);
                if (destination != null) destination.Write(buffer, 0, n);
                sha.TransformBlock(buffer, 0, n, buffer, 0);
                remaining -= n;
            }
            Check(source.ReadByte() == -1);
            sha.TransformFinalBlock(buffer, 0, 0);
            Check(BitConverter.ToString(sha.Hash).Replace("-", "").ToLowerInvariant() == item.Digest);
        }
    }

    internal void Verify()
    {
        foreach (Item item in items.Values)
            using (Stream source = item.Entry.Open()) Compare(item, source, null);
    }

    private static string Child(string root, string name)
    {
        string path = Path.Combine(root, name.Replace('/', '\\'));
        Check(path.Length < 248 && Path.GetFullPath(path) == path && path.StartsWith(root + "\\", StringComparison.Ordinal));
        return path;
    }

    // 열린 핸들에만 제거 표시를 한다. 디렉터리 재귀 삭제와 기존 파일 덮어쓰기는 사용하지 않는다.
    internal void Apply(string local, bool remove)
    {
        Verify();
        string target = Target(local);
        var expected = new HashSet<string>(folders.Concat(items.Keys).Select(n => Child(target, n)), StringComparer.Ordinal);
        using (var pins = new DirectoryPins())
        {
            pins.Prepare(local, !remove);
            var owned = new List<SafeFileHandle>();
            var files = new List<FileStream>();
            bool completed = false;
            try
            {
                owned.Add(DirectoryPins.OpenFolder(target, !remove, true));
                foreach (string folder in folders.OrderBy(s => s.Length))
                    owned.Add(DirectoryPins.OpenFolder(Child(target, folder), !remove, true));
                if (remove)
                {
                    foreach (var folder in folders.Select(n => Child(target, n)).Concat(new[] { target }))
                        foreach (var path in Directory.GetFileSystemEntries(folder)) Check(expected.Remove(path));
                    Check(expected.Count == 0);
                }
                // 실행 파일은 마지막에 만들고, 제거 전 모든 핸들의 신원·길이·내용을 먼저 검사한다.
                foreach (Item item in items.Values.OrderBy(i => Fold.Equals(i.Name, AppName)))
                {
                    FileStream file = DirectoryPins.OpenFile(Child(target, item.Name), !remove);
                    files.Add(file);
                    if (!remove)
                    {
                        using (Stream source = item.Entry.Open()) Compare(item, source, file);
                        file.Flush(true);
                        file.Position = 0;
                    }
                    Check(file.Length == item.Size);
                    Compare(item, file, null);
                }
                completed = true;
            }
            finally
            {
                bool discard = remove == completed;
                bool cleaned = true;
                for (int i = files.Count - 1; i >= 0; i--)
                {
                    using (FileStream file = files[i])
                        if (discard && !DirectoryPins.Mark(file.SafeFileHandle)) cleaned = false;
                    if (remove && !cleaned) discard = false;
                }
                for (int i = owned.Count - 1; i >= 0; i--)
                {
                    using (SafeFileHandle folder = owned[i])
                        if (discard && !DirectoryPins.Mark(folder)) cleaned = false;
                }
                Check(cleaned);
            }
        }
    }

    public void Dispose() { zip.Dispose(); }
}

// 부모 체인을 삭제 공유 없이 고정한다. UNC, 재분석 지점, 다중 링크, 별칭은 허용하지 않는다.
internal sealed class DirectoryPins : IDisposable
{
    private readonly Stack<SafeFileHandle> parents = new Stack<SafeFileHandle>();
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern bool CreateDirectory(string path, IntPtr security);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern SafeFileHandle CreateFile(string path, uint access, uint share, IntPtr security,
        uint disposition, uint flags, IntPtr template);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)]
    private static extern uint GetFinalPathNameByHandle(SafeFileHandle file, StringBuilder path, uint size, uint flags);
    [DllImport("kernel32.dll")]
    private static extern bool GetFileInformationByHandle(SafeFileHandle file, [Out] byte[] info);
    [DllImport("kernel32.dll")]
    private static extern bool SetFileInformationByHandle(SafeFileHandle file, int kind, ref int value, int size);

    internal static bool Mark(SafeFileHandle handle)
    {
        int delete = 1;
        return SetFileInformationByHandle(handle, 4, ref delete, 4); // FileDispositionInfo
    }

    private static SafeFileHandle Open(string path, bool folder, bool owned, bool createFile)
    {
        uint access = (folder ? 0x80u : 0x80000000u) | (owned ? 0x10000u : 0u) | (createFile ? 0x40000000u : 0u);
        var handle = CreateFile(path, access, folder ? 3u : 0u, IntPtr.Zero, createFile ? 1u : 3u,
            0x00200000u | (folder ? 0x02000000u : 0x80u), IntPtr.Zero);
        try
        {
            var info = new byte[52];
            Package.Check(!handle.IsInvalid && GetFileInformationByHandle(handle, info));
            uint flags = BitConverter.ToUInt32(info, 0);
            Package.Check((flags & 0x441400u) == 0 && ((flags & 16) != 0) == folder &&
                (folder || BitConverter.ToUInt32(info, 40) == 1));
            var real = new StringBuilder(520);
            uint n = GetFinalPathNameByHandle(handle, real, 520, 0);
            Package.Check(n > 0 && n < 520 && real.ToString() == @"\\?\" + path);
            return handle;
        }
        catch { handle.Dispose(); throw; }
    }

    internal static SafeFileHandle OpenFolder(string path, bool create, bool owned)
    {
        if (create && !CreateDirectory(path, IntPtr.Zero))
            Package.Check(!owned && Marshal.GetLastWin32Error() == 183); // 기존 공용 부모만 허용
        return Open(path, true, owned, false);
    }

    internal static FileStream OpenFile(string path, bool create)
    {
        var file = Open(path, false, true, create);
        try { return new FileStream(file, create ? FileAccess.ReadWrite : FileAccess.Read); }
        catch { file.Dispose(); throw; }
    }

    internal void Prepare(string local, bool install)
    {
        Package.Check(Regex.IsMatch(local, @"\A[a-zA-Z]:\\[^:]+[^\\]\z") && local.Length < 200 && Path.GetFullPath(local) == local);
        string current = Path.GetPathRoot(local);
        Package.Check(new DriveInfo(current).DriveType == DriveType.Fixed);
        parents.Push(OpenFolder(current, false, false));
        foreach (var part in local.Substring(current.Length).Split('\\'))
        {
            current = Path.Combine(current, part);
            parents.Push(OpenFolder(current, false, false));
        }
        foreach (var part in new[] { "Programs", "AI-Collab-Local" })
        {
            current = Path.Combine(current, part);
            parents.Push(OpenFolder(current, install, false));
        }
    }

    public void Dispose() { while (parents.Count != 0) parents.Pop().Dispose(); }
}

internal static class Setup
{
    [STAThread]
    private static int Main(string[] args)
    {
        if (args.Length != 0)
        {
            if (args.Length != 1 || args[0] != "/verify") return 2;
            try { using (var package = new Package()) package.Verify(); return 0; }
            catch { return 1; }
        }
        try
        {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            ShowSetup(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData));
            return 0;
        }
        catch
        {
            MessageBox.Show("설치 프로그램을 열 수 없습니다. Windows 버전과 설치 파일을 확인하세요.",
                "AI 협업실", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 1;
        }
    }

    private static void ShowSetup(string local)
    {
        Package.Check(!string.IsNullOrWhiteSpace(local));
        string target = Package.Target(local);
        string appPath = Path.Combine(target, "AI-Collab.exe");
        using (var window = new Form {
            Text = "AI 협업실  ·  설치 및 제거", StartPosition = FormStartPosition.CenterScreen,
            FormBorderStyle = FormBorderStyle.FixedDialog, MaximizeBox = false, MinimizeBox = true,
            AutoScaleMode = AutoScaleMode.Dpi, ClientSize = new Size(568, 354),
            Font = new Font("Malgun Gothic", 10), BackColor = Color.White
        })
        {
            var title = new Label { Text = "AI 협업실   " + BuildInfo.Version + "   ·   Windows x64",
                Font = new Font(window.Font.FontFamily, 16, FontStyle.Bold), Bounds = new Rectangle(22, 19, 524, 40) };
            var summary = new Label { Text = "현재 사용자 전용  ·  서명되지 않은 로컬 설치 파일\r\n" +
                "모의 실행과 사용자 인계만 지원합니다. 자동 연계는 잠겨 있습니다.\r\n" +
                "앱을 닫고 진행하세요. 제거 시에도 작업 기록과 사본을 보존합니다.",
                Bounds = new Rectangle(24, 68, 522, 83) };
            var caption = new Label { Text = "설치 후 실행할 파일", Bounds = new Rectangle(24, 158, 520, 24) };
            var path = new TextBox { Text = appPath, ReadOnly = true, Multiline = true, TabStop = false,
                ScrollBars = ScrollBars.Vertical, Bounds = new Rectangle(24, 185, 520, 62) };
            var state = new Label { Text = "자동 실행과 자동 업데이트를 하지 않습니다.",
                ForeColor = Color.Teal, Bounds = new Rectangle(24, 258, 520, 32) };
            var add = new Button { Text = "설치", Bounds = new Rectangle(234, 298, 96, 36) };
            var remove = new Button { Text = "제거", Bounds = new Rectangle(341, 298, 96, 36) };
            var close = new Button { Text = "닫기", Bounds = new Rectangle(448, 298, 96, 36) };
            window.Controls.AddRange(new Control[] { title, summary, caption, path, state, add, remove, close });
            bool busy = false;
            window.FormClosing += (s, e) => { if (busy) e.Cancel = true; };
            window.CancelButton = close;
            close.Click += (s, e) => window.Close();
            EventHandler confirm = async (sender, e) =>
            {
                bool deleting = sender == remove;
                string action = deleting ? "제거" : "설치";
                if (busy || MessageBox.Show(window, deleting
                    ? "이 버전의 프로그램 파일만 제거할까요?\r\n사용자 데이터는 유지합니다."
                    : "표시된 위치에 새로 설치할까요?\r\n기존 설치 파일을 덮어쓰지 않습니다.",
                    "AI 협업실 " + action, MessageBoxButtons.YesNo, MessageBoxIcon.Question,
                    MessageBoxDefaultButton.Button2) != DialogResult.Yes) return;
                busy = true;
                add.Enabled = remove.Enabled = close.Enabled = false;
                state.Text = "파일 확인 및 " + action + " 중입니다. 잠시 기다려 주세요.";
                try
                {
                    await Task.Run(() => { using (var package = new Package()) package.Apply(local, deleting); });
                    state.Text = action + " 완료";
                    MessageBox.Show(window, deleting ? "프로그램을 제거했습니다. 작업 기록과 사본은 유지했습니다."
                        : "설치했습니다. 표시된 경로에서 앱을 실행하세요.\r\n제거할 때는 같은 설치 파일을 다시 여세요.",
                        "AI 협업실", MessageBoxButtons.OK, MessageBoxIcon.Information);
                }
                catch
                {
                    state.Text = action + " 미완료 · 기존 자료를 보존하고 설치 경로를 확인하세요.";
                    MessageBox.Show(window, "앱을 닫고 설치 파일과 대상 폴더를 확인하세요.\r\n" +
                        "같은 버전이 이미 설치됐거나 파일이 다르거나 잠겨 있으면 중단합니다.\r\n" +
                        "보안 설정이나 사용자 권한은 변경하지 마세요.", "AI 협업실",
                        MessageBoxButtons.OK, MessageBoxIcon.Warning);
                }
                finally { busy = false; add.Enabled = remove.Enabled = close.Enabled = true; }
            };
            add.Click += confirm;
            remove.Click += confirm;
            window.Shown += (s, e) => close.Focus();
            Application.Run(window);
        }
    }
}

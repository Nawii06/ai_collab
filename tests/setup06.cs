// 배포 ZIP과 동일한 자원을 사용한다. 기존 설치 위치는 탐색하지 않고 고유한 임시 경로만 전달한다.
using System;
using System.IO;
using System.Linq;
using System.Text;

internal static class SetupTest
{
    private static void Reject(Action action)
    {
        try { action(); }
        catch (InvalidDataException) { return; }
        catch (IOException) { return; }
        catch (UnauthorizedAccessException) { return; }
        throw new Exception("거부 누락");
    }

    public static int Main()
    {
        string stage = "초기화";
        try
        {
            Console.OutputEncoding = Encoding.UTF8;
            foreach (string name in new[] { "../x", "/outside", "C:dir", "\\\\server", "a/b:c", "x/COM1.txt", "x/./y", "x. ", "x//y" })
                Reject(() => Package.CheckName(name));
            string local = Path.Combine(Path.GetTempPath(), "ai-collab-설치 시험-" + Guid.NewGuid().ToString("N"));
            string protectedFile = Path.Combine(local, "AI-Collab-Local", "user-data", "합성 자료.txt");
            string target = Package.Target(local);
            string app = Path.Combine(target, "AI-Collab.exe");
            string side = Path.Combine(target, "합성 별도 자료.txt");
            string metadata = Path.Combine(target, "resources", "app", "package.json");
            using (var package = new Package())
            {
                stage = "내부 검증";
                package.Verify();
                Package.Check(!Directory.Exists(local));
                Directory.CreateDirectory(Path.GetDirectoryName(protectedFile));
                const string marker = "보존할 합성 자료";
                File.WriteAllText(protectedFile, marker);
                stage = "한글·공백 경로 폴더 생성";
                package.Apply(local, false);
                Package.Check(File.Exists(app) && File.Exists(metadata));
                stage = "중복 생성 거부";
                Reject(() => package.Apply(local, false));
                stage = "사용 중 제거 거부";
                using (File.OpenRead(app)) Reject(() => package.Apply(local, true));
                Package.Check(File.Exists(metadata));
                stage = "추가 자료 보존";
                File.WriteAllText(side, marker);
                Reject(() => package.Apply(local, true));
                Package.Check(File.Exists(app) && File.ReadAllText(side) == marker);
                File.Delete(side);
                stage = "변조 시 제거 거부";
                byte[] before = File.ReadAllBytes(metadata);
                File.AppendAllText(metadata, " ");
                Reject(() => package.Apply(local, true));
                Package.Check(File.Exists(app) && File.ReadAllBytes(metadata).Length == before.Length + 1);
                File.WriteAllBytes(metadata, before);
                stage = "사본만 제거";
                package.Apply(local, true);
                Package.Check(!Directory.Exists(target) && File.ReadAllText(protectedFile) == marker);
                stage = "전용 시험 자료 정리";
                File.Delete(protectedFile);
                Directory.Delete(Path.GetDirectoryName(protectedFile));
                Directory.Delete(Path.Combine(local, "AI-Collab-Local"));
                Directory.Delete(Path.GetDirectoryName(target));
                Directory.Delete(Path.Combine(local, "Programs"));
                Directory.Delete(local);
            }
            Console.WriteLine("T06-C PASS · 설치 엔진 임시 경로 · 한글·공백, 중복, 잠금, 추가·변조 거부, 제거 후 자료 보존");
            return 0;
        }
        catch (Exception error)
        {
            Console.Error.WriteLine("T06-C FAIL · 설치 엔진 · " + stage + " · " + error.GetType().Name);
            return 1;
        }
    }
}

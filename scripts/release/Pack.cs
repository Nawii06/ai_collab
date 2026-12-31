// 검토한 파일만 고정 순서·시각으로 압축한다. 배포 실행 파일에는 이 도구를 넣지 않는다.
using System;
using System.IO;
using System.IO.Compression;
using System.Text;

internal static class Pack
{
    public static void Main()
    {
        using (var dest = new FileStream("build/payload.zip", FileMode.CreateNew))
        using (var archive = new ZipArchive(dest, ZipArchiveMode.Create))
        {
            foreach (var line in File.ReadAllLines("build/inventory.tsv", Encoding.UTF8))
            {
                string name = line.Split('\t')[2];
                var entry = archive.CreateEntry(name, CompressionLevel.Optimal);
                entry.LastWriteTime = new DateTimeOffset(2000, 1, 1, 0, 0, 0, TimeSpan.Zero);
                using (var input = File.OpenRead(Path.Combine("build/stage", name)))
                using (var output = entry.Open()) input.CopyTo(output);
            }
        }
    }
}

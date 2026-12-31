[CmdletBinding()]
param(
    [ValidateSet('Media','Installed','BeforeRemoval','AfterRemoval')]
    [string]$Phase = 'Media',
    [switch]$CleanGuest,
    [string]$Before
)
# 0.1.0 시험 매체 전용. 설치·실행·삭제·쓰기·계정 조회를 하지 않는다.
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

function Assert-GuestLocalPath([string]$Path) {
    if ($Path -notmatch '^[A-Za-z]:\\' -or [IO.DriveInfo]::new($Path.Substring(0,3)).DriveType -notin 'Fixed','CDRom','Removable') {
        throw '로컬 시험 디스크만 허용합니다.'
    }
    while ($Path) {
        if ([IO.File]::GetAttributes($Path) -band [IO.FileAttributes]::ReparsePoint) { throw '연결 경로를 거부했습니다.' }
        $Path = [IO.Path]::GetDirectoryName($Path)
    }
}
function Assert-GuestHash([string]$Path,[string]$Digest) {
    Assert-GuestLocalPath $Path
    if ((Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash -ne $Digest) { throw '기준 해시와 다릅니다. 중지합니다.' }
}
function Assert-GuestPackage([string]$Folder,[string]$Inventory) {
    Assert-GuestLocalPath $Folder
    $files = @{}
    $folders = @{}
    foreach ($row in Get-Content -LiteralPath $Inventory -Encoding UTF8) {
        $hash,$bytes,$relative = $row.Split([char]9)
        if ($files.ContainsKey($relative)) { throw '목록 중복' }
        $files[$relative] = @($hash,[long]$bytes)
        while ($relative.Contains('/')) {
            $relative = $relative.Substring(0,$relative.LastIndexOf('/'))
            $folders[$relative] = $true
        }
    }
    if ($files.Count -ne 65) { throw '목록 수 불일치' }
    $pending = [Collections.Generic.Stack[string]]::new()
    $pending.Push($Folder)
    while ($pending.Count) {
        foreach ($entry in Get-ChildItem -LiteralPath $pending.Pop() -Force) {
            if ($entry.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw '연결 항목 거부' }
            $key = $entry.FullName.Substring($Folder.Length + 1).Replace('\','/')
            if ($entry.PSIsContainer) {
                if (!$folders.ContainsKey($key)) { throw '추가 폴더 발견' }
                $pending.Push($entry.FullName)
            } else {
                if (!$files.ContainsKey($key) -or $files[$key][1] -ne $entry.Length) { throw '추가 파일 또는 크기 불일치' }
                Assert-GuestHash $entry.FullName $files[$key][0]
                $files.Remove($key)
            }
        }
    }
    if ($files.Count) { throw '설치 파일 누락' }
}
function Get-GuestDatabaseDigest([string]$Folder) {
    Assert-GuestLocalPath $Folder
    $db = Join-Path $Folder 'room.sqlite'
    Assert-GuestLocalPath $db
    if ((Get-Item -LiteralPath $db).Length -le 0) { throw '비어 있는 DB' }
    $rows = foreach ($item in Get-ChildItem -LiteralPath $Folder -Filter 'room.sqlite*' -Force | Sort-Object Name) {
        Assert-GuestLocalPath $item.FullName
        if ($item.PSIsContainer) { throw '예상하지 못한 DB 경로' }
        $hash = (Get-FileHash -LiteralPath $item.FullName -Algorithm SHA256).Hash
        "$($item.Name)|$($item.Length)|$hash"
    }
    $sha = [Security.Cryptography.SHA256]::Create()
    try {
        [BitConverter]::ToString($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes(($rows -join "`n")))).Replace('-','')
    } finally { $sha.Dispose() }
}

$setup = Join-Path $PSScriptRoot 'AI-Collab-0.1.0-win-x64-d9d7c87b4ed1-Setup.exe'
$list = Join-Path $PSScriptRoot 'inventory.tsv'
Assert-GuestHash $setup 'd0d6d9c69c0f00b7766858572d1db86c8c3f641c6a04a4b1dd0877aa03f6de89'
Assert-GuestHash $list '2ad554419f6c229bfd46f712f40f5815bf0df130ccadea070e819158da370a1f'
Assert-GuestHash (Join-Path $PSScriptRoot 'build.json') 'f85ecc8a6386da55ea92009c0de5608e7506c421cf521bb86809ea062930e1f4'
if ((Get-Item -LiteralPath $setup).Length -ne 146869760) { throw '후보 크기 불일치' }
if ($Phase -eq 'Media') { 'PASS · 설치 후보와 목록 및 빌드 정보 일치'; return }
if (!$CleanGuest) { throw '격리된 합성 시험 환경에서만 확인하세요.' }
if (@(Get-NetAdapter -ErrorAction Stop | Where-Object Status -eq 'Up').Count) { throw '활성 네트워크 어댑터 발견' }
if (Get-Process -Name 'AI-Collab' -ErrorAction SilentlyContinue) { throw '먼저 앱을 완전히 닫으세요.' }
$local = [Environment]::GetFolderPath('LocalApplicationData')
Assert-GuestLocalPath $local
$target = Join-Path $local 'Programs\AI-Collab-Local\0.1.0-x64'
$data = Join-Path $local 'AI-Collab-Local\user-data'
if ($Phase -eq 'AfterRemoval') {
    if ($Before -notmatch '^[A-F0-9]{64}$') { throw '제거 전 비교값이 필요합니다.' }
    if (Test-Path -LiteralPath $target) { throw '프로그램 경로가 남아 있습니다.' }
    if ($Before -ne (Get-GuestDatabaseDigest $data)) { throw 'DB 파일 목록 또는 내용 변경' }
    'PASS · 설치 경로 제거와 room.sqlite 계열 보존 확인. 별도 백업과 입출력은 따로 대조하세요.'
} else {
    Assert-GuestPackage $target $list
    if ($Phase -eq 'BeforeRemoval') { Get-GuestDatabaseDigest $data }
    else { 'PASS · 설치된 파일 65개 일치' }
}

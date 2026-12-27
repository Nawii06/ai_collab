# Windows PowerShell 5.1. BUG-012에서 생성된 단일 폴더만 보관·복원한다.
param([ValidateSet('inspect','archive','restore')][string] $Action = 'inspect')
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
$local = [Environment]::GetFolderPath('LocalApplicationData')
$base = [IO.Path]::GetFullPath((Join-Path $local 'AI-Collab-CLI'))
$profileRoot = Join-Path $base 'claude'
$homeDir = Join-Path $profileRoot '.claude'
$archiveDir = Join-Path $base 'archive-T02-L-20261228'
$active = Join-Path $homeDir 'plugins'
$stored = Join-Path $archiveDir 'plugins'
$me = [Security.Principal.WindowsIdentity]::GetCurrent().User

function Assert-CollabEntry([string] $Location, [bool] $Directory) {
  $canonical = [IO.Path]::GetFullPath($Location)
  if ($canonical -cne $Location -or ($canonical -cne $base -and
      !$canonical.StartsWith($base + '\', [StringComparison]::Ordinal))) { throw '전용 경로 밖입니다.' }
  $item = Get-Item -LiteralPath $Location -Force
  if ($item.FullName -cne $canonical -or $item.PSIsContainer -ne $Directory -or
      ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -or $item.LinkType) { throw '경로 또는 링크 확인 필요' }
  $acl = Get-Acl -LiteralPath $Location
  if ($acl.GetOwner([Security.Principal.SecurityIdentifier]).Value -ne $me.Value) { throw '소유자 불일치' }
  foreach ($ace in $acl.Access) {
    if ($ace.AccessControlType -eq 'Allow' -and
        $ace.IdentityReference.Translate([Security.Principal.SecurityIdentifier]).Value -notin $me.Value,'S-1-5-18','S-1-5-32-544') {
      throw '접근 권한 확인 필요'
    }
  }
  return $item
}

function Get-CollabRecord([string] $Location) {
  $folder = Assert-CollabEntry $Location $true
  $children = @(Get-ChildItem -LiteralPath $folder.FullName -Force)
  if ($children.Count -ne 1 -or $children[0].Name -cne 'store') { throw '단일 store 폴더가 아닙니다.' }
  $storeDir = Assert-CollabEntry $children[0].FullName $true
  $files = @(Get-ChildItem -LiteralPath $storeDir.FullName -Force)
  if ($files.Count -ne 1 -or $files[0].Name -cnotmatch '^cc-plugin-agents-md_builtin-[0-9a-f]{12}\.json$') {
    throw '대상 기록과 일치하지 않습니다.'
  }
  $record = Assert-CollabEntry $files[0].FullName $false
  if ($record.Length -ne 92) { throw '기록 크기 불일치' }
  foreach ($entry in $folder,$storeDir,$record) {
    foreach ($time in $entry.CreationTimeUtc,$entry.LastWriteTimeUtc) {
      if ($time.ToString('yyyyMMddHHmmss', [Globalization.CultureInfo]::InvariantCulture) -ne '20261227172321') {
        throw '기록 시각 불일치'
      }
    }
  }
  # 비교값은 이 프로세스에서만 사용한다. 파일 본문을 열지 않는다.
  return ($record.Name + '|' + $record.CreationTimeUtc.Ticks + '|' + $record.LastWriteTimeUtc.Ticks)
}

if ($base -cnotmatch '^[A-Za-z]:\\' -or $base -cne (Join-Path $local 'AI-Collab-CLI')) { throw '로컬 경로 확인 필요' }
for ($parent = [IO.DirectoryInfo]::new($local); $null -ne $parent; $parent = $parent.Parent) {
  if (!$parent.Exists -or ($parent.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw '상위 경로 확인 필요' }
}
foreach ($location in $base,$profileRoot,$homeDir) { [void](Assert-CollabEntry $location $true) }
if (Test-Path -LiteralPath $archiveDir) { [void](Assert-CollabEntry $archiveDir $true) }
$hasActive = Test-Path -LiteralPath $active
$hasArchive = Test-Path -LiteralPath $stored
if ($hasActive -eq $hasArchive) { throw '활성·보관 경로 중 한 곳에만 기록이 있어야 합니다. 덮어쓰지 않습니다.' }
if ($hasActive) { $source = $active; $target = $stored } else { $source = $stored; $target = $active }
$before = Get-CollabRecord $source
if ($Action -eq 'inspect') {
  if ($hasActive) { Write-Output '대상 기록 1개 · 활성 경로' } else { Write-Output '대상 기록 1개 · 보관 경로' }
  exit 0
}
if (($Action -eq 'archive') -ne $hasActive) { throw '이미 처리된 요청입니다.' }
# 같은 이름의 Windows 스토어 데스크톱 앱은 협업실 전용 CLI와 구분한다.
$appsRoot = Join-Path ([Environment]::GetFolderPath('ProgramFiles')) 'WindowsApps'
$desktopPattern = '^' + [Regex]::Escape($appsRoot) + '\\Claude_[0-9.]+_x64__pzs8sxrjxfjjc\\app\\Claude\.exe$'
$running = @(Get-Process -Name 'claude' -ErrorAction SilentlyContinue)
foreach ($binary in @($running | Select-Object -ExpandProperty Path -Unique)) {
  if (!$binary -or $binary -notmatch $desktopPattern) { throw '전용 CLI 또는 미확인 프로세스 실행 중' }
  $signature = Get-AuthenticodeSignature -LiteralPath $binary
  if ($signature.Status -ne 'Valid' -or $signature.SignerCertificate.GetNameInfo('SimpleName',$false) -cne 'Anthropic, PBC') {
    throw '데스크톱 앱의 서명 확인 필요'
  }
}
if (!(Test-Path -LiteralPath $archiveDir)) { [void][IO.Directory]::CreateDirectory($archiveDir) }
foreach ($location in $base,$profileRoot,$homeDir,$archiveDir) { [void](Assert-CollabEntry $location $true) }
if ((Get-CollabRecord $source) -cne $before -or (Test-Path -LiteralPath $target)) { throw '경로 또는 기록 변경' }
# 같은 전용 경로 안에서 이름만 바꾼다. 대상이 이미 있으면 실패하며 병합하지 않는다.
[IO.Directory]::Move($source, $target)
if ((Test-Path -LiteralPath $source) -or (Get-CollabRecord $target) -cne $before) { throw '이동 후 확인 필요' }
Write-Output '기록 1개 이동 및 이름·크기·시각·권한 확인 완료'

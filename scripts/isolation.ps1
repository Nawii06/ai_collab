# Windows PowerShell 5.1 · 공식 CLI 전용 격리 시험, 구독 로그인 및 계정 대조
param([ValidateSet('test','login-codex','login-claude','check-codex','check-claude','accounts','subscription','trial-host')][string] $Action = 'test',
  [switch] $CheckRefresh)
$ErrorActionPreference = 'Stop'
if ($CheckRefresh -and $Action -ne 'test') { throw '빈 프로필 격리 시험에서만 갱신을 대조합니다.' }
# 관리 정책을 읽거나 바꾸지 않는다. 정책이 있으면 로컬 격리 시험은 보류한다.
foreach ($key in 'HKLM:\SOFTWARE\Policies\ClaudeCode', 'HKCU:\SOFTWARE\Policies\ClaudeCode') {
  if (Test-Path -LiteralPath $key) { throw 'Claude Code 관리 정책을 별도로 확인하세요.' }
}
foreach ($name in 'requirements.toml', 'managed_config.toml') {
  if (Test-Path -LiteralPath (Join-Path ([Environment]::GetFolderPath('CommonApplicationData')) "OpenAI\Codex\$name")) {
    throw 'Codex 관리 설정을 별도로 확인하세요.'
  }
}
foreach ($name in 'managed-settings.json', 'managed-settings.d', 'managed-mcp.json', 'CLAUDE.md') {
  if (Test-Path -LiteralPath (Join-Path ([Environment]::GetFolderPath('ProgramFiles')) "ClaudeCode\$name")) {
    throw 'Claude Code 관리 설정을 별도로 확인하세요.'
  }
}
$codex = (Get-Command codex.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1).Source
$local = [Environment]::GetFolderPath('LocalApplicationData')
$claude = Join-Path $local 'Microsoft\WinGet\Packages\Anthropic.ClaudeCode_Microsoft.Winget.Source_8wekyb3d8bbwe\claude.exe'
if (-not (Test-Path -LiteralPath $claude -PathType Leaf)) {
  $claude = (Get-Command claude.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1).Source
}

function Confirm-CollabPublisher([string] $file, [string] $publisher) {
  if (-not $file -or $file -notmatch '^[A-Za-z]:\\' -or (Get-Item -LiteralPath $file).LinkType) {
    throw '공식 CLI의 로컬 실행 경로를 확인하세요.'
  }
  $auth = Get-AuthenticodeSignature -LiteralPath $file
  if ($auth.Status -ne 'Valid' -or $auth.SignerCertificate.GetNameInfo('SimpleName', $false) -cne $publisher) {
    throw 'CLI의 서명 또는 게시자를 확인할 수 없습니다.'
  }
}
Confirm-CollabPublisher $codex 'OpenAI OpCo, LLC'
Confirm-CollabPublisher $claude 'Anthropic, PBC'
$windows = [Environment]::GetFolderPath('Windows')
if ($Action -ne 'test') {
  if (Test-Path Env:CI) { throw '자동 시험에서는 개인 프로필을 사용할 수 없습니다.' }
  if ($Action.StartsWith('login-')) {
    $Host.UI.RawUI.WindowTitle = "AI 협업실 | $Action"
    Write-Host '협업실 전용 구독 로그인입니다. 본인 브라우저에서 승인해 주세요. 인증 코드나 링크를 채팅에 보내지 마세요.'
  }
}

# 상위 지침을 피할 수 있는 위치에 생성 시점부터 사용자와 SYSTEM만 허용한다.
$me = [Security.Principal.WindowsIdentity]::GetCurrent().User
if ($Action -ne 'test') {
  $base = Join-Path $local 'AI-Collab-CLI'
  # 이미 있는 전용 경로는 권한을 임의로 변경하지 않고, 개인용으로 확인되는 경우에만 쓴다.
  foreach ($sub in '', 'codex', 'claude', 'codex\.codex', 'claude\.claude',
           'codex\login-browser', 'claude\login-browser', 'codex\login-browser\temp', 'claude\login-browser\temp') {
    $profileDir = Join-Path $base $sub
    if (!(Test-Path -LiteralPath $profileDir)) { continue }
    $item = Get-Item -LiteralPath $profileDir -Force
    if (!$item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
      throw '프로필 경로에 링크나 다른 파일이 있습니다.'
    }
    $rights = Get-Acl -LiteralPath $profileDir
    if ($rights.GetOwner([Security.Principal.SecurityIdentifier]).Value -ne $me.Value) {
      throw '전용 프로필 소유자 확인이 필요합니다.'
    }
    foreach ($ace in $rights.Access) {
      if ($ace.AccessControlType -eq 'Allow' -and
          $ace.IdentityReference.Translate([Security.Principal.SecurityIdentifier]).Value -notin $me.Value,'S-1-5-18','S-1-5-32-544') {
        throw '전용 프로필에 다른 사용자의 접근 권한이 있습니다.'
      }
    }
  }
}
$security = [Security.AccessControl.DirectorySecurity]::new()
$security.SetAccessRuleProtection($true, $false)
foreach ($sid in @($me, [Security.Principal.SecurityIdentifier]::new('S-1-5-18'))) {
  $rule = [Security.AccessControl.FileSystemAccessRule]::new($sid,'FullControl','ContainerInherit,ObjectInherit','None','Allow')
  $security.AddAccessRule($rule)
}
$private = Join-Path ([IO.Path]::GetPathRoot($windows)) ('ai-collab-private-' + [Guid]::NewGuid().ToString('N'))
if (Test-Path -LiteralPath $private) { throw '새 임시 경로를 만들 수 없습니다.' }
$dir = [IO.Directory]::CreateDirectory($private, $security)
$actual = Get-Acl -LiteralPath $private
if ($dir.Attributes -band [IO.FileAttributes]::ReparsePoint -or !$actual.AreAccessRulesProtected -or
    $actual.GetOwner([Security.Principal.SecurityIdentifier]).Value -ne $me.Value -or
    $actual.Access.Count -ne 2) { throw '격리 폴더의 소유자와 권한을 확인하세요.' }
foreach ($ace in $actual.Access) {
  if ($ace.IdentityReference.Translate([Security.Principal.SecurityIdentifier]).Value -notin $me.Value,'S-1-5-18') {
    throw '임시 폴더 접근 범위를 확인하세요.'
  }
}
$handedOff = $false
try {
  if ($Action -eq 'trial-host') {
    # 서명과 관리 정책을 통과한 두 바이너리로 일회용 빈 홈 시험을 먼저 완료한다.
    $initial = @((Get-FileHash -LiteralPath $codex).Hash, (Get-FileHash -LiteralPath $claude).Hash)
    & node (Join-Path $PSScriptRoot '..\tests\isolation.win.mjs') $windows $codex $claude $private | Out-Null
    if ($LASTEXITCODE -ne 0) { throw '빈 홈 시험 실패' }
    Confirm-CollabPublisher $codex 'OpenAI OpCo, LLC'
    Confirm-CollabPublisher $claude 'Anthropic, PBC'
    if ($initial[0] -ne (Get-FileHash -LiteralPath $codex).Hash -or
        $initial[1] -ne (Get-FileHash -LiteralPath $claude).Hash) { throw '실행 파일 변경 감지' }
    foreach ($name in 'codex\.codex','claude\.claude') {
      if (!(Test-Path -LiteralPath (Join-Path $base $name) -PathType Container)) { throw '전용 프로필 필요' }
    }
    [Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
    $verified = @{ systemRoot=$windows; workRoot=$private; base=$base; codex=$codex; claude=$claude;
                   codexHash=$initial[0]; claudeHash=$initial[1] }
    [Console]::WriteLine(($verified | ConvertTo-Json -Compress))
    $handedOff = $true
  } elseif ($Action -eq 'test') {
    $testOptions = @()
    if ($CheckRefresh) { $testOptions += '--check-refresh' }
    & node (Join-Path $PSScriptRoot '..\tests\isolation.win.mjs') $windows $codex $claude $private @testOptions
  } else {
    & node (Join-Path $PSScriptRoot 'profiles.mjs') $Action $windows $codex $claude $local $private
  }
  $result = $LASTEXITCODE
} finally {
  # Node가 자체 시험 자료를 회수한 뒤 빈 상위 폴더만 정리한다.
  if (!$handedOff) {
    try { [IO.Directory]::Delete($private, $false) }
    catch {
      # 닫힘 미확인 등으로 하위 폴더가 남아도 경로·원본 예외를 출력하거나 재귀 삭제하지 않는다.
      [Console]::Error.WriteLine('격리 상위 폴더 회수 보류 · 정리 상태를 확인하세요.')
      $result = 1
    }
  }
}
if ($Action.StartsWith('login-') -and $result -ne 0) {
  [void](Read-Host '로그인이 완료되지 않았습니다. Enter를 누르면 닫습니다')
}
exit $result

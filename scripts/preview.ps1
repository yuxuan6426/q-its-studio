#Requires -Version 7.4
[CmdletBinding()]
param(
    [Parameter(Position=0)]
    [ValidateSet('Start','Stop','Status','Restart')]
    [string]$Action = 'Start',
    [ValidateRange(1024,65535)]
    [int]$Port = 43189,
    [string]$RuntimeDirectory = ''
)

$ErrorActionPreference = 'Stop'
$SourceRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
if ([string]::IsNullOrWhiteSpace($RuntimeDirectory)) {
    $RuntimeDirectory = Join-Path (Split-Path -Parent $SourceRoot) '.runtime'
}
$RuntimeDirectory = [IO.Path]::GetFullPath($RuntimeDirectory)
$StateDir = Join-Path $RuntimeDirectory 'preview'
$NodeBinary = Join-Path $RuntimeDirectory 'conda/node.exe'
$InfoFile = Join-Path $StateDir "server-$Port.json"
$Service = "http://127.0.0.1:$Port/"
$Entry = Join-Path $SourceRoot 'server/start.mjs'
$BuildFile = Join-Path $SourceRoot 'dist/build.json'

function Get-QitsHealth {
    try {
        $value = Invoke-RestMethod -Uri ($Service + 'api/health') -NoProxy -TimeoutSec 2 -MaximumRedirection 0 -ErrorAction Stop
        if ($value.application -eq 'q-its') { return $value }
    } catch { return $null }
    return $null
}

function Find-QitsProcess {
    if (-not (Test-Path -LiteralPath $InfoFile -PathType Leaf)) { return $null }
    $state = Get-Content -LiteralPath $InfoFile -Raw | ConvertFrom-Json
    if ($state.root -ne $SourceRoot -or $state.port -ne $Port) { throw '该端口的管理信息来自其他工作目录，已保留原服务。' }
    $proc = Get-Process -Id ([int]$state.process) -ErrorAction SilentlyContinue
    if (-not $proc) { return $null }
    if ($proc.Path -ne $NodeBinary -or $proc.StartTime.ToUniversalTime().Ticks.ToString() -ne [string]$state.started) {
        return $null
    }
    $meta = Get-CimInstance -ClassName Win32_Process -Filter ('ProcessId = ' + $proc.Id)
    if (-not $meta -or -not $meta.CommandLine.Contains($Entry,[StringComparison]::OrdinalIgnoreCase)) {
        throw '进程入口与本项目不一致，已保留原服务。'
    }
    return $proc
}

function Show-QitsState {
    $value = Get-QitsHealth
    if (-not $value) { return [pscustomobject]@{ service = $Service; state = 'offline' } }
    return [pscustomobject]@{
        service = $Service
        state = 'ready'
        version = $value.version
        revision = $value.revision
        content = $value.content
        model = $value.model
    }
}

if ($Action -eq 'Status') { Show-QitsState; return }
$owned = Find-QitsProcess
if ($Action -in @('Start','Restart')) {
    foreach ($file in @($NodeBinary, $BuildFile, $Entry)) {
        if (-not (Test-Path -LiteralPath $file -PathType Leaf)) { throw "缺少 $file ，请先完成隔离构建。" }
    }
    $build = Get-Content -LiteralPath $BuildFile -Raw | ConvertFrom-Json
}
if ($Action -in @('Restart','Stop')) {
    if ($owned) {
        Stop-Process -InputObject $owned -ErrorAction Stop
        if (-not $owned.WaitForExit(5000)) { throw '本项目预览未能在五秒内退出。' }
        $owned = $null
        Remove-Item -LiteralPath $InfoFile -Force
    }
    if ($Action -eq 'Stop') {
        if (Get-QitsHealth) { throw '端口上的服务未通过进程身份核验，已保留。' }
        Show-QitsState
        return
    }
}
if ($owned) {
    $health = Get-QitsHealth
    if ($health.content -ne $build.content -or $health.revision -ne $build.revision) {
        throw '正在运行的版本与本地构建不同。使用 Restart 切换到新构建。'
    }
    Show-QitsState
    return
}

$null = New-Item -ItemType Directory -Path $StateDir -Force
$null = New-Item -ItemType Directory -Path (Join-Path $RuntimeDirectory 'tmp') -Force
$inUse = [Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners() |
    Where-Object { $_.Port -eq $Port -and $_.Address.ToString() -in @('127.0.0.1','0.0.0.0','::') }
if ($inUse) { throw '端口正在被其他服务使用，未关闭任何进程。可通过 -Port 选择其他本地端口。' }
$environment = @{
    QITS_PORT = "$Port"
    QITS_MODEL_URL = $env:QITS_MODEL_URL
    QITS_MODEL_NAME = $env:QITS_MODEL_NAME
    QITS_GUIDE_MODEL = $env:QITS_GUIDE_MODEL
    QITS_MODEL_KEY = $env:QITS_MODEL_KEY
    QITS_CLOUD_KEY = $env:QITS_CLOUD_KEY
    QITS_CLOUD_PYTHON = Join-Path $RuntimeDirectory 'conda/python.exe'
    QITS_CLOUD_LIB = Join-Path $RuntimeDirectory 'cloud/lib'
    QITS_COMPILER_LIB = Join-Path $RuntimeDirectory 'compiler/lib'
    QITS_CLOUD_HOME = Join-Path $RuntimeDirectory 'cloud/ledger'
    QITS_QPU_SHOTS = $env:QITS_QPU_SHOTS
    TEMP = Join-Path $RuntimeDirectory 'tmp'
    TMP = Join-Path $RuntimeDirectory 'tmp'
    NODE_OPTIONS = '--use-system-ca'
}
# Keep the child's environment small. An explicit allowlist also works with
# runtimes whose -UseNewEnvironment resets values passed via -Environment.
$inherit = @('PATH','PATHEXT','SystemDrive','SystemRoot','WINDIR','COMSPEC','OS','ProgramFiles','ProgramData','NUMBER_OF_PROCESSORS','PROCESSOR_ARCHITECTURE','USERPROFILE','LOCALAPPDATA','APPDATA')
foreach ($name in [Environment]::GetEnvironmentVariables('Process').Keys) {
    if ($name -notin $inherit -and -not $environment.ContainsKey($name)) {
        $environment[$name] = $null
    }
}
$launch = @{
    FilePath = $NodeBinary
    ArgumentList = @('"' + $Entry + '"')
    WorkingDirectory = $SourceRoot
    WindowStyle = 'Hidden'
    PassThru = $true
    Environment = $environment
    RedirectStandardOutput = Join-Path $StateDir "server-$Port.stdout.log"
    RedirectStandardError = Join-Path $StateDir "server-$Port.stderr.log"
}
$proc = Start-Process @launch
$stamp = $proc.StartTime.ToUniversalTime().Ticks.ToString()
$state = @{ process = $proc.Id; root = $SourceRoot; started = $stamp; port = $Port }
$state | ConvertTo-Json | Set-Content -LiteralPath $InfoFile -Encoding utf8NoBOM
$until = [DateTime]::UtcNow.AddSeconds(12)
do {
    if ($proc.HasExited) { throw '预览进程已退出。请检查运行目录内的本地错误日志。' }
    $health = Get-QitsHealth
    if ($health.content -eq $build.content -and $health.revision -eq $build.revision) {
        Show-QitsState
        return
    }
    Start-Sleep -Milliseconds 150
} while ([DateTime]::UtcNow -lt $until)
throw '预览进程尚未通过版本校验。'

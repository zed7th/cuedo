# Windows x64 用户级安装。校验版本和哈希后再替换已安装的程序。
& {
    $ErrorActionPreference = 'Stop'
    $version = '__CUEDO_VERSION__'
    $base = "https://github.com/__CUEDO_REPOSITORY__/releases/download/v$version"
    $arch = if ($env:PROCESSOR_ARCHITEW6432) { $env:PROCESSOR_ARCHITEW6432 } else { $env:PROCESSOR_ARCHITECTURE }
    if ($arch -ne 'AMD64') { throw '仅支持 Windows x64' }
    $asset = 'cuedo-windows-x64.zip'
    $dir = if ($env:CUEDO_INSTALL_DIR) { $env:CUEDO_INSTALL_DIR } else { Join-Path $HOME '.local\bin' }
    [IO.Directory]::CreateDirectory($dir) | Out-Null
    $dest = Join-Path $dir 'cuedo.exe'
    $temp = Join-Path $dir ('.cuedo.' + [guid]::NewGuid())
    [IO.Directory]::CreateDirectory($temp) | Out-Null
    $previousProtocol = [Net.ServicePointManager]::SecurityProtocol
    try {
        $archive = Join-Path $temp $asset
        $sums = Join-Path $temp 'SHA256SUMS'
        $exe = Join-Path $temp 'cuedo.exe'
        [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
        Invoke-WebRequest -UseBasicParsing -Uri "$base/SHA256SUMS" -OutFile $sums -TimeoutSec 60
        $lines = @(Get-Content -LiteralPath $sums | Where-Object { $_ -match '^[a-f0-9]{64}\s+cuedo-windows-x64\.zip$' })
        if ($lines.Count -ne 1) { throw '找不到 Windows 安装包的唯一校验值' }
        Invoke-WebRequest -UseBasicParsing -Uri "$base/$asset" -OutFile $archive -TimeoutSec 300
        $hash = (Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash
        if ($hash -ne $lines[0].Substring(0, 64)) { throw 'SHA256 校验失败，已停止安装' }
        Add-Type -AssemblyName System.IO.Compression.FileSystem
        $zip = [IO.Compression.ZipFile]::OpenRead($archive)
        try {
            [IO.Compression.ZipFileExtensions]::ExtractToFile($zip.GetEntry('cuedo.exe'), $exe)
        } finally { $zip.Dispose() }
        $actual = & $exe --version
        if ($LASTEXITCODE -ne 0 -or $actual -ne $version) { throw '下载的程序版本不匹配或无法运行' }
        # 先在同一文件系统内重命名旧程序，替换失败时可以原路恢复。
        $backup = Join-Path $temp 'previous.exe'
        if ([IO.File]::Exists($dest)) { [IO.File]::Move($dest, $backup) }
        try { [IO.File]::Move($exe, $dest) }
        catch {
            if ([IO.File]::Exists($backup)) { [IO.File]::Move($backup, $dest) }
            throw
        }
        if (!$env:CUEDO_INSTALL_DIR) {
            $userPath = [Environment]::GetEnvironmentVariable('Path', 'User')
            if (($userPath -split ';') -notcontains $dir) {
                [Environment]::SetEnvironmentVariable('Path', "$dir;$userPath", 'User')
            }
            if (($env:Path -split ';') -notcontains $dir) { $env:Path = "$dir;$env:Path" }
        }
        Write-Output "已安装 CueDo CLI v$version  $dest"
    } finally {
        [Net.ServicePointManager]::SecurityProtocol = $previousProtocol
        Remove-Item -LiteralPath $temp -Recurse -Force -ErrorAction SilentlyContinue
    }
}

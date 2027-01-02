param([switch]$LibraryOnly)

function Get-NodeCandidates {
    $candidates = [System.Collections.Generic.List[string]]::new()
    if ($env:NEXUSTAVERN_NODE_PATH) {
        $override = $env:NEXUSTAVERN_NODE_PATH
        if (Test-Path -LiteralPath $override -PathType Container) { $override = Join-Path $override 'node.exe' }
        $candidates.Add($override)
    }
    foreach ($command in @(Get-Command node.exe -All -ErrorAction SilentlyContinue)) {
        $candidates.Add($command.Source)
    }
    $roots = @(
        $env:NVM_HOME,
        "$env:APPDATA\nvm",
        "$env:LOCALAPPDATA\nvm",
        "$env:ProgramData\nvm",
        $env:FNM_DIR,
        "$env:LOCALAPPDATA\fnm",
        "$env:APPDATA\fnm",
        "$env:USERPROFILE\.fnm",
        "$env:VOLTA_HOME\tools\image\node",
        "$env:LOCALAPPDATA\Volta\tools\image\node",
        "$env:USERPROFILE\.volta\tools\image\node"
    )
    foreach ($root in $roots) {
        if (!$root -or !(Test-Path -LiteralPath $root -PathType Container)) { continue }
        foreach ($pattern in @('node.exe', 'v*\node.exe', '*\node.exe', 'node-versions\v*\installation\node.exe')) {
            foreach ($file in @(Get-Item -Path (Join-Path $root $pattern) -ErrorAction SilentlyContinue)) {
                $candidates.Add($file.FullName)
            }
        }
    }
    foreach ($directory in @($env:NVM_SYMLINK, "$env:ProgramFiles\nodejs", "${env:ProgramFiles(x86)}\nodejs", "$env:LOCALAPPDATA\Programs\nodejs")) {
        if ($directory) { $candidates.Add((Join-Path $directory 'node.exe')) }
    }
    foreach ($key in @('HKCU:\Software\Node.js', 'HKLM:\Software\Node.js', 'HKLM:\Software\WOW6432Node\Node.js')) {
        $install = (Get-ItemProperty -LiteralPath $key -ErrorAction SilentlyContinue).InstallPath
        if ($install) { $candidates.Add((Join-Path $install 'node.exe')) }
    }
    return $candidates | Select-Object -Unique
}

function Get-NodeVersion([string]$Executable) {
    try {
        $output = & $Executable --version 2>$null
        if ($LASTEXITCODE -eq 0 -and "$output" -match '^v(\d+\.\d+\.\d+)$') {
            return [version]$Matches[1]
        }
    } catch { }
    return $null
}

function Select-NodeRuntime([string[]]$Candidates, [version]$Minimum) {
    $fallback = $null
    foreach ($candidate in $Candidates) {
        if (!(Test-Path -LiteralPath $candidate -PathType Leaf)) { continue }
        $directory = Split-Path -Parent $candidate
        # npm must belong to the selected installation as well.
        if (!(Test-Path -LiteralPath (Join-Path $directory 'npm.cmd') -PathType Leaf)) { continue }
        $version = Get-NodeVersion $candidate
        if (!$version) { continue }
        $runtime = [pscustomobject]@{ Directory = $directory; Version = $version }
        if ($version.Major -eq $Minimum.Major -and $version -ge $Minimum) { return $runtime }
        if (!$fallback) { $fallback = $runtime }
    }
    return $fallback
}

if (!$LibraryOnly) {
    $minimum = [version](Get-Content -LiteralPath (Join-Path $PSScriptRoot '..\..\.nvmrc') -Raw).Trim()
    $runtime = Select-NodeRuntime -Candidates @(Get-NodeCandidates) -Minimum $minimum
    if (!$runtime) {
        [Console]::Error.WriteLine('[ERROR] No working Node.js installation with npm was found. Install Node.js ' + $minimum + '+ in ' + $minimum.Major + '.x from https://nodejs.org/')
        exit 1
    }
    if ($runtime.Version.Major -ne $minimum.Major -or $runtime.Version -lt $minimum) {
        [Console]::Error.WriteLine('[WARNING] Supported Node.js was not found. Using ' + $runtime.Version + '; install ' + $minimum + '+ in ' + $minimum.Major + '.x. This runtime is not validated.')
    }
    # stdout is consumed by the batch wrapper; diagnostic messages use stderr.
    Write-Output $runtime.Directory
}
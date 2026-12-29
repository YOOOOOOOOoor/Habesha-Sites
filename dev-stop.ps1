# Stops the Ethio Sites dev servers: only the processes listening on ports
# 5173 (Web), 3001 (API) and 5190 (Prototypes), plus the node/npm processes
# that launched them (for example the "tsx watch" parent that would otherwise
# keep the API's window busy). PowerShell windows themselves are left open.

$ports = @{ 5173 = 'Web 5173'; 3001 = 'API 3001'; 5190 = 'Prototypes 5190' }
$launchers = @('node.exe', 'cmd.exe', 'npm.exe')

foreach ($port in $ports.Keys | Sort-Object) {
    $title = $ports[$port]
    $owners = @(Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue |
        Select-Object -ExpandProperty OwningProcess -Unique)

    if ($owners.Count -eq 0) {
        Write-Host ("{0,-16} not running" -f $title)
        continue
    }

    foreach ($ownerId in $owners) {
        # Walk up from the listener through node/npm/cmd parents, stopping at
        # the PowerShell window, then end that process and its children.
        $rootId = $ownerId
        while ($true) {
            $process = Get-CimInstance Win32_Process -Filter "ProcessId = $rootId" -ErrorAction SilentlyContinue
            if (-not $process) { break }
            $parent = Get-CimInstance Win32_Process -Filter "ProcessId = $($process.ParentProcessId)" -ErrorAction SilentlyContinue
            if (-not $parent -or $launchers -notcontains $parent.Name.ToLower()) { break }
            $rootId = $parent.ProcessId
        }

        taskkill.exe /PID $rootId /T /F | Out-Null
        if ($LASTEXITCODE -eq 0) {
            Write-Host ("{0,-16} stopped (process {1})" -f $title, $rootId)
        } else {
            Write-Host ("{0,-16} could not be stopped (process {1})" -f $title, $rootId) -ForegroundColor Red
        }
    }
}

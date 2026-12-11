<#
.SYNOPSIS
  R_M_R RACE: let the other devices of the local network reach the game server on this computer.

.DESCRIPTION
  npm start runs the LAN server inside Node.js. When Windows Firewall keeps Node.js away from the
  current network, the game works on this computer, but phones and other computers only get
  "site can't be reached". npm start shows it in its "Firewall:" line.

  This script asks for administrator rights itself, then:
    1. switches off the rules that BLOCK incoming connections to this Node.js on domain and private
       networks (Windows made them when its "allow access" window was closed or could not be
       confirmed). Public networks (cafes, airports) stay blocked.
    2. lets incoming connections reach this Node.js only on the game's ports, only from the local
       network (LocalSubnet), on domain and private networks:
         TCP 47800, 47802-47810   the game (47800, or the next free port; server/launch.ts)
         UDP 47801                room search (src/net/config.ts, NET.DISCOVERY_PORT)
         TCP 5173                 npm run dev
  -Remove puts everything back as it was.

.EXAMPLE
  npm run lan:firewall
  npm run lan:firewall:undo
  powershell -File scripts/lan-firewall.ps1 -WhatIf     (shows what would change; no rights needed)
#>
[CmdletBinding(SupportsShouldProcess = $true)]
param(
  [switch]$Remove,
  # the Node.js that runs the game (default: the one that runs npm)
  [string]$Node,
  # the elevated copy writes what it did here, so the window that asked can show it
  [string]$Log
)

$ErrorActionPreference = 'Stop'
$Group = 'R_M_R RACE'
$TcpPorts = @('47800', '47802-47810', '5173')
$UdpPorts = @('47801')
$UndoFile = Join-Path $env:ProgramData 'R_M_R_RACE\firewall-undo.json'

function Say([string]$Text) {
  Write-Host $Text
  if ($Log) { try { Add-Content -LiteralPath $Log -Value $Text -Encoding UTF8 } catch { } }
}

function Test-Admin {
  $id = [Security.Principal.WindowsIdentity]::GetCurrent()
  return ([Security.Principal.WindowsPrincipal]$id).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

function Get-ProfileNames([int]$Mask) {
  if ($Mask -eq 0) { return @('Any') }
  $names = @()
  if ($Mask -band 1) { $names += 'Domain' }
  if ($Mask -band 2) { $names += 'Private' }
  if ($Mask -band 4) { $names += 'Public' }
  return $names
}

function Test-PortList([string]$List, [int]$Port) {
  if (-not $List -or $List -eq '*') { return $true }
  foreach ($part in $List.Split(',')) {
    if ($part.Trim() -match '^(\d+)(?:-(\d+))?$') {
      $from = [int]$Matches[1]
      $to = if ($Matches[2]) { [int]$Matches[2] } else { $from }
      if ($Port -ge $from -and $Port -le $to) { return $true }
    }
  }
  return $false
}

# Windows' order: a matching block rule wins over allow rules; with neither, the default action
function Get-PortState($Fw, [int]$Bit, [string]$Exe, [int]$Proto, [int]$Port) {
  if (-not $Fw.FirewallEnabled($Bit)) { return 'open (firewall off)' }
  $allow = $false
  $block = $false
  foreach ($r in $Fw.Rules) {
    try {
      if ($r.Direction -ne 1 -or -not $r.Enabled -or -not ($r.Profiles -band $Bit)) { continue }
      if ($r.ServiceName -and $r.ServiceName -ne '*') { continue }
      $app = $r.ApplicationName
      if ($app -and [Environment]::ExpandEnvironmentVariables($app) -ne $Exe) { continue }
      if ($r.Protocol -ne 256 -and $r.Protocol -ne $Proto) { continue }
      if (-not (Test-PortList ([string]$r.LocalPorts) $Port)) { continue }
      if ($r.Action -eq 1) { $allow = $true } else { $block = $true }
    } catch { }
  }
  if ($block) { return 'BLOCKED' }
  if ($allow -or $Fw.DefaultInboundAction($Bit) -eq 1) { return 'open' }
  return 'NOT ALLOWED'
}

# what Windows Firewall does with incoming game traffic for this program now (no rights needed)
function Show-State([string]$Exe) {
  $fw = New-Object -ComObject HNetCfg.FwPolicy2
  $nets = @(Get-NetConnectionProfile -ErrorAction SilentlyContinue)
  if (-not $nets.Count) { Say '  No network connection.'; return }
  foreach ($n in $nets) {
    $bit = switch ([string]$n.NetworkCategory) { 'DomainAuthenticated' { 1 } 'Private' { 2 } default { 4 } }
    $kind = switch ($bit) { 1 { 'domain' } 2 { 'private' } default { 'public' } }
    $tcp = Get-PortState $fw $bit $Exe 6 47800
    $udp = Get-PortState $fw $bit $Exe 17 47801
    Say ('  Network "{0}" ({1}): game TCP 47800 - {2}; room search UDP 47801 - {3}' -f $n.Name, $kind, $tcp, $udp)
  }
  if ($fw.LocalPolicyModifyState -ne 0) {
    Say '  Note: the group policy of your organization controls this firewall; rules made on this computer may have no effect.'
  }
}

function Read-Undo {
  $list = @()
  if (Test-Path -LiteralPath $UndoFile) {
    # Windows PowerShell passes a JSON array on as ONE object: enumerate it by hand
    $data = Get-Content -LiteralPath $UndoFile -Raw | ConvertFrom-Json
    foreach ($c in $data) { $list += $c }
  }
  return , $list
}

# ---------------------------------------------------------------------------------------------- start
if (-not $Node) { $Node = $env:npm_node_execpath }
if (-not $Node) {
  $cmd = Get-Command node -ErrorAction SilentlyContinue
  if ($cmd) { $Node = $cmd.Source }
}
if (-not $Node -or -not (Test-Path -LiteralPath $Node)) {
  Write-Host '  Node.js was not found. Install it from https://nodejs.org and try again.'
  exit 1
}
$Node = (Resolve-Path -LiteralPath $Node).Path

if (-not (Test-Admin) -and -not $WhatIfPreference) {
  $logFile = Join-Path ([IO.Path]::GetTempPath()) ('rmr-lan-firewall-{0}.log' -f $PID)
  $argList = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', ('"{0}"' -f $PSCommandPath), '-Node', ('"{0}"' -f $Node), '-Log', ('"{0}"' -f $logFile))
  if ($Remove) { $argList += '-Remove' }
  Write-Host ''
  Write-Host '  Windows will now ask for administrator rights (on a work computer: an administrator''s name and password).'
  try {
    $p = Start-Process -FilePath 'powershell.exe' -Verb RunAs -ArgumentList $argList -Wait -PassThru
  } catch {
    Write-Host ''
    Write-Host '  Nothing was changed: administrator rights were not given.'
    Write-Host '  Without them: ask whoever manages this computer to run "npm run lan:firewall" here,'
    Write-Host '  run the LAN server (npm start) on another computer, or play online on the website.'
    exit 1
  }
  if (Test-Path -LiteralPath $logFile) {
    Get-Content -LiteralPath $logFile -Encoding UTF8 | ForEach-Object { Write-Host $_ }
    Remove-Item -LiteralPath $logFile -ErrorAction SilentlyContinue
  }
  Write-Host ''
  Write-Host '  Windows Firewall for this Node.js now:'
  Show-State $Node
  exit $p.ExitCode
}

trap {
  Say ('  ERROR: {0}' -f $_.Exception.Message)
  exit 1
}

Say ''
if ($WhatIfPreference) { Say '  DRY RUN (-WhatIf): nothing is changed, the lines below show what would be done' }
if ($Remove) {
  Say '  R_M_R RACE: putting Windows Firewall back as it was'
  $done = 0
  foreach ($r in @(Get-NetFirewallRule -Group $Group -ErrorAction SilentlyContinue)) {
    Remove-NetFirewallRule -Name $r.Name
    Say ('  removed: {0}' -f $r.DisplayName)
    $done++
  }
  foreach ($c in (Read-Undo)) {
    $r = Get-NetFirewallRule -Name $c.name -ErrorAction SilentlyContinue
    if (-not $r) { continue }
    $names = Get-ProfileNames ([int]$c.profile)
    Set-NetFirewallRule -Name $c.name -Profile $names -Enabled ([string]$c.enabled)
    Say ('  restored: {0} ({1})' -f $r.DisplayName, ($names -join ', '))
    $done++
  }
  if (Test-Path -LiteralPath $UndoFile) { Remove-Item -LiteralPath $UndoFile }
  if (-not $done) { Say '  nothing to undo' }
  Say ''
  Show-State $Node
  exit 0
}

Say '  R_M_R RACE: letting the local network reach the game on this computer'
Say ('  Node.js: {0}' -f $Node)

# 1. rules that block this Node.js on domain / private networks
$undo = Read-Undo
$filters = @(Get-NetFirewallApplicationFilter -PolicyStore PersistentStore | Where-Object { $_.Program -ne 'Any' -and [Environment]::ExpandEnvironmentVariables($_.Program) -eq $Node })
foreach ($f in $filters) {
  $r = $f | Get-NetFirewallRule
  if ([string]$r.Direction -ne 'Inbound' -or [string]$r.Action -ne 'Block' -or [string]$r.Enabled -ne 'True') { continue }
  $mask = [int]$r.Profile
  $applies = if ($mask -eq 0) { 7 } else { $mask }
  # public networks only: keep
  if (-not ($applies -band 3)) { continue }
  if (-not ($undo | Where-Object { $_.name -eq $r.Name })) { $undo += [pscustomobject]@{ name = $r.Name; profile = $mask; enabled = 'True' } }
  if ($applies -band 4) {
    Set-NetFirewallRule -Name $r.Name -Profile Public
    Say ('  block rule now only for public networks: {0} [{1}, {2}]' -f $r.DisplayName, $r.Profile, ($r | Get-NetFirewallPortFilter).Protocol)
  } else {
    Disable-NetFirewallRule -Name $r.Name
    Say ('  block rule switched off: {0} [{1}, {2}]' -f $r.DisplayName, $r.Profile, ($r | Get-NetFirewallPortFilter).Protocol)
  }
}
if ($undo.Count) {
  New-Item -ItemType Directory -Force -Path (Split-Path -Parent $UndoFile) | Out-Null
  ConvertTo-Json -InputObject @($undo) | Set-Content -LiteralPath $UndoFile -Encoding UTF8
}

# 2. the game's ports, from the local network only (a second run replaces the rules)
Get-NetFirewallRule -Group $Group -ErrorAction SilentlyContinue | Remove-NetFirewallRule
$common = @{ Group = $Group; Direction = 'Inbound'; Action = 'Allow'; Program = $Node; Profile = @('Domain', 'Private'); RemoteAddress = 'LocalSubnet' }
New-NetFirewallRule @common -DisplayName 'R_M_R RACE - LAN game (TCP)' -Protocol TCP -LocalPort $TcpPorts `
  -Description 'R_M_R RACE: devices of the local network may open the game (npm start, npm run dev). Undo: npm run lan:firewall:undo' | Out-Null
Say ('  allowed: TCP {0} from the local network (domain and private networks)' -f ($TcpPorts -join ', '))
New-NetFirewallRule @common -DisplayName 'R_M_R RACE - LAN room search (UDP)' -Protocol UDP -LocalPort $UdpPorts `
  -Description 'R_M_R RACE: room search between game servers of the local network. Undo: npm run lan:firewall:undo' | Out-Null
Say ('  allowed: UDP {0} from the local network (room search)' -f ($UdpPorts -join ', '))
Say ''
Show-State $Node
exit 0

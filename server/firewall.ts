/**
 * Windows Firewall: can the other devices of the network reach this LAN server?
 *
 * The server can work perfectly on its own computer and still be invisible to everyone else:
 * Windows filters incoming connections per program and per network type (domain / private /
 * public). When its "allow access" window is closed, or cannot be confirmed by a user without
 * administrator rights, Windows adds rules that BLOCK the program, and phones only see "site can't
 * be reached". The game cannot get past that from the network side; it can only say so clearly.
 *
 * Read through the firewall's own COM interface: no administrator rights needed, about 0.5 s.
 * `npm run lan:firewall` (scripts/lan-firewall.ps1) creates the rules that let the game in.
 */
import { execFile } from 'node:child_process';
import path from 'node:path';
import type { FirewallInfo, FirewallPortState } from '../src/net/protocol';

/** an enabled inbound rule that applies to this program (or to every program) on the network type */
export interface FwRule {
  allow: boolean;
  /** 6 TCP, 17 UDP, 256 any */
  proto: number;
  /** "*", "47800", "47802-47810,5173", or keywords such as "RPC" */
  ports: string;
}

/** what the PowerShell part reports */
export interface FwRaw {
  /** network type bit: 1 domain, 2 private, 4 public */
  profile: number;
  network: string | null;
  enabled: boolean;
  defaultAllow: boolean;
  /** NET_FW_MODIFY_STATE: 0 local rules apply, 1 group policy overrides them, 2 group policy blocks all inbound */
  modify: number;
  rules: FwRule[];
}

const PROFILE: Record<number, FirewallInfo['profile']> = { 1: 'domain', 2: 'private', 4: 'public' };

/** does a rule's port list include `port`? ("*", "47800", "47802-47810,5173"; keywords never match) */
export function portListHas(list: string, port: number): boolean {
  const s = (list ?? '').trim();
  if (!s || s === '*') return true;
  return s.split(',').some((part) => {
    const m = /^\s*(\d+)(?:\s*-\s*(\d+))?\s*$/.exec(part);
    return !!m && port >= Number(m[1]) && port <= Number(m[2] ?? m[1]);
  });
}

/** Windows' order: a matching block rule wins over any allow rule; with neither, the default action */
export function portState(raw: FwRaw, proto: 6 | 17, port: number): FirewallPortState {
  if (!raw.enabled) return 'open';
  if (raw.modify === 2) return 'blocked';
  const hits = raw.rules.filter((r) => (r.proto === 256 || r.proto === proto) && portListHas(r.ports, port));
  if (hits.some((r) => !r.allow)) return 'blocked';
  if (hits.some((r) => r.allow)) return 'open';
  return raw.defaultAllow ? 'open' : 'notAllowed';
}

export function firewallInfo(raw: FwRaw, tcpPort: number, udpPort: number): FirewallInfo {
  return {
    profile: PROFILE[raw.profile] ?? 'public',
    network: raw.network || null,
    tcp: portState(raw, 6, tcpPort),
    udp: portState(raw, 17, udpPort),
    managed: raw.modify !== 0,
  };
}

// The network type comes from the interface that carries the LAN address (a laptop can be on a
// domain network over Wi-Fi and on a public one over a phone at the same time).
const SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$exe = $env:RMR_FW_EXE
$fw = New-Object -ComObject HNetCfg.FwPolicy2
$bit = 0; $name = $null
if ($env:RMR_FW_ADDR) {
  try {
    $ip = Get-NetIPAddress -IPAddress $env:RMR_FW_ADDR | Select-Object -First 1
    $cp = Get-NetConnectionProfile -InterfaceIndex $ip.InterfaceIndex | Select-Object -First 1
    $name = [string]$cp.Name
    $bit = switch ([string]$cp.NetworkCategory) { 'DomainAuthenticated' { 1 } 'Private' { 2 } default { 4 } }
  } catch { }
}
if (-not $bit) { $cur = [int]$fw.CurrentProfileTypes; $bit = if ($cur -band 1) { 1 } elseif ($cur -band 2) { 2 } else { 4 } }
$rules = New-Object System.Collections.ArrayList
foreach ($r in $fw.Rules) {
  try {
    if ($r.Direction -ne 1 -or -not $r.Enabled -or -not ($r.Profiles -band $bit)) { continue }
    if ($r.ServiceName -and $r.ServiceName -ne '*') { continue }
    $app = $r.ApplicationName
    if ($app -and [Environment]::ExpandEnvironmentVariables($app) -ne $exe) { continue }
    [void]$rules.Add(@{ allow = ($r.Action -eq 1); proto = [int]$r.Protocol; ports = [string]$r.LocalPorts })
  } catch { }
}
@{ profile = $bit; network = $name; enabled = [bool]$fw.FirewallEnabled($bit); defaultAllow = ($fw.DefaultInboundAction($bit) -eq 1);
   modify = [int]$fw.LocalPolicyModifyState; rules = $rules.ToArray() } | ConvertTo-Json -Compress -Depth 4
`;

/** the firewall as it applies to THIS program on the network of `address`; null: not Windows, or it could not be read */
export function checkFirewall(opts: { tcpPort: number; udpPort: number; address: string | null }): Promise<FirewallInfo | null> {
  if (process.platform !== 'win32') return Promise.resolve(null);
  const ps = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const args = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(SCRIPT, 'utf16le').toString('base64')];
  return new Promise((done) => {
    execFile(
      ps,
      args,
      { timeout: 20_000, windowsHide: true, env: { ...process.env, RMR_FW_EXE: process.execPath, RMR_FW_ADDR: opts.address ?? '' } },
      (err, stdout) => {
        if (err) return done(null);
        try {
          const json = stdout.trim().split(/\r?\n/).pop() ?? '';
          const raw = JSON.parse(json) as FwRaw & { rules: FwRule[] | FwRule | null };
          // PowerShell 5 writes a one-element array as a plain object
          const rules = Array.isArray(raw.rules) ? raw.rules : raw.rules ? [raw.rules] : [];
          done(firewallInfo({ ...raw, rules }, opts.tcpPort, opts.udpPort));
        } catch {
          done(null);
        }
      },
    );
  });
}

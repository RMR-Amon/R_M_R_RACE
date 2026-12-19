/**
 * Command-line LAN server:   npm start   (checks, builds the game, starts this)
 *                            npm run server   (without building)
 * The organizer runs it; everybody else only opens the printed LAN address in a browser.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GAME_VERSION, NET, SITE_URL } from '../src/net/config';
import type { FirewallInfo } from '../src/net/protocol';
import { launchServer } from './launch';
import { log, setLogLevel } from './log';
import { rankedInterfaces } from './netInfo';

const here = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.join(here, '..', 'dist');
/** the rating of this network outlives the server (git ignores the folder) */
const ratingFile = path.join(here, '..', 'data', 'rating.json');

/** RMR_OWNER=1 in the environment or in .env.local (which git ignores, so only the owner's copy has it) */
function ownerCopy(): boolean {
  if (process.env.RMR_OWNER !== undefined) return process.env.RMR_OWNER === '1';
  try {
    return /^\s*RMR_OWNER\s*=\s*1\s*$/m.test(fs.readFileSync(path.join(here, '..', '.env.local'), 'utf8'));
  } catch {
    return false;
  }
}
const owner = ownerCopy();

const portArg = process.env.RMR_PORT;
const port = portArg ? Number(portArg) : NET.HTTP_PORT;
const udpPort = process.env.RMR_UDP ? Number(process.env.RMR_UDP) : NET.DISCOVERY_PORT;
const validPort = (p: number) => Number.isInteger(p) && p >= 1 && p <= 65535;
if (!validPort(port) || !validPort(udpPort)) {
  log.error('RMR_PORT / RMR_UDP must be a port number (1–65535)');
  process.exit(1);
}
if (!fs.existsSync(path.join(distDir, 'index.html'))) {
  log.error('The game is not built yet. Run "npm start" (it builds the game) or "npm run build" first.');
  process.exit(1);
}
if (!process.env.RMR_LOG) setLogLevel('warn');

const line = (s = '') => console.log(s);

/**
 * What Windows Firewall means for the players. The self check cannot see it (this computer's own
 * connections are never filtered), so without these lines "RUNNING" would look fine while every
 * phone gets "site can't be reached".
 */
function firewallLines(fw: FirewallInfo | null, tcp: number, udp: number): string[] {
  if (!fw) {
    return process.platform === 'win32' ? ['  If Windows Firewall asks: allow Node.js on PRIVATE networks only.'] : [];
  }
  const where = `${fw.network ? `"${fw.network}", ` : ''}${fw.profile === 'domain' ? 'work (domain)' : fw.profile} network`;
  if (fw.tcp === 'open') {
    return [`  Firewall:   OK — other devices may connect (${where})${fw.udp === 'open' ? '' : `; room search (UDP ${udp}) is blocked: players type the address`}`];
  }
  return [
    `  Firewall:   ${fw.tcp === 'blocked' ? 'BLOCKED' : 'NOT ALLOWED'} — Windows Firewall keeps other devices away from Node.js on this network (${where}).`,
    '              The game works on this computer, but phones and other computers cannot open the LAN address.',
    ...(fw.managed
      ? [
          `              Your organization manages this firewall: ask the IT administrator to allow Node.js on TCP ${tcp} and UDP ${udp}`,
          '              for the local network.',
        ]
      : ['              Fix (needs administrator rights):  npm run lan:firewall        (undo: npm run lan:firewall:undo)']),
    `              Or: run the server on another computer, or play online at ${SITE_URL}`,
  ];
}

async function main() {
  const { srv, check, fellBack } = await launchServer({ port, udpPort, distDir, ratingFile, fixedPort: !!portArg, firewall: true, owner });
  const ifaces = rankedInterfaces();
  const main = ifaces.find((i) => !i.virtual) ?? ifaces[0];

  line();
  line(`  R_M_R LAN SERVER  v${GAME_VERSION}`);
  line();
  line('  Status:     RUNNING');
  if (fellBack) line(`              (port ${port} is busy — using ${srv.port}; give players the address below)`);
  line();
  line(`  Local:      http://localhost:${srv.port}        (this computer)`);
  if (main) {
    line(`  LAN:        http://${main.address}:${srv.port}   <- players open this   [${main.name}]`);
    if (check.lan === false) line('              ! this address does not answer even on this computer — check firewall / VPN software');
    for (const i of ifaces) if (i !== main) line(`  ${i.virtual ? 'Virtual:   ' : 'Also:      '} http://${i.address}:${srv.port}   [${i.name}]`);
  } else {
    line('  LAN:        NO NETWORK — connect to Wi-Fi, a hotspot or Ethernet (the address will be shown in the game)');
  }
  line();
  line(
    `  Discovery:  ${
      check.discovery === 'verified'
        ? `ACTIVE (UDP ${udpPort}; test broadcast sent and received on this computer)`
        : check.discovery === 'open'
          ? `UNSURE (UDP ${udpPort} is open, but the test broadcast did not come back — check firewall / network)`
          : `FAILED (${check.discoveryError ?? 'unknown'}) — other hosts' rooms are not found; joining by address still works`
    }`,
  );
  line('  WebSocket:  ACTIVE');
  for (const l of firewallLines(check.firewall, srv.port, udpPort)) line(l);
  if (owner) line('  Owner:      everything is open in the game pages of this computer (other devices play as usual)');
  line('  Players:    0');
  line();
  line('  Waiting for players…   (Ctrl+C stops the server)');
  line();

  // keep the organizer informed (only when something changes)
  let players = 0;
  let rooms = 0;
  let address = main?.address;
  let firewall = JSON.stringify(check.firewall);
  let remote = false;
  const status = setInterval(() => {
    const p = srv.players();
    const r = srv.manager.rooms.size;
    if (p !== players || r !== rooms) {
      players = p;
      rooms = r;
      line(`  ${new Date().toLocaleTimeString()}  players: ${p}, rooms: ${r}`);
    }
    const now = rankedInterfaces();
    const a = (now.find((i) => !i.virtual) ?? now[0])?.address;
    if (a !== address) {
      address = a;
      line(a ? `  ${new Date().toLocaleTimeString()}  network changed — LAN address is now http://${a}:${srv.port}` : '  network lost');
    }
    const fw = srv.firewall();
    if (fw && JSON.stringify(fw) !== firewall) {
      firewall = JSON.stringify(fw);
      line(`  ${new Date().toLocaleTimeString()}  firewall changed:`);
      for (const l of firewallLines(fw, srv.port, udpPort)) line(l);
    }
    // a device other than this computer got in: whatever the rules say, the way is open
    if (!remote && srv.remoteSeen()) {
      remote = true;
      if (fw && fw.tcp !== 'open') line(`  ${new Date().toLocaleTimeString()}  another device has connected — the firewall does let players in`);
    }
  }, 1000);

  let stopping = false;
  const stop = () => {
    if (stopping) return;
    stopping = true;
    clearInterval(status);
    line('  Stopping: telling the players and closing rooms…');
    const exit = () => process.exit(0);
    srv.close().then(exit, exit);
    setTimeout(exit, 2500).unref();
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  // closing the terminal window
  process.on('SIGHUP', stop);
}

main().catch((e: NodeJS.ErrnoException) => {
  if (e.code === 'EADDRINUSE') log.error(portArg ? `Port ${port} is already in use.` : `Ports ${port}–${port + 10} are all in use.`);
  else log.error(`The LAN server could not start: ${e.message}`);
  process.exit(1);
});

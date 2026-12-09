import { PROTOCOL_VERSION } from '../src/net/config';
import { buildInfo } from '../src/net/compat';
import type { Profile, RoomListing, RoomSettings } from '../src/net/protocol';
import type { Peer } from './peer';
import { Room, type Player } from './room';

const BUILD = buildInfo(PROTOCOL_VERSION);

/** most rooms one host server keeps at the same time */
const MAX_ROOMS = 16;

export class RoomManager {
  readonly rooms = new Map<string, Room>();

  constructor(
    readonly sid: string,
    readonly port: number,
  ) {}

  create(peer: Peer, settings: RoomSettings, profile: Profile, now: number): { room: Room; player: Player } | null {
    if (this.rooms.size >= MAX_ROOMS) return null;
    const room = new Room(this, settings);
    this.rooms.set(room.id, room);
    const player = room.addPlayer(peer, profile, now);
    return { room, player };
  }

  get(id: string) {
    return this.rooms.get(id);
  }

  removeRoom(room: Room) {
    this.rooms.delete(room.id);
  }

  listings(): RoomListing[] {
    return [...this.rooms.values()].map((r) => r.listing(this.sid, this.port, BUILD));
  }

  /** players currently connected to any room */
  players(): number {
    let n = 0;
    for (const r of this.rooms.values()) for (const p of r.players.values()) if (p.peer) n++;
    return n;
  }

  /** the server was frozen for `ms`: dropped players could not reconnect meanwhile */
  onStall(ms: number) {
    for (const r of this.rooms.values()) r.onStall(ms);
  }

  tick(now: number) {
    for (const r of [...this.rooms.values()]) r.tick(now);
  }

  closeAll(reason: 'shutdown') {
    for (const r of [...this.rooms.values()]) r.close(reason);
  }
}

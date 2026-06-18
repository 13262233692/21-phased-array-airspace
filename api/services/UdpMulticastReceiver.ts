import dgram from 'dgram';
import { EventEmitter } from 'events';
import { CONSTANTS, RadarPacket, TargetSpherical } from '../../shared/types.js';

export interface UdpReceiverStats {
  packetsReceived: number;
  bytesReceived: number;
  lastPacketTime: number | null;
  errors: number;
}

export class UdpMulticastReceiver extends EventEmitter {
  private socket: dgram.Socket | null = null;
  private multicastAddr: string;
  private port: number;
  private interfaceAddr: string;
  private isRunning: boolean = false;
  private stats: UdpReceiverStats = {
    packetsReceived: 0,
    bytesReceived: 0,
    lastPacketTime: null,
    errors: 0,
  };
  private sequenceCounters: Map<string, number> = new Map();

  constructor(
    multicastAddr: string = CONSTANTS.UDP_MULTICAST_ADDR,
    port: number = CONSTANTS.UDP_PORT,
    interfaceAddr: string = '0.0.0.0'
  ) {
    super();
    this.multicastAddr = multicastAddr;
    this.port = port;
    this.interfaceAddr = interfaceAddr;
  }

  async start(): Promise<void> {
    if (this.isRunning) {
      return;
    }

    return new Promise((resolve, reject) => {
      try {
        this.socket = dgram.createSocket({
          type: 'udp4',
          reuseAddr: true,
        });

        this.socket.on('error', (err) => {
          this.stats.errors++;
          console.error('[UDP Receiver] Error:', err.message);
          this.emit('error', err);
        });

        this.socket.on('message', (msg, rinfo) => {
          this.handleMessage(msg, rinfo);
        });

        this.socket.on('listening', () => {
          if (!this.socket) return;
          
          const address = this.socket.address();
          console.log(`[UDP Receiver] Listening on ${address.address}:${address.port}`);
          
          try {
            this.socket.addMembership(this.multicastAddr, this.interfaceAddr);
            this.socket.setMulticastLoopback(true);
            this.socket.setMulticastTTL(128);
            
            this.isRunning = true;
            console.log(`[UDP Receiver] Joined multicast group ${this.multicastAddr}`);
            this.emit('started');
            resolve();
          } catch (err) {
            reject(err);
          }
        });

        this.socket.bind(this.port, this.interfaceAddr);
      } catch (err) {
        reject(err);
      }
    });
  }

  private handleMessage(msg: Buffer, rinfo: dgram.RemoteInfo): void {
    try {
      const packet = this.parsePacket(msg);
      
      this.stats.packetsReceived++;
      this.stats.bytesReceived += msg.length;
      this.stats.lastPacketTime = Date.now();
      
      const lastSeq = this.sequenceCounters.get(packet.radarId) || -1;
      if (packet.sequence > lastSeq + 1) {
        const missed = packet.sequence - lastSeq - 1;
        console.warn(`[UDP Receiver] Missed ${missed} packets from radar ${packet.radarId}`);
      }
      this.sequenceCounters.set(packet.radarId, packet.sequence);
      
      this.emit('packet', packet, rinfo);
    } catch (err) {
      this.stats.errors++;
      console.error('[UDP Receiver] Failed to parse packet:', err);
    }
  }

  private parsePacket(msg: Buffer): RadarPacket {
    try {
      const jsonStr = msg.toString('utf8');
      const packet = JSON.parse(jsonStr) as RadarPacket;
      
      if (!this.validatePacket(packet)) {
        throw new Error('Invalid packet structure');
      }
      
      return packet;
    } catch (err) {
      if (err instanceof SyntaxError) {
        return this.parseBinaryPacket(msg);
      }
      throw err;
    }
  }

  private parseBinaryPacket(msg: Buffer): RadarPacket {
    if (msg.length < 16) {
      throw new Error('Binary packet too short');
    }

    let offset = 0;
    
    const radarIdBytes = msg.subarray(offset, offset + 8);
    const radarId = radarIdBytes.toString('hex');
    offset += 8;

    const timestamp = msg.readDoubleLE(offset);
    offset += 8;

    const sequence = msg.readUInt32LE(offset);
    offset += 4;

    const targetCount = msg.readUInt16LE(offset);
    offset += 2;

    const targets: TargetSpherical[] = [];
    const targetSize = 40;

    for (let i = 0; i < targetCount; i++) {
      if (offset + targetSize > msg.length) break;

      const targetIdBytes = msg.subarray(offset, offset + 8);
      const targetId = targetIdBytes.toString('hex');
      offset += 8;

      const range = msg.readFloatLE(offset);
      offset += 4;

      const azimuth = msg.readFloatLE(offset);
      offset += 4;

      const elevation = msg.readFloatLE(offset);
      offset += 4;

      const speed = msg.readFloatLE(offset);
      offset += 4;

      const heading = msg.readFloatLE(offset);
      offset += 4;

      const typeByte = msg.readUInt8(offset);
      offset += 1;

      const iffByte = msg.readUInt8(offset);
      offset += 1;

      const target: TargetSpherical = {
        id: targetId,
        range,
        azimuth,
        elevation,
        speed,
        heading,
        type: this.decodeTargetType(typeByte),
        iff: this.decodeIFFCode(iffByte),
      };

      targets.push(target);
    }

    return {
      radarId,
      timestamp,
      sequence,
      targets,
    };
  }

  private decodeTargetType(byte: number): TargetSpherical['type'] {
    const types: TargetSpherical['type'][] = ['unknown', 'fighter', 'bomber', 'missile', 'helicopter', 'civil'];
    return types[byte] || 'unknown';
  }

  private decodeIFFCode(byte: number): TargetSpherical['iff'] {
    const codes: TargetSpherical['iff'][] = ['unknown', 'friendly', 'hostile', 'neutral'];
    return codes[byte] || 'unknown';
  }

  private validatePacket(packet: unknown): packet is RadarPacket {
    const p = packet as RadarPacket;
    return (
      typeof p.radarId === 'string' &&
      typeof p.timestamp === 'number' &&
      typeof p.sequence === 'number' &&
      Array.isArray(p.targets) &&
      p.targets.every(
        (t) =>
          typeof t.id === 'string' &&
          typeof t.range === 'number' &&
          typeof t.azimuth === 'number' &&
          typeof t.elevation === 'number' &&
          typeof t.speed === 'number' &&
          typeof t.heading === 'number' &&
          typeof t.type === 'string' &&
          typeof t.iff === 'string'
      )
    );
  }

  getStats(): UdpReceiverStats {
    return { ...this.stats };
  }

  resetStats(): void {
    this.stats = {
      packetsReceived: 0,
      bytesReceived: 0,
      lastPacketTime: null,
      errors: 0,
    };
    this.sequenceCounters.clear();
  }

  async stop(): Promise<void> {
    if (!this.isRunning || !this.socket) {
      return;
    }

    return new Promise((resolve) => {
      try {
        this.socket.dropMembership(this.multicastAddr, this.interfaceAddr);
      } catch (err) {
        console.warn('[UDP Receiver] Failed to drop membership:', err);
      }

      this.socket.close(() => {
        this.isRunning = false;
        this.socket = null;
        console.log('[UDP Receiver] Stopped');
        this.emit('stopped');
        resolve();
      });
    });
  }

  isActive(): boolean {
    return this.isRunning;
  }
}

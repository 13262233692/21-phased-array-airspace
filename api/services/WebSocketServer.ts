import { WebSocketServer, WebSocket } from 'ws';
import http from 'http';
import { EventEmitter } from 'events';
import { CONSTANTS, WSMessage, TargetCartesian, Alert, RadarSite } from '../../shared/types.js';

export interface WSServerStats {
  connectedClients: number;
  messagesSent: number;
  bytesSent: number;
  errors: number;
  startTime: number;
}

export class WebSocketBroadcastService extends EventEmitter {
  private wss: WebSocketServer | null = null;
  private clients: Set<WebSocket> = new Set();
  private broadcastInterval: NodeJS.Timeout | null = null;
  private targetQueue: TargetCartesian[] = [];
  private alertQueue: Alert[] = [];
  private radarSites: RadarSite[] = [];
  private batchIntervalMs: number = 50;
  private stats: WSServerStats = {
    connectedClients: 0,
    messagesSent: 0,
    bytesSent: 0,
    errors: 0,
    startTime: Date.now(),
  };

  constructor(private port: number = CONSTANTS.WS_PORT) {
    super();
  }

  attach(server: http.Server): void {
    this.wss = new WebSocketServer({ server, path: '/ws' });

    this.wss.on('connection', (ws, req) => {
      const clientIp = req.socket.remoteAddress;
      console.log(`[WS Server] Client connected: ${clientIp}`);
      
      this.clients.add(ws);
      this.stats.connectedClients = this.clients.size;
      
      this.sendInitialState(ws);
      
      ws.on('message', (data) => {
        this.handleClientMessage(ws, data);
      });
      
      ws.on('close', (code, reason) => {
        console.log(`[WS Server] Client disconnected: ${clientIp}, code: ${code}`);
        this.clients.delete(ws);
        this.stats.connectedClients = this.clients.size;
      });
      
      ws.on('error', (err) => {
        this.stats.errors++;
        console.error(`[WS Server] Client error:`, err.message);
      });
    });

    this.wss.on('error', (err) => {
      this.stats.errors++;
      console.error('[WS Server] Server error:', err.message);
      this.emit('error', err);
    });

    this.startBatchBroadcast();
    
    console.log(`[WS Server] WebSocket server attached on port ${this.port}`);
    this.emit('started');
  }

  start(server?: http.Server): void {
    if (server) {
      this.attach(server);
    } else {
      this.wss = new WebSocketServer({ port: this.port, path: '/ws' });
      
      this.wss.on('connection', (ws, req) => {
        const clientIp = req.socket.remoteAddress;
        console.log(`[WS Server] Client connected: ${clientIp}`);
        this.clients.add(ws);
        this.stats.connectedClients = this.clients.size;
        this.sendInitialState(ws);
        
        ws.on('message', (data) => this.handleClientMessage(ws, data));
        ws.on('close', () => {
          this.clients.delete(ws);
          this.stats.connectedClients = this.clients.size;
        });
      });
      
      this.startBatchBroadcast();
      console.log(`[WS Server] Listening on port ${this.port}`);
    }
  }

  private sendInitialState(ws: WebSocket): void {
    const configMsg: WSMessage<RadarSite[]> = {
      type: 'config',
      data: this.radarSites,
      timestamp: Date.now(),
    };
    this.sendToClient(ws, configMsg);
  }

  private handleClientMessage(ws: WebSocket, data: WebSocket.Data): void {
    try {
      const msg = JSON.parse(data.toString());
      this.emit('clientMessage', msg, ws);
    } catch (err) {
      console.warn('[WS Server] Invalid message from client');
    }
  }

  private startBatchBroadcast(): void {
    this.broadcastInterval = setInterval(() => {
      this.flushQueues();
    }, this.batchIntervalMs);
  }

  queueTargetUpdate(target: TargetCartesian): void {
    this.targetQueue.push(target);
  }

  queueAlert(alert: Alert): void {
    this.alertQueue.push(alert);
  }

  updateRadarSites(sites: RadarSite[]): void {
    this.radarSites = sites;
    const msg: WSMessage<RadarSite[]> = {
      type: 'config',
      data: sites,
      timestamp: Date.now(),
    };
    this.broadcast(msg);
  }

  private flushQueues(): void {
    if (this.targetQueue.length > 0) {
      const batchMsg: WSMessage<TargetCartesian[]> = {
        type: 'batch_update',
        data: [...this.targetQueue],
        timestamp: Date.now(),
      };
      this.broadcast(batchMsg);
      this.targetQueue = [];
    }

    while (this.alertQueue.length > 0) {
      const alert = this.alertQueue.shift();
      if (alert) {
        const msg: WSMessage<Alert> = {
          type: 'alert',
          data: alert,
          timestamp: Date.now(),
        };
        this.broadcast(msg);
      }
    }
  }

  private broadcast<T>(message: WSMessage<T>): void {
    const msgStr = JSON.stringify(message);
    const msgBytes = Buffer.byteLength(msgStr, 'utf8');
    
    for (const client of this.clients) {
      if (client.readyState === WebSocket.OPEN) {
        try {
          client.send(msgStr);
        } catch (err) {
          this.stats.errors++;
        }
      }
    }
    
    this.stats.messagesSent++;
    this.stats.bytesSent += msgBytes * this.clients.size;
  }

  private sendToClient<T>(ws: WebSocket, message: WSMessage<T>): void {
    if (ws.readyState === WebSocket.OPEN) {
      const msgStr = JSON.stringify(message);
      ws.send(msgStr);
      this.stats.messagesSent++;
      this.stats.bytesSent += Buffer.byteLength(msgStr, 'utf8');
    }
  }

  sendTargetUpdate(target: TargetCartesian): void {
    const msg: WSMessage<TargetCartesian> = {
      type: 'target_update',
      data: target,
      timestamp: Date.now(),
    };
    this.broadcast(msg);
  }

  getStats(): WSServerStats {
    return { ...this.stats };
  }

  setBatchInterval(ms: number): void {
    this.batchIntervalMs = ms;
    if (this.broadcastInterval) {
      clearInterval(this.broadcastInterval);
      this.startBatchBroadcast();
    }
  }

  stop(): void {
    if (this.broadcastInterval) {
      clearInterval(this.broadcastInterval);
      this.broadcastInterval = null;
    }
    
    for (const client of this.clients) {
      client.close(1000, 'Server shutting down');
    }
    this.clients.clear();
    
    if (this.wss) {
      this.wss.close(() => {
        console.log('[WS Server] Stopped');
        this.emit('stopped');
      });
      this.wss = null;
    }
  }

  getClientCount(): number {
    return this.clients.size;
  }
}

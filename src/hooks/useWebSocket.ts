import { useEffect, useRef, useCallback } from 'react';
import { useRadarStore } from '../store/useRadarStore.js';
import { WSMessage, TargetCartesian, RadarSite, Alert, CONSTANTS } from '../../shared/types.js';

export function useWebSocket() {
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<NodeJS.Timeout | null>(null);
  const { addTarget, addTargets, setRadarSites, addAlert, setConnected } = useRadarStore();

  const handleMessage = useCallback((event: MessageEvent) => {
    try {
      const message = JSON.parse(event.data) as WSMessage<unknown>;
      
      switch (message.type) {
        case 'target_update':
          addTarget(message.data as TargetCartesian);
          break;
        case 'batch_update':
          addTargets(message.data as TargetCartesian[]);
          break;
        case 'config':
          setRadarSites(message.data as RadarSite[]);
          break;
        case 'alert':
          addAlert(message.data as Alert);
          break;
        default:
          break;
      }
    } catch (err) {
      console.error('[WS] Failed to parse message:', err);
    }
  }, [addTarget, addTargets, setRadarSites, addAlert]);

  const connect = useCallback(() => {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${window.location.hostname}:${CONSTANTS.WS_PORT}/ws`;
    
    console.log(`[WS] Connecting to ${wsUrl}...`);
    
    wsRef.current = new WebSocket(wsUrl);

    wsRef.current.onopen = () => {
      console.log('[WS] Connected');
      setConnected(true);
      if (reconnectTimerRef.current) {
        clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
    };

    wsRef.current.onmessage = handleMessage;

    wsRef.current.onerror = (err) => {
      console.error('[WS] Error:', err);
      setConnected(false);
    };

    wsRef.current.onclose = (event) => {
      console.log(`[WS] Disconnected (code: ${event.code})`);
      setConnected(false);
      
      if (event.code !== 1000) {
        reconnectTimerRef.current = setTimeout(() => {
          console.log('[WS] Reconnecting...');
          connect();
        }, 3000);
      }
    };
  }, [handleMessage, setConnected]);

  const disconnect = useCallback(() => {
    if (reconnectTimerRef.current) {
      clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    
    if (wsRef.current) {
      wsRef.current.close(1000, 'Manual disconnect');
      wsRef.current = null;
    }
    
    setConnected(false);
  }, [setConnected]);

  useEffect(() => {
    connect();
    
    return () => {
      disconnect();
    };
  }, [connect, disconnect]);

  return {
    isConnected: useRadarStore((state) => state.isConnected),
    disconnect,
    connect,
  };
}

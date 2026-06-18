import { useState, useEffect } from 'react';
import { useRadarStore } from '../store/useRadarStore.js';
import { Radar, Shield, Clock, Wifi, WifiOff, Settings, Maximize2, Minimize2 } from 'lucide-react';

export default function HeaderBar() {
  const { isConnected, stats } = useRadarStore();
  const [currentTime, setCurrentTime] = useState(new Date());
  const [isFullscreen, setIsFullscreen] = useState(false);

  useEffect(() => {
    const timer = setInterval(() => {
      setCurrentTime(new Date());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => {});
      setIsFullscreen(true);
    } else {
      document.exitFullscreen().catch(() => {});
      setIsFullscreen(false);
    }
  };

  useEffect(() => {
    const handleFullscreenChange = () => {
      setIsFullscreen(!!document.fullscreenElement);
    };
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', handleFullscreenChange);
  }, []);

  const formatDateTime = (date: Date) => {
    return {
      date: date.toLocaleDateString('zh-CN', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        weekday: 'short',
      }),
      time: date.toLocaleTimeString('zh-CN', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false,
      }),
    };
  };

  const { date, time } = formatDateTime(currentTime);

  return (
    <header className="h-14 bg-gradient-to-r from-slate-900 via-slate-800 to-slate-900 border-b border-cyan-500/30 flex items-center justify-between px-6 relative overflow-hidden">
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-cyan-900/20 via-transparent to-transparent pointer-events-none" />
      
      <div className="absolute top-0 left-0 right-0 h-px bg-gradient-to-r from-transparent via-cyan-500 to-transparent" />
      
      <div className="flex items-center gap-4 relative z-10">
        <div className="flex items-center gap-3">
          <div className="relative">
            <Radar className="w-8 h-8 text-cyan-400" />
            <div className="absolute inset-0 animate-ping">
              <Radar className="w-8 h-8 text-cyan-400 opacity-30" />
            </div>
          </div>
          <div>
            <h1 className="text-lg font-bold bg-gradient-to-r from-cyan-400 to-blue-500 bg-clip-text text-transparent">
              相控阵雷达态势感知系统
            </h1>
            <p className="text-[10px] text-gray-500 font-mono tracking-wider">
              PHased Array Airspace Surveillance Terminal v2.0
            </p>
          </div>
        </div>
      </div>

      <div className="flex items-center gap-6 relative z-10">
        <div className="flex items-center gap-2 px-4 py-1.5 bg-slate-800/50 rounded-lg border border-cyan-500/20">
          <Shield className="w-4 h-4 text-green-400" />
          <span className="text-xs text-green-400 font-medium">防御等级: 三级战备</span>
        </div>

        <div className="flex items-center gap-2">
          {isConnected ? (
            <div className="flex items-center gap-2 px-3 py-1.5 bg-green-500/10 rounded-lg border border-green-500/30">
              <Wifi className="w-4 h-4 text-green-400" />
              <span className="text-xs text-green-400 font-mono">数据链路正常</span>
            </div>
          ) : (
            <div className="flex items-center gap-2 px-3 py-1.5 bg-red-500/10 rounded-lg border border-red-500/30">
              <WifiOff className="w-4 h-4 text-red-400 animate-pulse" />
              <span className="text-xs text-red-400 font-mono">连接中断</span>
            </div>
          )}
        </div>

        <div className="flex items-center gap-2 text-gray-400">
          <Clock className="w-4 h-4" />
          <div className="text-right">
            <div className="text-sm font-mono text-cyan-400">{time}</div>
            <div className="text-[10px] text-gray-500 font-mono">{date}</div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            className="p-2 text-gray-400 hover:text-cyan-400 hover:bg-cyan-500/10 rounded-lg transition-all"
            title="设置"
          >
            <Settings className="w-5 h-5" />
          </button>
          <button
            onClick={toggleFullscreen}
            className="p-2 text-gray-400 hover:text-cyan-400 hover:bg-cyan-500/10 rounded-lg transition-all"
            title={isFullscreen ? '退出全屏' : '全屏显示'}
          >
            {isFullscreen ? <Minimize2 className="w-5 h-5" /> : <Maximize2 className="w-5 h-5" />}
          </button>
        </div>
      </div>
    </header>
  );
}

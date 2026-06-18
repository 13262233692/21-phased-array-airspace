import { useRadarStore } from '../store/useRadarStore.js';
import { Activity, Cpu, HardDrive, Signal, Zap, Database } from 'lucide-react';

export default function StatsPanel() {
  const { stats, isConnected, targets, fps } = useRadarStore();

  const getConnectionStatus = () => {
    if (isConnected) {
      return {
        color: 'text-green-400',
        bgColor: 'bg-green-500',
        label: '已连接',
      };
    }
    return {
      color: 'text-red-400',
      bgColor: 'bg-red-500',
      label: '未连接',
    };
  };

  const connectionStatus = getConnectionStatus();

  const statItems = [
    {
      icon: <Activity className="w-4 h-4" />,
      label: '当前帧率',
      value: `${fps} FPS`,
      color: fps >= 50 ? 'text-green-400' : fps >= 30 ? 'text-yellow-400' : 'text-red-400',
    },
    {
      icon: <Signal className="w-4 h-4" />,
      label: '活动目标',
      value: `${targets.size} / ${stats.maxTargets}`,
      color: 'text-cyan-400',
    },
    {
      icon: <Database className="w-4 h-4" />,
      label: '接收报文',
      value: stats.packetsReceived.toLocaleString(),
      color: 'text-blue-400',
    },
    {
      icon: <Zap className="w-4 h-4" />,
      label: '处理速率',
      value: `${stats.processingRate.toFixed(0)}/s`,
      color: 'text-purple-400',
    },
    {
      icon: <HardDrive className="w-4 h-4" />,
      label: '轨迹点数',
      value: stats.trajectoryPoints.toLocaleString(),
      color: 'text-orange-400',
    },
    {
      icon: <Cpu className="w-4 h-4" />,
      label: '丢包率',
      value: `${stats.packetLoss.toFixed(3)}%`,
      color: stats.packetLoss < 0.1 ? 'text-green-400' : stats.packetLoss < 1 ? 'text-yellow-400' : 'text-red-400',
    },
  ];

  const targetBreakdown = [
    { label: '友方', color: 'bg-blue-500', count: stats.targetByIFF.friendly },
    { label: '敌方', color: 'bg-red-500', count: stats.targetByIFF.hostile },
    { label: '中立', color: 'bg-yellow-500', count: stats.targetByIFF.neutral },
    { label: '未知', color: 'bg-gray-500', count: stats.targetByIFF.unknown },
  ];

  const totalIFF = targetBreakdown.reduce((sum, item) => sum + item.count, 0);

  return (
    <div className="h-full flex flex-col bg-slate-900/95 backdrop-blur-md border-l border-cyan-500/20">
      <div className="px-4 py-3 border-b border-cyan-500/20 bg-gradient-to-l from-cyan-900/50 to-transparent">
        <div className="flex items-center gap-2">
          <Activity className="w-5 h-5 text-cyan-400" />
          <h2 className="text-cyan-400 font-bold text-sm tracking-wider">系统状态</h2>
          <div className="ml-auto flex items-center gap-2">
            <div className={`w-2 h-2 rounded-full ${connectionStatus.bgColor} animate-pulse`} />
            <span className={`text-xs ${connectionStatus.color}`}>{connectionStatus.label}</span>
          </div>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        <div className="grid grid-cols-2 gap-3">
          {statItems.map((item, index) => (
            <div
              key={index}
              className="bg-slate-800/50 border border-cyan-500/10 rounded-lg p-3"
            >
              <div className="flex items-center gap-2 mb-1">
                <span className="text-gray-500">{item.icon}</span>
                <span className="text-[10px] text-gray-400 uppercase tracking-wider">
                  {item.label}
                </span>
              </div>
              <div className={`font-mono font-bold text-sm ${item.color}`}>
                {item.value}
              </div>
            </div>
          ))}
        </div>

        <div className="bg-slate-800/50 border border-cyan-500/10 rounded-lg p-3">
          <div className="text-[10px] text-gray-400 uppercase tracking-wider mb-2">
            敌我分布
          </div>
          <div className="flex h-4 rounded-full overflow-hidden bg-slate-700">
            {targetBreakdown.map((item, index) => {
              const width = totalIFF > 0 ? (item.count / totalIFF) * 100 : 0;
              return (
                <div
                  key={index}
                  className={`h-full ${item.color} transition-all duration-500`}
                  style={{ width: `${width}%` }}
                  title={`${item.label}: ${item.count}`}
                />
              );
            })}
          </div>
          <div className="grid grid-cols-4 gap-2 mt-2 text-[10px]">
            {targetBreakdown.map((item, index) => (
              <div key={index} className="flex items-center gap-1 justify-center">
                <div className={`w-2 h-2 rounded-full ${item.color}`} />
                <span className="text-gray-400">{item.label}</span>
                <span className="text-white font-mono">{item.count}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-slate-800/50 border border-cyan-500/10 rounded-lg p-3">
          <div className="text-[10px] text-gray-400 uppercase tracking-wider mb-2">
            雷达站点
          </div>
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="text-gray-400">站点名称</span>
              <span className="text-cyan-400 font-mono">PAL-01</span>
            </div>
            <div className="flex items-center justify-between text-xs">
              <span className="text-gray-400">工作模式</span>
              <span className="text-green-400">主动扫描</span>
            </div>
            <div className="flex items-center justify-between text-xs">
              <span className="text-gray-400">扫描范围</span>
              <span className="text-cyan-400 font-mono">360° / 80km</span>
            </div>
            <div className="flex items-center justify-between text-xs">
              <span className="text-gray-400">更新频率</span>
              <span className="text-cyan-400 font-mono">10 Hz</span>
            </div>
          </div>
        </div>

        <div className="text-[10px] text-gray-600 text-center pt-2 border-t border-cyan-500/10">
          运行时间: {Math.floor(stats.uptime / 3600).toString().padStart(2, '0')}:
          {Math.floor((stats.uptime % 3600) / 60).toString().padStart(2, '0')}:
          {Math.floor(stats.uptime % 60).toString().padStart(2, '0')}
        </div>
      </div>
    </div>
  );
}

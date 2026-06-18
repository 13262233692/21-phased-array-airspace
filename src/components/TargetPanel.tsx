import { useRadarStore, getTargetColor } from '../store/useRadarStore.js';
import { TargetCartesian, TARGET_TYPE_LABELS, TrackState } from '../../shared/types.js';
import { Crosshair, Plane, AlertTriangle, Clock, Gauge, Navigation, MapPin, Eye, EyeOff } from 'lucide-react';

export default function TargetPanel() {
  const { targets, selectedTargetId, selectTarget, isConnected } = useRadarStore();
  
  const targetList = Array.from(targets.values()).sort((a, b) => {
    const distA = Math.sqrt(a.x * a.x + a.y * a.y + a.z * a.z);
    const distB = Math.sqrt(b.x * b.x + b.y * b.y + b.z * b.z);
    return distA - distB;
  });

  const selectedTarget = selectedTargetId ? targets.get(selectedTargetId) : null;

  const getDistance = (target: TargetCartesian): number => {
    return Math.sqrt(target.x * target.x + target.y * target.y + target.z * target.z);
  };

  const getIFFLabel = (iff: TargetCartesian['iff']): { label: string; color: string } => {
    const labels: Record<TargetCartesian['iff'], { label: string; color: string }> = {
      friendly: { label: '友方', color: 'text-blue-400 bg-blue-500/20 border-blue-500/50' },
      hostile: { label: '敌方', color: 'text-red-400 bg-red-500/20 border-red-500/50' },
      neutral: { label: '中立', color: 'text-yellow-400 bg-yellow-500/20 border-yellow-500/50' },
      unknown: { label: '未知', color: 'text-gray-400 bg-gray-500/20 border-gray-500/50' },
    };
    return labels[iff] || labels.unknown;
  };

  return (
    <div className="h-full flex flex-col bg-slate-900/95 backdrop-blur-md border-r border-cyan-500/20">
      <div className="px-4 py-3 border-b border-cyan-500/20 bg-gradient-to-r from-cyan-900/50 to-transparent">
        <div className="flex items-center gap-2">
          <Crosshair className="w-5 h-5 text-cyan-400" />
          <h2 className="text-cyan-400 font-bold text-sm tracking-wider">目标列表</h2>
          <span className="ml-auto text-xs text-cyan-400/60 font-mono">
            {targetList.length} / 200
          </span>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto scrollbar-thin scrollbar-thumb-cyan-500/30 scrollbar-track-transparent">
        {targetList.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full text-gray-500">
            <Plane className="w-12 h-12 mb-2 opacity-30" />
            <p className="text-sm">
              {isConnected ? '等待目标数据...' : '连接中断'}
            </p>
          </div>
        ) : (
          <div className="divide-y divide-cyan-500/10">
            {targetList.slice(0, 50).map((target) => {
              const iff = getIFFLabel(target.iff);
              const distance = getDistance(target);
              const isSelected = target.id === selectedTargetId;
              
              return (
                <div
                  key={target.id}
                  className={`px-3 py-2 cursor-pointer transition-all duration-200 hover:bg-cyan-500/10 ${
                    isSelected ? 'bg-cyan-500/20 border-l-2 border-cyan-400' : 'border-l-2 border-transparent'
                  }`}
                  onClick={() => selectTarget(target.id)}
                >
                  <div className="flex items-center justify-between mb-1">
                    <div className="flex items-center gap-2">
                      <div
                        className={`w-2 h-2 rounded-full ${target.trackState === 'coasting' ? 'animate-pulse' : ''}`}
                        style={{ backgroundColor: getTargetColor(target.iff) }}
                      />
                      <span className="text-xs font-mono text-gray-300 truncate max-w-[100px]">
                        {target.id.slice(-8)}
                      </span>
                      {target.trackState === 'coasting' && (
                        <EyeOff className="w-3 h-3 text-yellow-500 animate-pulse" />
                      )}
                    </div>
                    <span className={`text-[10px] px-1.5 py-0.5 rounded border ${iff.color}`}>
                      {iff.label}
                    </span>
                  </div>
                  
                  <div className="grid grid-cols-2 gap-1 text-[10px] font-mono text-gray-400">
                    <div className="flex items-center gap-1">
                      <MapPin className="w-3 h-3" />
                      <span>{(distance / 1000).toFixed(1)}km</span>
                    </div>
                    <div className="flex items-center gap-1">
                      <Gauge className="w-3 h-3" />
                      <span>{target.speed.toFixed(0)}m/s</span>
                    </div>
                  </div>
                  
                  <div className="mt-1 text-[10px] text-gray-500">
                    {TARGET_TYPE_LABELS[target.type]}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {selectedTarget && (
        <div className="border-t border-cyan-500/20 bg-slate-800/50">
          <div className="px-4 py-3">
            <div className="flex items-center gap-2 mb-3">
              <AlertTriangle className="w-4 h-4 text-cyan-400" />
              <h3 className="text-cyan-400 font-bold text-sm">目标详情</h3>
            </div>
            
            <div className="space-y-2 text-xs font-mono">
              <div className="flex justify-between">
                <span className="text-gray-500">目标ID:</span>
                <span className="text-cyan-300">{selectedTarget.id}</span>
              </div>
              
              <div className="flex justify-between">
                <span className="text-gray-500">类型:</span>
                <span className="text-white">{TARGET_TYPE_LABELS[selectedTarget.type]}</span>
              </div>
              
              <div className="flex justify-between">
                <span className="text-gray-500">敌我:</span>
                <span className={getIFFLabel(selectedTarget.iff).color.replace('bg-', 'text-').split(' ')[0]}>
                  {getIFFLabel(selectedTarget.iff).label}
                </span>
              </div>
              
              <div className="flex justify-between">
                <span className="text-gray-500">跟踪状态:</span>
                <span className={
                  selectedTarget.trackState === 'tracking' ? 'text-green-400' :
                  selectedTarget.trackState === 'coasting' ? 'text-yellow-400 animate-pulse' :
                  selectedTarget.trackState === 'lost' ? 'text-red-400' : 'text-gray-400'
                }>
                  {selectedTarget.trackState === 'tracking' ? '实时跟踪' :
                   selectedTarget.trackState === 'coasting' ? '盲推预估' :
                   selectedTarget.trackState === 'lost' ? '信号丢失' : '初始化'}
                </span>
              </div>
              
              <div className="border-t border-cyan-500/10 my-2 pt-2">
                <div className="text-gray-400 mb-1 flex items-center gap-1">
                  <Navigation className="w-3 h-3" /> 位置参数
                </div>
                <div className="grid grid-cols-2 gap-1">
                  <div>
                    <span className="text-gray-600">X:</span>
                    <span className="text-cyan-300 ml-1">{(selectedTarget.x / 1000).toFixed(2)}km</span>
                  </div>
                  <div>
                    <span className="text-gray-600">Y:</span>
                    <span className="text-cyan-300 ml-1">{(selectedTarget.y / 1000).toFixed(2)}km</span>
                  </div>
                  <div>
                    <span className="text-gray-600">Z:</span>
                    <span className="text-cyan-300 ml-1">{(selectedTarget.z / 1000).toFixed(2)}km</span>
                  </div>
                  <div>
                    <span className="text-gray-600">高度:</span>
                    <span className="text-green-400 ml-1">{(selectedTarget.alt / 1000).toFixed(2)}km</span>
                  </div>
                </div>
              </div>
              
              <div className="grid grid-cols-2 gap-1">
                <div className="flex justify-between">
                  <span className="text-gray-500">速度:</span>
                  <span className="text-yellow-400">{selectedTarget.speed.toFixed(1)}m/s</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-500">航向:</span>
                  <span className="text-yellow-400">{selectedTarget.heading.toFixed(1)}°</span>
                </div>
              </div>
              
              <div className="flex justify-between">
                <span className="text-gray-500">置信度:</span>
                <div className="flex items-center gap-1">
                  <div className="w-16 h-1.5 bg-gray-700 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-r from-cyan-500 to-green-500 transition-all"
                      style={{ width: `${selectedTarget.confidence * 100}%` }}
                    />
                  </div>
                  <span className="text-cyan-400">{(selectedTarget.confidence * 100).toFixed(0)}%</span>
                </div>
              </div>
              
              <div className="flex justify-between text-gray-500">
                <span className="flex items-center gap-1">
                  <Clock className="w-3 h-3" />
                  更新时间
                </span>
                <span>{new Date(selectedTarget.timestamp).toLocaleTimeString()}</span>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

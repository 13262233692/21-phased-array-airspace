import HeaderBar from '@/components/HeaderBar';
import Scene3D from '@/components/Scene3D';
import TargetPanel from '@/components/TargetPanel';
import AlertPanel from '@/components/AlertPanel';
import StatsPanel from '@/components/StatsPanel';
import { useState } from 'react';

export default function Home() {
  const [showAlerts, setShowAlerts] = useState(true);
  const [showStats, setShowStats] = useState(true);

  return (
    <div className="w-full h-full flex flex-col bg-slate-950">
      <HeaderBar />
      
      <div className="flex-1 flex overflow-hidden relative">
        <div className="w-80 flex-shrink-0 z-10">
          <TargetPanel />
        </div>
        
        <div className="flex-1 relative">
          <Scene3D />
          
          <div className="absolute bottom-4 right-4 flex gap-2 z-20">
            <button
              onClick={() => setShowAlerts(!showAlerts)}
              className={`px-3 py-1.5 text-xs rounded-lg border transition-all ${
                showAlerts
                  ? 'bg-red-500/20 border-red-500/50 text-red-400'
                  : 'bg-slate-800/50 border-slate-600/50 text-gray-400 hover:border-red-500/50 hover:text-red-400'
              }`}
            >
              {showAlerts ? '隐藏告警' : '显示告警'}
            </button>
            <button
              onClick={() => setShowStats(!showStats)}
              className={`px-3 py-1.5 text-xs rounded-lg border transition-all ${
                showStats
                  ? 'bg-cyan-500/20 border-cyan-500/50 text-cyan-400'
                  : 'bg-slate-800/50 border-slate-600/50 text-gray-400 hover:border-cyan-500/50 hover:text-cyan-400'
              }`}
            >
              {showStats ? '隐藏统计' : '显示统计'}
            </button>
          </div>
        </div>
        
        <div
          className={`flex transition-all duration-300 ease-in-out ${
            showAlerts || showStats ? 'w-80' : 'w-0'
          } overflow-hidden`}
        >
          <div className="flex h-full">
            {showAlerts && (
              <div className="w-80 flex-shrink-0">
                <AlertPanel />
              </div>
            )}
            {showStats && (
              <div className="w-80 flex-shrink-0">
                <StatsPanel />
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
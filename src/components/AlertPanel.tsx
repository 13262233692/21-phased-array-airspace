import { useRadarStore } from '../store/useRadarStore.js';
import { Alert } from '../../shared/types.js';
import { AlertTriangle, ShieldAlert, AlertCircle, Info, X } from 'lucide-react';

export default function AlertPanel() {
  const { alerts, dismissAlert } = useRadarStore();

  const getAlertIcon = (severity: Alert['severity']) => {
    switch (severity) {
      case 'critical':
        return <ShieldAlert className="w-4 h-4 text-red-500" />;
      case 'warning':
        return <AlertTriangle className="w-4 h-4 text-yellow-500" />;
      case 'info':
        return <Info className="w-4 h-4 text-blue-500" />;
      default:
        return <AlertCircle className="w-4 h-4 text-gray-500" />;
    }
  };

  const getAlertColor = (severity: Alert['severity']) => {
    switch (severity) {
      case 'critical':
        return 'border-red-500/50 bg-red-500/10 hover:bg-red-500/20';
      case 'warning':
        return 'border-yellow-500/50 bg-yellow-500/10 hover:bg-yellow-500/20';
      case 'info':
        return 'border-blue-500/50 bg-blue-500/10 hover:bg-blue-500/20';
      default:
        return 'border-gray-500/50 bg-gray-500/10 hover:bg-gray-500/20';
    }
  };

  const getAlertTextColor = (severity: Alert['severity']) => {
    switch (severity) {
      case 'critical':
        return 'text-red-400';
      case 'warning':
        return 'text-yellow-400';
      case 'info':
        return 'text-blue-400';
      default:
        return 'text-gray-400';
    }
  };

  const getAlertTypeLabel = (type: Alert['type']) => {
    const labels: Record<Alert['type'], string> = {
      incursion: '侵入',
      proximity: '近距',
      lost: '丢失',
      new: '新目标',
      speed: '超速',
      altitude: '高度',
      heading: '航向',
      ifff_change: 'IFF变更',
      system: '系统',
    };
    return labels[type] || type;
  };

  return (
    <div className="h-full flex flex-col bg-slate-900/95 backdrop-blur-md border-l border-cyan-500/20">
      <div className="px-4 py-3 border-b border-cyan-500/20 bg-gradient-to-l from-red-900/30 to-transparent">
        <div className="flex items-center gap-2">
          <AlertTriangle className="w-5 h-5 text-red-400" />
          <h2 className="text-red-400 font-bold text-sm tracking-wider">告警中心</h2>
          {alerts.length > 0 && (
            <span className="ml-auto bg-red-500 text-white text-xs px-2 py-0.5 rounded-full animate-pulse">
              {alerts.length}
            </span>
          )}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto scrollbar-thin scrollbar-thumb-red-500/30 scrollbar-track-transparent">
        {alerts.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full text-gray-500">
            <ShieldAlert className="w-12 h-12 mb-2 opacity-30" />
            <p className="text-sm">系统正常，无告警</p>
          </div>
        ) : (
          <div className="p-2 space-y-2">
            {alerts.map((alert) => (
              <div
                key={alert.id}
                className={`border rounded-lg p-3 transition-all duration-300 ${getAlertColor(alert.severity)}`}
              >
                <div className="flex items-start gap-2">
                  {getAlertIcon(alert.severity)}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between mb-1">
                      <span className={`text-xs font-bold ${getAlertTextColor(alert.severity)}`}>
                        [{getAlertTypeLabel(alert.type)}] {alert.title}
                      </span>
                      <button
                        onClick={() => dismissAlert(alert.id)}
                        className="text-gray-500 hover:text-white transition-colors"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                    <p className="text-xs text-gray-400 mb-1">{alert.message}</p>
                    {alert.targetId && (
                      <span className="text-[10px] text-cyan-400 font-mono">
                        目标: {alert.targetId.slice(-8)}
                      </span>
                    )}
                    <div className="text-[10px] text-gray-500 mt-1">
                      {new Date(alert.timestamp).toLocaleTimeString()}
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

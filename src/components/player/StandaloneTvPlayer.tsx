import React, { useState, useEffect, useRef } from 'react';
import { useSignage } from '../../context/SignageContext';
import { ZoneRenderer } from './ZoneRenderer';
import { AlertTriangle, Maximize, Minimize, Tv, Film } from 'lucide-react';

interface StandaloneTvPlayerProps {
  screenId: string;
}

export const StandaloneTvPlayer: React.FC<StandaloneTvPlayerProps> = ({ screenId }) => {
  const { screens, layouts, assets } = useSignage();

  const screen = screens.find(s => s.id === screenId);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [now, setNow] = useState(new Date());
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [justSynced, setJustSynced] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const clips = screen?.playlistClips || [];
  const hasPlaylist = (screen?.playbackMode === 'playlist' || clips.length > 0) && clips.length > 0;
  const loopPlaylist = screen?.loopPlaylist !== false;

  // Live clock for overlay
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  // Flash a subtle "Synced" indicator whenever screen config updates from Admin
  const screenSignature = screen ? JSON.stringify({
    clips: screen.playlistClips,
    loop: screen.loopPlaylist,
    overlay: screen.overlay,
    layout: screen.assignedLayoutId,
    mode: screen.playbackMode,
    alert: screen.emergencyAlertActive,
    alertMsg: screen.emergencyAlertMessage
  }) : '';

  const isFirstRender = useRef(true);
  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }
    setJustSynced(true);
    const t = setTimeout(() => setJustSynced(false), 2500);
    return () => clearTimeout(t);
  }, [screenSignature]);

  // Keep currentIndex in bounds if clips are removed
  useEffect(() => {
    if (currentIndex >= clips.length && clips.length > 0) {
      setCurrentIndex(0);
    }
  }, [clips.length, currentIndex]);

  // Advance playlist clips based on each clip's timer (durationSec)
  useEffect(() => {
    if (!hasPlaylist || clips.length === 0) return;
    if (clips.length === 1 && !loopPlaylist) return;

    const currentClip = clips[currentIndex % clips.length];
    const durationMs = Math.max(1, Number(currentClip?.durationSec) || 10) * 1000;

    const timer = setTimeout(() => {
      setCurrentIndex(prev => {
        const next = prev + 1;
        if (next >= clips.length) {
          return loopPlaylist ? 0 : prev;
        }
        return next;
      });
    }, durationMs);

    return () => clearTimeout(timer);
  }, [hasPlaylist, clips, currentIndex, loopPlaylist]);

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      containerRef.current?.requestFullscreen().then(() => setIsFullscreen(true)).catch(() => {});
    } else {
      document.exitFullscreen().then(() => setIsFullscreen(false)).catch(() => {});
    }
  };

  if (!screen) {
    return (
      <div className="min-h-screen bg-slate-950 text-white flex flex-col items-center justify-center p-6 text-center">
        <Tv className="w-14 h-14 text-slate-600 mb-4" />
        <h1 className="text-2xl font-bold mb-2">TV Display Not Found</h1>
        <p className="text-sm text-slate-400 max-w-md">
          No TV registered with ID <span className="font-mono text-blue-400">{screenId}</span>. Check the permanent link in your Admin Panel.
        </p>
      </div>
    );
  }

  const activeLayout = layouts.find(l => l.id === screen.assignedLayoutId) || layouts[0];
  const activeClip = hasPlaylist ? clips[currentIndex % clips.length] : null;
  const activeAsset = activeClip ? assets.find(a => a.id === activeClip.assetId) : null;
  const overlay = screen.overlay;

  return (
    <div
      ref={containerRef}
      className="relative w-screen h-screen bg-black overflow-hidden select-none group"
      style={{ filter: `brightness(${Math.max(20, screen.brightness ?? 100)}%)` }}
    >
      {/* Emergency Alert Overlay */}
      {screen.emergencyAlertActive && (
        <div className="absolute inset-0 z-50 bg-rose-700/95 flex flex-col items-center justify-center p-8 text-center text-white animate-pulse">
          <AlertTriangle className="w-20 h-20 text-white mb-4" />
          <span className="px-4 py-1.5 rounded-full bg-white text-rose-700 text-xs font-black tracking-widest uppercase mb-3">
            Emergency Broadcast
          </span>
          <h2 className="text-3xl sm:text-5xl font-black tracking-tight max-w-3xl">
            {screen.emergencyAlertMessage || 'EMERGENCY ALERT'}
          </h2>
        </div>
      )}

      {/* Main Content: Playlist Mode vs Layout Mode */}
      {hasPlaylist ? (
        <div className="w-full h-full bg-black flex items-center justify-center">
          {activeAsset ? (
            activeAsset.type === 'video' ? (
              <video
                key={`${activeClip?.id}-${activeAsset.id}-${currentIndex}`}
                src={activeAsset.url}
                autoPlay
                muted={screen.volume === 0}
                loop={clips.length === 1 && loopPlaylist}
                playsInline
                className="w-full h-full object-cover"
              />
            ) : (
              <img
                key={`${activeClip?.id}-${activeAsset.id}-${currentIndex}`}
                src={activeAsset.url}
                alt={activeAsset.name}
                className="w-full h-full object-cover"
              />
            )
          ) : (
            <div className="text-center text-slate-500">
              <Film className="w-16 h-16 mx-auto mb-3 opacity-50" />
              <p className="text-lg font-semibold">Waiting for media clips...</p>
            </div>
          )}
        </div>
      ) : (
        <div
          className="relative w-full h-full overflow-hidden"
          style={{ backgroundColor: activeLayout?.backgroundColor || '#0f172a' }}
        >
          {activeLayout?.zones
            .slice()
            .sort((a, b) => a.zIndex - b.zIndex)
            .map(zone => (
              <div
                key={zone.id}
                style={{
                  position: 'absolute',
                  left: `${zone.x}%`,
                  top: `${zone.y}%`,
                  width: `${zone.width}%`,
                  height: `${zone.height}%`,
                  zIndex: zone.zIndex
                }}
                className="overflow-hidden"
              >
                <ZoneRenderer zone={zone} assets={assets} />
              </div>
            ))}
        </div>
      )}

      {/* Custom TV Overlay Bar */}
      {overlay?.enabled && (
        <div
          className={`absolute left-0 right-0 z-30 px-6 py-3 flex items-center justify-between gap-4 backdrop-blur-md shadow-lg ${
            overlay.position === 'top' ? 'top-0' : 'bottom-0'
          }`}
          style={{
            backgroundColor: overlay.backgroundColor || 'rgba(15, 23, 42, 0.9)',
            color: overlay.textColor || '#ffffff'
          }}
        >
          <div className="flex-1 overflow-hidden">
            <div className="whitespace-nowrap font-bold text-base sm:text-xl tracking-wide animate-marquee">
              {overlay.text || '⚡ LIVE DIGITAL SIGNAGE'}
            </div>
          </div>
          {overlay.showClock && (
            <div className="shrink-0 font-mono font-extrabold text-sm sm:text-lg px-3 py-1 rounded bg-black/25">
              {now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
            </div>
          )}
        </div>
      )}

      {/* Subtle Live Sync Badge (briefly shown when Admin saves changes) */}
      {justSynced && (
        <div className="absolute top-4 left-4 z-40 px-3 py-1.5 rounded-full bg-emerald-600/90 text-white text-xs font-bold flex items-center gap-2 shadow-lg">
          <span className="w-2 h-2 rounded-full bg-white animate-ping" />
          <span>Updated Live from Admin</span>
        </div>
      )}

      {/* Hover-only Fullscreen & Info Controls */}
      <div className="absolute top-4 right-4 z-40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center gap-2">
        <span className="px-2.5 py-1 rounded-lg bg-black/70 text-white/90 text-xs font-semibold backdrop-blur-sm">
          {screen.name} {hasPlaylist ? `• Clip ${(currentIndex % clips.length) + 1}/${clips.length}` : ''}
        </span>
        <button
          onClick={toggleFullscreen}
          className="p-2 rounded-lg bg-black/70 hover:bg-black text-white backdrop-blur-sm"
          title="Toggle Fullscreen"
        >
          {isFullscreen ? <Minimize className="w-4 h-4" /> : <Maximize className="w-4 h-4" />}
        </button>
      </div>
    </div>
  );
};

import React, { useState, useEffect } from 'react';
import { useSignage } from '../../context/SignageContext';
import { DeviceScreen, TvClipItem, TvOverlayConfig } from '../../types/signage';
import {
  X,
  RotateCw,
  RefreshCw,
  Volume2,
  Sun,
  MapPin,
  Trash2,
  ExternalLink,
  Layers,
  Copy,
  Tv,
  Plus,
  ArrowUp,
  ArrowDown,
  Film,
  Image as ImageIcon,
  Clock,
  Repeat,
  Save,
  Type,
  UploadCloud,
  Loader2
} from 'lucide-react';
import { getStatusBadge } from '../../utils/helpers';
import { uploadFileToS3 } from '../../utils/s3Upload';
import { mediaAccept } from '../../utils/uploadPolicy';

interface ScreenDetailsDrawerProps {
  screen: DeviceScreen | null;
  onClose: () => void;
  onOpenPlayer: (screen: DeviceScreen) => void;
}

const DEFAULT_OVERLAY: TvOverlayConfig = {
  enabled: false,
  text: '⚡ LIVE DIGITAL SIGNAGE BROADCAST',
  position: 'bottom',
  backgroundColor: '#0f172a',
  textColor: '#ffffff',
  showClock: true
};

export const ScreenDetailsDrawer: React.FC<ScreenDetailsDrawerProps> = ({
  screen,
  onClose,
  onOpenPlayer
}) => {
  const {
    updateScreen,
    rebootScreen,
    syncScreen,
    deleteScreen,
    layouts,
    assets,
    addAsset,
    showToast,
    isCloud,
    requestPairCode
  } = useSignage();

  const [volume, setVolume] = useState(80);
  const [brightness, setBrightness] = useState(90);
  const [assignedLayoutId, setAssignedLayoutId] = useState('');
  const [playbackMode, setPlaybackMode] = useState<'playlist' | 'layout'>('playlist');
  const [clips, setClips] = useState<TvClipItem[]>([]);
  const [loopPlaylist, setLoopPlaylist] = useState(true);
  const [overlay, setOverlay] = useState<TvOverlayConfig>(DEFAULT_OVERLAY);

  // Quick-add clip state
  const [selectedAssetId, setSelectedAssetId] = useState('');
  const [newClipDuration, setNewClipDuration] = useState(10);
  const [showQuickUpload, setShowQuickUpload] = useState(false);
  const [quickName, setQuickName] = useState('');
  const [quickType, setQuickType] = useState<'video' | 'image'>('video');
  const [quickUrl, setQuickUrl] = useState('');
  const [isQuickUploading, setIsQuickUploading] = useState(false);
  const [pairing, setPairing] = useState(false);
  const [code, setCode] = useState<{ screenId: string; value: string }>();

  useEffect(() => {
    if (!screen) return;
    setVolume(screen.volume);
    setBrightness(screen.brightness);
    setAssignedLayoutId(screen.assignedLayoutId);
    setPlaybackMode(screen.playbackMode || (screen.playlistClips?.length ? 'playlist' : 'layout'));
    setClips(screen.playlistClips || []);
    setLoopPlaylist(screen.loopPlaylist !== false);
    setOverlay(screen.overlay || DEFAULT_OVERLAY);
    if (!selectedAssetId && assets.length > 0) {
      setSelectedAssetId(assets[0].id);
    }
  }, [screen?.id]);

  if (!screen) return null;

  const badge = getStatusBadge(screen.status);
  const currentLayout = layouts.find(l => l.id === assignedLayoutId);
  const permanentUrl = `${window.location.origin}/tv/${screen.id}`;

  const handleCopyPermanentUrl = async () => {
    try {
      await navigator.clipboard.writeText(permanentUrl);
      showToast('Permanent TV Link Copied', permanentUrl, 'success');
    } catch {
      showToast('Could not copy the link', 'Select and copy the TV URL from the panel.', 'warning');
    }
  };

  const handlePairCode = async () => {
    setPairing(true);
    try {
      const result = await requestPairCode(screen.id);
      setCode({ screenId: screen.id, value: result.code });
    } catch (error) {
      showToast('Could not generate a code', error instanceof Error ? error.message : 'Try again.', 'error');
    } finally {
      setPairing(false);
    }
  };

  const handleAddClipFromVault = () => {
    const asset = assets.find(a => a.id === selectedAssetId) || assets[0];
    if (!asset) return;
    const newItem: TvClipItem = {
      id: `clip-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      assetId: asset.id,
      durationSec: Math.max(1, Number(newClipDuration) || asset.durationSec || 10)
    };
    setClips(prev => [...prev, newItem]);
    setPlaybackMode('playlist');
  };

  const handleQuickS3File = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsQuickUploading(true);
    try {
      const { publicUrl, thumbnailUrl } = await uploadFileToS3(file, 'tv-clips');
      const isVideo = file.type.startsWith('video/');
      const created = addAsset({
        name: file.name.replace(/\.[^/.]+$/, ''),
        type: isVideo ? 'video' : 'image',
        category: 'Promotions',
        url: publicUrl,
        thumbnailUrl: isVideo
          ? 'https://images.unsplash.com/photo-1555421689-491a97ff2040?auto=format&fit=crop&w=600&q=80'
          : (thumbnailUrl || publicUrl),
        sizeBytes: file.size,
        dimensions: '1920x1080',
        durationSec: Math.max(1, Number(newClipDuration) || 10),
        tags: ['Cloud upload']
      });
      setClips(prev => [
        ...prev,
        {
          id: `clip-${Date.now()}`,
          assetId: created.id,
          durationSec: Math.max(1, Number(newClipDuration) || 10)
        }
      ]);
      setPlaybackMode('playlist');
      setShowQuickUpload(false);
    } catch (err: any) {
      showToast('S3 Upload Failed', err?.message || 'Could not upload file to S3.', 'error');
    } finally {
      setIsQuickUploading(false);
      e.target.value = '';
    }
  };

  const handleQuickUploadAndAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickName.trim() || !quickUrl.trim()) return;
    const created = addAsset({
      name: quickName.trim(),
      type: quickType,
      category: 'Promotions',
      url: quickUrl.trim(),
      thumbnailUrl: quickType === 'image' ? quickUrl.trim() : 'https://images.unsplash.com/photo-1555421689-491a97ff2040?auto=format&fit=crop&w=600&q=80',
      sizeBytes: quickType === 'video' ? 25000000 : 2000000,
      dimensions: '1920x1080',
      durationSec: Math.max(1, Number(newClipDuration) || 10),
      tags: ['TV Upload']
    });
    setClips(prev => [
      ...prev,
      {
        id: `clip-${Date.now()}`,
        assetId: created.id,
        durationSec: Math.max(1, Number(newClipDuration) || 10)
      }
    ]);
    setPlaybackMode('playlist');
    setQuickName('');
    setQuickUrl('');
    setShowQuickUpload(false);
  };

  const handleUpdateClipDuration = (clipId: string, durationSec: number) => {
    setClips(prev =>
      prev.map(c => (c.id === clipId ? { ...c, durationSec: Math.max(1, durationSec) } : c))
    );
  };

  const handleMoveClip = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= clips.length) return;
    const next = [...clips];
    [next[index], next[target]] = [next[target], next[index]];
    setClips(next);
  };

  const handleRemoveClip = (clipId: string) => {
    setClips(prev => prev.filter(c => c.id !== clipId));
  };

  const handleSaveAndPushToTv = () => {
    updateScreen(screen.id, {
      volume,
      brightness,
      assignedLayoutId,
      playbackMode,
      playlistClips: clips,
      loopPlaylist,
      overlay
    });
  };

  return (
    <div className="fixed inset-0 z-50 overflow-hidden bg-slate-900/30 backdrop-blur-xs animate-in fade-in duration-150">
      <div className="fixed inset-0" onClick={onClose} />

      <div className="fixed inset-y-0 right-0 max-w-full flex pl-6 sm:pl-10">
        <div className="w-screen max-w-lg bg-white border-l border-slate-200 p-5 sm:p-6 flex flex-col justify-between shadow-2xl overflow-y-auto z-10">
          <div className="space-y-4">
            {/* Header */}
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-xs font-bold border ${badge.badgeClass}`}>
                  <span className={`w-1.5 h-1.5 rounded-full ${badge.dotClass}`} />
                  {badge.label}
                </span>
                <span className="font-mono text-xs text-slate-500 bg-slate-100 px-2 py-0.5 rounded">
                  ID: {screen.id}
                </span>
              </div>

              <button
                onClick={onClose}
                aria-label="Close TV settings"
                className="p-1 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-100 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Title */}
            <div>
              <h2 className="text-base font-bold text-slate-900">{screen.name}</h2>
              <div className="flex items-center gap-2 text-xs text-slate-500 mt-0.5">
                <MapPin className="w-3.5 h-3.5 text-slate-400" />
                <span>{screen.location}</span>
                <span>•</span>
                <span>{screen.group}</span>
              </div>
            </div>

            {/* Permanent TV Link Box */}
            <div className="p-3.5 rounded-xl bg-blue-50 border border-blue-200 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-blue-800 flex items-center gap-1.5">
                  <Tv className="w-3.5 h-3.5" />
                  Permanent TV URL (Never Changes)
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleCopyPermanentUrl}
                    className="flex items-center gap-1 px-2 py-1 rounded bg-white hover:bg-blue-100 text-blue-700 text-[11px] font-semibold border border-blue-200"
                  >
                    <Copy className="w-3 h-3" />
                    <span>Copy</span>
                  </button>
                  <a
                    href={`/tv/${screen.id}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-1 px-2.5 py-1 rounded bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-bold"
                  >
                    <ExternalLink className="w-3 h-3" />
                    <span>Open Live TV</span>
                  </a>
                </div>
              </div>
              <div className="px-2.5 py-1.5 rounded bg-white border border-blue-100 font-mono text-[11px] text-slate-800 truncate">
                {permanentUrl}
              </div>
              {isCloud && (
                <div className="space-y-1">
                  <button type="button" onClick={handlePairCode} disabled={pairing} className="rounded border border-blue-200 bg-white px-2 py-1 text-xs font-bold text-blue-800 disabled:opacity-50">
                    {pairing ? 'Generating…' : 'Generate pairing code'}
                  </button>
                  {code?.screenId === screen.id && <p role="status" className="text-xs text-blue-900">
                    Enter <strong className="font-mono">{code.value}</strong> on the TV within 10 minutes.
                  </p>}
                </div>
              )}
            </div>

            {/* Playback Mode Switcher */}
            <div className="flex items-center p-1 rounded-xl bg-slate-100 border border-slate-200">
              <button
                type="button"
                onClick={() => setPlaybackMode('playlist')}
                className={`flex-1 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                  playbackMode === 'playlist' ? 'bg-white text-blue-700 shadow-xs' : 'text-slate-600'
                }`}
              >
                Ad Clips & Loop Mode
              </button>
              <button
                type="button"
                onClick={() => setPlaybackMode('layout')}
                className={`flex-1 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                  playbackMode === 'layout' ? 'bg-white text-blue-700 shadow-xs' : 'text-slate-600'
                }`}
              >
                Multi-Zone Layout Mode
              </button>
            </div>

            {playbackMode === 'playlist' ? (
              /* Playlist Clips & Timers Section */
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                    <Film className="w-3.5 h-3.5 text-blue-600" />
                    TV Clips & Timers ({clips.length})
                  </span>
                  <label className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={loopPlaylist}
                      onChange={e => setLoopPlaylist(e.target.checked)}
                      className="accent-blue-600 rounded"
                    />
                    <Repeat className="w-3 h-3 text-blue-600" />
                    <span>Loop Ads</span>
                  </label>
                </div>

                {/* Add Clip from Media Library */}
                <div className="flex items-center gap-1.5">
                  <select
                    value={selectedAssetId}
                    onChange={e => setSelectedAssetId(e.target.value)}
                    className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                  >
                    {assets.map(a => (
                      <option key={a.id} value={a.id}>
                        [{a.type.toUpperCase()}] {a.name}
                      </option>
                    ))}
                  </select>
                  <div className="flex items-center gap-1 shrink-0">
                    <input
                      type="number"
                      min={1}
                      max={3600}
                      value={newClipDuration}
                      onChange={e => setNewClipDuration(Number(e.target.value))}
                      className="w-14 px-2 py-1.5 rounded-lg bg-white border border-slate-200 text-xs text-slate-900 text-center"
                      title="Duration in seconds"
                    />
                    <span className="text-[11px] text-slate-500">sec</span>
                  </div>
                  <button
                    type="button"
                    onClick={handleAddClipFromVault}
                    className="px-2.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold flex items-center gap-1 shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add</span>
                  </button>
                </div>

                {/* Quick Upload New Video/Image URL */}
                <div>
                  <button
                    type="button"
                    onClick={() => setShowQuickUpload(!showQuickUpload)}
                    className="text-[11px] font-semibold text-blue-600 hover:text-blue-700"
                  >
                    {showQuickUpload ? '− Hide quick URL upload' : '+ Upload new video/image URL'}
                  </button>

                  {showQuickUpload && (
                    <div className="mt-2 p-2.5 rounded-lg bg-white border border-slate-200 space-y-2">
                      <label className="flex items-center justify-center gap-2 p-2 rounded-lg border border-dashed border-blue-300 bg-blue-50/60 hover:bg-blue-50 cursor-pointer text-xs font-semibold text-blue-700">
                        <input
                          type="file"
                          accept={mediaAccept}
                          onChange={handleQuickS3File}
                          disabled={isQuickUploading}
                          className="hidden"
                        />
                        {isQuickUploading ? (
                          <>
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            <span>Uploading to S3...</span>
                          </>
                        ) : (
                          <>
                            <UploadCloud className="w-3.5 h-3.5" />
                          <span>Upload image or MP4 (up to 50 MB)</span>
                          </>
                        )}
                      </label>

                      <form onSubmit={handleQuickUploadAndAdd} className="space-y-2 pt-1 border-t border-slate-100">
                        <div className="grid grid-cols-3 gap-2">
                          <input
                            type="text"
                            required
                            value={quickName}
                            onChange={e => setQuickName(e.target.value)}
                            placeholder="Or paste URL name"
                            className="col-span-2 px-2 py-1 rounded border border-slate-200 text-xs"
                          />
                          <select
                            value={quickType}
                            onChange={e => setQuickType(e.target.value as 'video' | 'image')}
                            className="px-2 py-1 rounded border border-slate-200 text-xs"
                          >
                            <option value="video">Video</option>
                            <option value="image">Image</option>
                          </select>
                        </div>
                        <div className="flex gap-2">
                          <input
                            type="url"
                            required
                            value={quickUrl}
                            onChange={e => setQuickUrl(e.target.value)}
                            placeholder="https://... (mp4 or image URL)"
                            className="flex-1 px-2 py-1 rounded border border-slate-200 text-xs"
                          />
                          <button
                            type="submit"
                            className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold"
                          >
                            Add URL
                          </button>
                        </div>
                      </form>
                    </div>
                  )}
                </div>

                {/* Active Clips List */}
                {clips.length === 0 ? (
                  <div className="p-3 rounded-lg bg-white border border-dashed border-slate-300 text-center text-[11px] text-slate-500">
                    Add clips above, then select <strong>Save TV settings</strong>.
                  </div>
                ) : (
                  <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                    {clips.map((clip, idx) => {
                      const asset = assets.find(a => a.id === clip.assetId);
                      return (
                        <div
                          key={clip.id}
                          className="p-2 rounded-lg bg-white border border-slate-200 flex items-center justify-between gap-2 text-xs"
                        >
                          <div className="flex items-center gap-2 min-w-0 flex-1">
                            <span className="text-[10px] font-bold text-slate-400 w-4">{idx + 1}.</span>
                            {asset?.type === 'video' ? (
                              <Film className="w-3.5 h-3.5 text-purple-600 shrink-0" />
                            ) : (
                              <ImageIcon className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                            )}
                            <span className="font-semibold text-slate-800 truncate">
                              {asset?.name || clip.assetId}
                            </span>
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            <Clock className="w-3 h-3 text-slate-400" />
                            <input
                              type="number"
                              min={1}
                              max={3600}
                              value={clip.durationSec}
                              onChange={e => handleUpdateClipDuration(clip.id, Number(e.target.value))}
                              className="w-12 px-1.5 py-0.5 rounded border border-slate-200 text-center font-mono text-[11px]"
                            />
                            <span className="text-[10px] text-slate-400">s</span>

                            <button
                              type="button"
                              onClick={() => handleMoveClip(idx, -1)}
                              disabled={idx === 0}
                              className="p-1 text-slate-400 hover:text-slate-700 disabled:opacity-30"
                              title="Move Up"
                            >
                              <ArrowUp className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleMoveClip(idx, 1)}
                              disabled={idx === clips.length - 1}
                              className="p-1 text-slate-400 hover:text-slate-700 disabled:opacity-30"
                              title="Move Down"
                            >
                              <ArrowDown className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRemoveClip(clip.id)}
                              className="p-1 text-rose-500 hover:text-rose-700"
                              title="Remove Clip"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            ) : (
              /* Assigned Layout Selector */
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                <label className="block text-xs font-semibold text-slate-700 mb-1.5 flex items-center gap-1">
                  <Layers className="w-3.5 h-3.5 text-blue-600" />
                  Assigned Multi-Zone Layout ({currentLayout?.name || 'Default'})
                </label>
                <select
                  value={assignedLayoutId}
                  onChange={e => setAssignedLayoutId(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-white border border-slate-200 text-slate-900 text-xs focus:border-blue-600 focus:outline-none"
                >
                  {layouts.map(l => (
                    <option key={l.id} value={l.id}>{l.name}</option>
                  ))}
                </select>
              </div>
            )}

            {/* Overlay Settings */}
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                  <Type className="w-3.5 h-3.5 text-blue-600" />
                  TV Overlay / Ticker
                </span>
                <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={overlay.enabled}
                    onChange={e => setOverlay(prev => ({ ...prev, enabled: e.target.checked }))}
                    className="accent-blue-600 rounded"
                  />
                  <span>Enable</span>
                </label>
              </div>

              {overlay.enabled && (
                <div className="space-y-2 pt-1">
                  <input
                    type="text"
                    value={overlay.text}
                    onChange={e => setOverlay(prev => ({ ...prev, text: e.target.value }))}
                    placeholder="Overlay banner / scrolling ticker text..."
                    className="w-full px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <select
                      value={overlay.position}
                      onChange={e => setOverlay(prev => ({ ...prev, position: e.target.value as 'top' | 'bottom' }))}
                      className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-xs"
                    >
                      <option value="bottom">Bottom Bar</option>
                      <option value="top">Top Bar</option>
                    </select>
                    <label className="flex items-center gap-1.5 text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={overlay.showClock !== false}
                        onChange={e => setOverlay(prev => ({ ...prev, showClock: e.target.checked }))}
                        className="accent-blue-600 rounded"
                      />
                      <span>Show Live Clock</span>
                    </label>
                  </div>
                </div>
              )}
            </div>

            {/* Volume & Brightness */}
            <div className="space-y-3 p-3.5 rounded-xl bg-slate-50 border border-slate-200">
              <div>
                <div className="flex justify-between text-xs text-slate-600 mb-1">
                  <span className="flex items-center gap-1"><Volume2 className="w-3.5 h-3.5" /> Volume</span>
                  <span className="font-bold text-slate-900">{volume}%</span>
                </div>
                <input
                  type="range"
                  min="0"
                  max="100"
                  value={volume}
                  onChange={e => setVolume(Number(e.target.value))}
                  className="w-full accent-blue-600 h-1.5 bg-slate-200 rounded-lg cursor-pointer"
                />
              </div>

              <div>
                <div className="flex justify-between text-xs text-slate-600 mb-1">
                  <span className="flex items-center gap-1"><Sun className="w-3.5 h-3.5" /> Brightness</span>
                  <span className="font-bold text-slate-900">{brightness}%</span>
                </div>
                <input
                  type="range"
                  min="10"
                  max="100"
                  value={brightness}
                  onChange={e => setBrightness(Number(e.target.value))}
                  className="w-full accent-blue-600 h-1.5 bg-slate-200 rounded-lg cursor-pointer"
                />
              </div>
            </div>
          </div>

          {/* Bottom Actions */}
          <div className="pt-4 mt-4 border-t border-slate-100 space-y-2">
            <button
              type="button"
              onClick={handleSaveAndPushToTv}
              className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-sm transition-colors"
            >
              <Save className="w-4 h-4" />
              <span>Save TV settings</span>
            </button>

            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => onOpenPlayer(screen)}
                className="flex items-center justify-center gap-1 py-2 px-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold"
              >
                <Tv className="w-3.5 h-3.5 text-emerald-600" />
                <span>Preview</span>
              </button>

              <button
                type="button"
                onClick={() => syncScreen(screen.id)}
                className="flex items-center justify-center gap-1 py-2 px-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold"
              >
                <RefreshCw className="w-3.5 h-3.5 text-blue-600" />
                <span>Sync</span>
              </button>

              <button
                type="button"
                onClick={() => rebootScreen(screen.id)}
                className="flex items-center justify-center gap-1 py-2 px-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold"
              >
                <RotateCw className="w-3.5 h-3.5 text-amber-600" />
                <span>{isCloud ? 'Restart player' : 'Reboot'}</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                if (confirm(`Remove ${screen.name}?`)) {
                  deleteScreen(screen.id);
                  onClose();
                }
              }}
              className="w-full flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-lg text-rose-600 hover:bg-rose-50 text-xs font-semibold transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Remove TV</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

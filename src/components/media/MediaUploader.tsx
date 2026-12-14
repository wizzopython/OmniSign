import React, { useState, useRef } from 'react';
import { useSignage } from '../../context/SignageContext';
import { Modal } from '../common/Modal';
import { 
  UploadCloud, 
  Sparkles, 
  Check, 
  Loader2,
  FileCheck2
} from 'lucide-react';
import { AssetType } from '../../types/signage';
import { uploadFileToS3 } from '../../utils/s3Upload';
import { mediaAccept, uploadValidationError } from '../../utils/uploadPolicy';

interface MediaUploaderProps {
  isOpen: boolean;
  onClose: () => void;
}

export const MediaUploader: React.FC<MediaUploaderProps> = ({ isOpen, onClose }) => {
  const { addAsset, showToast } = useSignage();

  const [name, setName] = useState('');
  const [type, setType] = useState<AssetType>('image');
  const [category, setCategory] = useState<'Promotions' | 'Information' | 'Menu Boards' | 'Live Streams' | 'Widgets' | 'Corporate'>('Promotions');
  const [url, setUrl] = useState('');
  const [dimensions, setDimensions] = useState('1920x1080');
  const [durationSec, setDurationSec] = useState(15);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const samplePresets = [
    {
      name: 'Summer Fashion Promo 4K',
      type: 'video' as AssetType,
      url: 'https://assets.mixkit.co/videos/preview/mixkit-models-in-a-fashion-show-42861-large.mp4',
      thumbnail: 'https://images.unsplash.com/photo-1490481651871-ab68de25d43d?auto=format&fit=crop&w=600&q=80',
      category: 'Promotions' as const,
      dimensions: '3840x2160 (4K)',
      duration: 30
    },
    {
      name: 'Artisan Cafe & Bakery Board',
      type: 'menu' as AssetType,
      url: 'https://images.unsplash.com/photo-1501339847302-ac426a4a7cbb?auto=format&fit=crop&w=1200&q=80',
      thumbnail: 'https://images.unsplash.com/photo-1501339847302-ac426a4a7cbb?auto=format&fit=crop&w=600&q=80',
      category: 'Menu Boards' as const,
      dimensions: '1920x1080',
      duration: 15
    }
  ];

  const handleApplyPreset = (preset: typeof samplePresets[0]) => {
    setName(preset.name);
    setType(preset.type);
    setUrl(preset.url);
    setCategory(preset.category);
    setDimensions(preset.dimensions);
    setDurationSec(preset.duration);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const error = uploadValidationError(file.type, file.size);
    if (error) {
      showToast('Invalid media file', error, 'warning');
      e.target.value = '';
      setSelectedFile(null);
      return;
    }
    setSelectedFile(file);
    if (!name.trim()) {
      setName(file.name.replace(/\.[^/.]+$/, ''));
    }
    if (file.type.startsWith('video/')) {
      setType('video');
    } else if (file.type.startsWith('image/')) {
      setType('image');
    }
  };

  const handleUploadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;

    setIsUploading(true);

    try {
      let finalUrl = url.trim();
      let finalThumb = '';
      let fileSize = type === 'video' ? 38500000 : 2400000;

      if (selectedFile) {
        const s3Result = await uploadFileToS3(selectedFile, 'media');
        finalUrl = s3Result.publicUrl;
        finalThumb = s3Result.thumbnailUrl || '';
        fileSize = selectedFile.size;
      }

      const fallbackThumb = 'https://images.unsplash.com/photo-1555421689-491a97ff2040?auto=format&fit=crop&w=600&q=80';
      const resolvedUrl = finalUrl || fallbackThumb;

      addAsset({
        name: name.trim(),
        type,
        category,
        url: resolvedUrl,
        thumbnailUrl: type === 'video' ? fallbackThumb : (finalThumb || resolvedUrl),
        sizeBytes: fileSize,
        dimensions,
        durationSec: Number(durationSec) || 10,
        tags: [selectedFile ? 'Cloud upload' : 'Linked media', 'Active']
      });

      setName('');
      setUrl('');
      setSelectedFile(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
      onClose();
    } catch (err: any) {
      showToast('S3 Upload Failed', err?.message || 'Could not upload file to S3.', 'error');
    } finally {
      setIsUploading(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Upload Media Asset"
      subtitle="Upload 4K video clips, graphic posters, or dynamic menu templates"
      maxWidth="xl"
    >
      <form onSubmit={handleUploadSubmit} className="space-y-4">
        {/* S3 File Drop / Picker */}
        <div
          onClick={() => fileInputRef.current?.click()}
          className="p-4 rounded-xl border-2 border-dashed border-blue-200 bg-blue-50/50 hover:bg-blue-50 cursor-pointer transition-colors flex flex-col items-center justify-center text-center"
        >
          <input
            ref={fileInputRef}
            type="file"
            accept={mediaAccept}
            onChange={handleFileChange}
            className="hidden"
          />
          {selectedFile ? (
            <div className="flex items-center gap-2 text-xs font-semibold text-emerald-700">
              <FileCheck2 className="w-5 h-5 text-emerald-600" />
          <span>{selectedFile.name} ({(selectedFile.size / 1_000_000).toFixed(2)} MB)</span>
            </div>
          ) : (
            <>
              <UploadCloud className="w-7 h-7 text-blue-600 mb-1" />
              <span className="text-xs font-bold text-slate-800">Choose an image or video</span>
              <span className="text-[11px] text-slate-500 mt-0.5">JPG, PNG, WebP or MP4 (up to 50 MB)</span>
            </>
          )}
        </div>

        {/* Presets */}
        <div>
          <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block mb-1.5 flex items-center gap-1">
            <Sparkles className="w-3.5 h-3.5 text-blue-600" /> Stock Blueprints
          </span>
          <div className="grid grid-cols-2 gap-2">
            {samplePresets.map((p, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => handleApplyPreset(p)}
                className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 hover:border-blue-500 text-left transition-colors"
              >
                <span className="text-[10px] font-bold uppercase text-blue-600 block">{p.type}</span>
                <span className="text-xs font-semibold text-slate-900 line-clamp-1">{p.name}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Form Fields */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Asset Name *
            </label>
            <input
              type="text"
              required
              value={name}
              onChange={e => setName(e.target.value)}
              placeholder="e.g. Summer Promo 4K"
              className="w-full px-3 py-2 rounded-lg bg-white border border-slate-200 text-slate-900 text-xs focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Category
            </label>
            <select
              value={category}
              onChange={e => setCategory(e.target.value as any)}
              className="w-full px-3 py-2 rounded-lg bg-white border border-slate-200 text-slate-900 text-xs focus:border-blue-600 focus:outline-none"
            >
              <option value="Promotions">Promotions</option>
              <option value="Menu Boards">Menu Boards</option>
              <option value="Corporate">Corporate</option>
              <option value="Information">Information</option>
              <option value="Widgets">Widgets</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Asset Type
            </label>
            <select
              value={type}
              onChange={e => setType(e.target.value as any)}
              className="w-full px-3 py-2 rounded-lg bg-white border border-slate-200 text-slate-900 text-xs focus:border-blue-600 focus:outline-none"
            >
              <option value="image">Image (PNG / JPG)</option>
              <option value="video">Video (MP4 / 4K)</option>
              <option value="menu">Digital Menu Board</option>
              <option value="widget">Interactive Widget</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Source URL
            </label>
            <input
              type="url"
              value={url}
              onChange={e => setUrl(e.target.value)}
              placeholder="https://..."
              className="w-full px-3 py-2 rounded-lg bg-white border border-slate-200 text-slate-900 text-xs focus:border-blue-600 focus:outline-none"
            />
          </div>
        </div>

        {/* Buttons */}
        <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={isUploading}
            className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold transition-colors disabled:opacity-50"
          >
            {isUploading ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Uploading...</span>
              </>
            ) : (
              <>
                <Check className="w-3.5 h-3.5" />
                <span>Upload Asset</span>
              </>
            )}
          </button>
        </div>
      </form>
    </Modal>
  );
};

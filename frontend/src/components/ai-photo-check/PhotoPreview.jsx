import React, { useRef } from 'react';
import { Camera, Trash2, RefreshCw, CheckCircle2, ShieldCheck } from 'lucide-react';

export const PhotoPreview = ({ photo, onReplace, onRemove, disabled }) => {
  const replaceInputRef = useRef(null);

  if (!photo) return null;

  return (
    <div className="p-4 sm:p-5 rounded-2xl bg-white border border-slate-200/90 shadow-xs space-y-4">
      <div className="flex items-center justify-between pb-2 border-b border-slate-100">
        <div className="flex items-center space-x-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          <span className="text-xs sm:text-sm font-bold text-slate-900">
            Photo ready for evaluation
          </span>
        </div>

        <span className="inline-flex items-center space-x-1 text-xs text-slate-500 bg-slate-100 px-2.5 py-0.5 rounded-full font-medium">
          <ShieldCheck className="w-3.5 h-3.5 text-[#5B2BE0]" />
          <span>EXIF & GPS stripped</span>
        </span>
      </div>

      <div className="flex flex-col sm:flex-row items-center sm:items-start gap-4">
        {/* Thumbnail preserving aspect ratio */}
        <div className="relative rounded-xl overflow-hidden bg-slate-100 border border-slate-200 shadow-2xs shrink-0 max-w-[180px] max-h-[180px]">
          <img
            src={photo.previewUrl}
            alt="Uploaded skin condition for clinical evaluation"
            className="w-full h-full object-contain max-h-[160px]"
          />
        </div>

        {/* Metadata & Actions */}
        <div className="flex-1 space-y-2 text-center sm:text-left min-w-0">
          <div>
            <h4 className="text-sm font-bold text-slate-900 truncate" title={photo.name}>
              {photo.name}
            </h4>
            <div className="text-xs text-slate-500 tabular-nums space-x-2">
              <span>{photo.sizeFormatted}</span>
              <span>•</span>
              <span>{photo.width} × {photo.height}px</span>
            </div>
          </div>

          <p className="text-xs text-slate-600 leading-relaxed">
            Image has been optimized client-side for neural analysis. Ready to scan.
          </p>

          <div className="flex items-center justify-center sm:justify-start space-x-2 pt-1">
            {/* Replace Button */}
            <button
              type="button"
              disabled={disabled}
              onClick={() => replaceInputRef.current?.click()}
              className="min-h-[40px] px-3.5 py-1.5 rounded-xl border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-semibold transition cursor-pointer flex items-center space-x-1.5 disabled:opacity-50"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Replace</span>
            </button>
            <input
              ref={replaceInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={(e) => {
                if (e.target.files && e.target.files[0]) {
                  onReplace(e.target.files[0]);
                  e.target.value = '';
                }
              }}
              className="sr-only"
              aria-hidden="true"
            />

            {/* Remove Button */}
            <button
              type="button"
              disabled={disabled}
              onClick={onRemove}
              className="min-h-[40px] px-3.5 py-1.5 rounded-xl border border-rose-200 hover:bg-rose-50 text-rose-700 text-xs font-semibold transition cursor-pointer flex items-center space-x-1.5 disabled:opacity-50"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Remove</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default PhotoPreview;

import React, { useRef, useState } from 'react';
import { UploadCloud, Camera, Image as ImageIcon, AlertCircle, CheckCircle2, Info } from 'lucide-react';

export const PhotoDropzone = ({ onFileSelected, disabled, error }) => {
  const fileInputRef = useRef(null);
  const cameraInputRef = useRef(null);
  const [isDragging, setIsDragging] = useState(false);

  const handleDragOver = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (!disabled) setIsDragging(true);
  };

  const handleDragLeave = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  };

  const handleDrop = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    if (disabled) return;

    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      onFileSelected(e.dataTransfer.files[0]);
    }
  };

  const handleFileChange = (e) => {
    if (e.target.files && e.target.files.length > 0) {
      onFileSelected(e.target.files[0]);
      e.target.value = ''; // Reset input to allow re-selecting same file
    }
  };

  return (
    <div className="space-y-3">
      {/* Drag & Drop Card */}
      <div
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        onClick={() => !disabled && fileInputRef.current?.click()}
        onKeyDown={(e) => {
          if (!disabled && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault();
            fileInputRef.current?.click();
          }
        }}
        tabIndex={disabled ? -1 : 0}
        role="button"
        aria-label="Upload photo of skin condition. Click or drag and drop image here."
        aria-disabled={disabled}
        className={`relative rounded-2xl border-2 border-dashed p-6 sm:p-8 text-center transition-all cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[#5B2BE0] focus-visible:ring-offset-2 ${
          disabled
            ? 'border-slate-200 bg-slate-50 cursor-not-allowed opacity-60'
            : isDragging
            ? 'border-[#5B2BE0] bg-purple-50/60 shadow-sm scale-[1.01]'
            : 'border-slate-300 hover:border-[#5B2BE0] bg-white hover:bg-purple-50/30'
        }`}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          onChange={handleFileChange}
          disabled={disabled}
          className="sr-only"
          aria-hidden="true"
        />

        <div className="flex flex-col items-center justify-center space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-purple-50 text-[#5B2BE0] flex items-center justify-center shadow-xs">
            <UploadCloud className="w-6 h-6" />
          </div>

          <div className="space-y-1">
            <p className="text-sm sm:text-base font-bold text-slate-900">
              Drop photo here, or <span className="text-[#5B2BE0] underline">browse files</span>
            </p>
            <p className="text-xs text-slate-500">
              Supports JPG, PNG, or WEBP (up to 5 MB)
            </p>
          </div>

          {/* Dedicated "Take photo" Action for Mobile & Webcam */}
          <div className="pt-2">
            <button
              type="button"
              disabled={disabled}
              onClick={(e) => {
                e.stopPropagation();
                cameraInputRef.current?.click();
              }}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs sm:text-sm font-semibold transition cursor-pointer flex items-center space-x-2 disabled:opacity-50"
              aria-label="Take photo with camera"
            >
              <Camera className="w-4 h-4 text-[#5B2BE0]" />
              <span>Take photo with camera</span>
            </button>
            <input
              ref={cameraInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              onChange={handleFileChange}
              disabled={disabled}
              className="sr-only"
              aria-hidden="true"
            />
          </div>
        </div>
      </div>

      {/* Inline Validation Error */}
      {error && (
        <div 
          role="alert" 
          className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs sm:text-sm flex items-start space-x-2 animate-in fade-in duration-150"
        >
          <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {/* Helpful Photo Guidance Tips */}
      <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/90 text-xs text-slate-600 space-y-1.5">
        <div className="font-bold text-slate-800 flex items-center space-x-1.5">
          <Info className="w-3.5 h-3.5 text-[#5B2BE0]" />
          <span>Tips for an accurate check:</span>
        </div>
        <ul className="grid grid-cols-1 sm:grid-cols-2 gap-1 pl-5 list-disc text-slate-600 leading-relaxed">
          <li>Take photo in bright daylight without flash glares</li>
          <li>Keep the camera steady and in sharp focus</li>
          <li>Include a coin or clean ruler nearby for scale</li>
          <li>Do not use beauty filters or color adjustments</li>
        </ul>
      </div>
    </div>
  );
};

export default PhotoDropzone;

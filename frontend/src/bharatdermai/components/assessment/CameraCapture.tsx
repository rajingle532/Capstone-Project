import React, { useRef } from 'react';
import { Camera } from 'lucide-react';
import { useLanguage } from '../../context/languageContextStore';

interface CameraCaptureProps {
  onCapture: (file: File) => void;
  disabled?: boolean;
}

export const CameraCapture: React.FC<CameraCaptureProps> = ({ onCapture, disabled }) => {
  const { lang } = useLanguage();
  const cameraInputRef = useRef<HTMLInputElement>(null);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      onCapture(e.target.files[0]);
      e.target.value = '';
    }
  };

  return (
    <>
      <button
        type="button"
        disabled={disabled}
        onClick={(e) => {
          e.stopPropagation();
          cameraInputRef.current?.click();
        }}
        className="min-h-[46px] px-5 py-2.5 rounded-xl bg-white hover:bg-purple-50 text-slate-800 border border-slate-300 text-sm font-semibold transition inline-flex items-center space-x-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
      >
        <Camera className="w-4 h-4 text-[#5B2BE0]" />
        <span>{lang === 'hi' ? 'कैमरे से फोटो लें' : 'Use Camera'}</span>
      </button>

      <input
        ref={cameraInputRef}
        type="file"
        accept="image/jpeg,image/jpg,image/png,image/webp"
        capture="environment"
        onChange={handleChange}
        disabled={disabled}
        className="sr-only"
        aria-label="Capture skin photograph with camera"
      />
    </>
  );
};

export default CameraCapture;

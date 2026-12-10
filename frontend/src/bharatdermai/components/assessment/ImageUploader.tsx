import React, { useRef, useState } from 'react';
import {
  UploadCloud,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  Trash2,
  Lock,
  Sun,
  Focus,
  EyeOff,
  SlidersHorizontal,
} from 'lucide-react';
import CameraCapture from './CameraCapture';
import { useLanguage } from '../../context/languageContextStore';

interface ImageUploaderProps {
  selectedFile: File | null;
  previewUrl: string | null;
  consentGiven: boolean;
  onConsentChange: (checked: boolean) => void;
  onImageSelect: (file: File, dataUrl: string) => void;
  onImageRemove: () => void;
}

const ALLOWED_EXTENSIONS = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
const MAX_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB

export const ImageUploader: React.FC<ImageUploaderProps> = ({
  selectedFile,
  previewUrl,
  consentGiven,
  onConsentChange,
  onImageSelect,
  onImageRemove,
}) => {
  const { lang } = useLanguage();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const replaceInputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const validateAndLoad = (file: File) => {
    setError(null);
    if (!ALLOWED_EXTENSIONS.includes(file.type.toLowerCase())) {
      setError(
        lang === 'hi'
          ? 'कृपया केवल JPG, JPEG, PNG या WEBP प्रारूप की फोटो अपलोड करें।'
          : 'Unsupported format. Please upload a JPG, JPEG, PNG, or WEBP image.'
      );
      return;
    }

    if (file.size > MAX_SIZE_BYTES) {
      setError(
        lang === 'hi'
          ? `फोटो का आकार 10 MB से अधिक है (${(file.size / (1024 * 1024)).toFixed(1)} MB)। कृपया छोटी फाइल चुनें।`
          : `Image is ${(file.size / (1024 * 1024)).toFixed(1)} MB. Maximum supported file size is 10 MB.`
      );
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        onImageSelect(file, reader.result);
      }
    };
    reader.onerror = () => {
      setError('Could not read the selected image file. Please try another photo.');
    };
    reader.readAsDataURL(file);
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    if (!consentGiven) {
      setError(
        lang === 'hi'
          ? 'फोटो अपलोड करने से पहले कृपया गोपनीयता सहमति बॉक्स पर टिक करें।'
          : 'Please review and check the privacy consent box before uploading your photograph.'
      );
      return;
    }
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      validateAndLoad(e.dataTransfer.files[0]);
    }
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      validateAndLoad(e.target.files[0]);
      e.target.value = '';
    }
  };

  const handleLoadDemoSample = () => {
    if (!consentGiven) {
      setError(
        lang === 'hi'
          ? 'कृपया पहले ऊपर दिए गए सहमति बॉक्स पर टिक करें।'
          : 'Please check the consent box above before loading a sample photo.'
      );
      return;
    }
    const canvas = document.createElement('canvas');
    canvas.width = 480;
    canvas.height = 360;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#B87B50';
      ctx.fillRect(0, 0, 480, 360);
      ctx.fillStyle = '#9C5A3F';
      ctx.beginPath();
      ctx.ellipse(240, 180, 74, 52, 0.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#D1B3A1';
      ctx.lineWidth = 3;
      ctx.stroke();
    }
    canvas.toBlob((blob) => {
      if (!blob) return;
      const sampleFile = new File([blob], 'demo_skin_patch_sample.png', { type: 'image/png' });
      onImageSelect(sampleFile, canvas.toDataURL('image/png'));
      setError(null);
    }, 'image/png');
  };

  const photoTips = [
    {
      icon: Sun,
      en: 'Use natural lighting',
      hi: 'प्राकृतिक या अच्छी रोशनी का उपयोग करें',
    },
    {
      icon: Focus,
      en: 'Keep the affected skin area clearly visible and in focus',
      hi: 'प्रभावित त्वचा को स्पष्ट और फोकस में रखें',
    },
    {
      icon: SlidersHorizontal,
      en: 'Avoid filters and avoid excessive zoom',
      hi: 'फिल्टर और अत्यधिक ज़ूम से बचें',
    },
    {
      icon: EyeOff,
      en: 'Avoid including your face unless required',
      hi: 'जब तक आवश्यक न हो, चेहरा शामिल करने से बचें',
    },
  ];

  const fileSizeFormatted = selectedFile
    ? selectedFile.size > 1024 * 1024
      ? `${(selectedFile.size / (1024 * 1024)).toFixed(2)} MB`
      : `${Math.round(selectedFile.size / 1024)} KB`
    : '';

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900">
          {lang === 'hi' ? 'अपनी त्वचा की फोटो अपलोड करें' : 'Upload Your Skin Photograph'}
        </h2>
        <p className="text-sm sm:text-base text-slate-600">
          {lang === 'hi'
            ? 'AI-सहायता प्राप्त विश्लेषण के लिए प्रभावित त्वचा क्षेत्र की एक स्पष्ट तस्वीर लें।'
            : 'Take a clear photograph of the affected skin area for AI-assisted preliminary assessment.'}
        </p>
      </div>

      {/* Privacy & Consent Notice */}
      <div className="p-4 rounded-2xl bg-purple-50/70 border border-purple-200/80">
        <label className="flex items-start space-x-3 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={consentGiven}
            onChange={(e) => {
              onConsentChange(e.target.checked);
              if (e.target.checked) setError(null);
            }}
            className="mt-1 h-4.5 w-4.5 rounded border-slate-300 text-[#5B2BE0] focus:ring-[#5B2BE0] cursor-pointer"
          />
          <div className="space-y-0.5 text-sm">
            <span className="font-bold text-slate-900 flex items-center space-x-1.5">
              <Lock className="w-3.5 h-3.5 text-[#5B2BE0]" />
              <span>
                {lang === 'hi'
                  ? 'गोपनीयता और सहमति (आवश्यक)'
                  : 'Privacy & Assessment Consent (Required)'}
              </span>
            </span>
            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
              {lang === 'hi'
                ? 'मैं प्रारंभिक AI आकलन के लिए यह फोटो साझा करने की सहमति देता/देती हूँ। यह केवल प्रारंभिक जानकारी के लिए है, चिकित्सकीय निदान नहीं है।'
                : 'I consent to process this photograph for ByteMed preliminary skin triage. I understand this is not a confirmed diagnosis and I should avoid capturing identifiable facial features unless needed.'}
            </p>
          </div>
        </label>
      </div>

      {/* Upload Dropzone OR Preview */}
      {!selectedFile || !previewUrl ? (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            if (consentGiven) setIsDragging(true);
          }}
          onDragLeave={(e) => {
            e.preventDefault();
            setIsDragging(false);
          }}
          onDrop={handleDrop}
          onClick={() => {
            if (!consentGiven) {
              setError(
                lang === 'hi'
                  ? 'कृपया पहले ऊपर दिए गए सहमति बॉक्स पर टिक करें।'
                  : 'Please check the consent box above before selecting an image.'
              );
              return;
            }
            fileInputRef.current?.click();
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              if (consentGiven) fileInputRef.current?.click();
            }
          }}
          role="button"
          tabIndex={0}
          aria-label="Drag and drop skin photograph or click to upload"
          className={`rounded-2xl border-2 border-dashed p-8 sm:p-10 text-center transition-all cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[#5B2BE0] ${
            !consentGiven
              ? 'border-slate-200 bg-slate-50/70 opacity-75'
              : isDragging
              ? 'border-[#5B2BE0] bg-purple-50/50 scale-[1.005]'
              : 'border-slate-300 hover:border-[#5B2BE0] bg-white hover:bg-[#F8F9FE]'
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/jpg,image/png,image/webp"
            onChange={handleInputChange}
            className="sr-only"
          />

          <div className="flex flex-col items-center space-y-4">
            <div className="w-14 h-14 rounded-2xl bg-purple-100 text-[#5B2BE0] flex items-center justify-center">
              <UploadCloud className="w-7 h-7" />
            </div>

            <div className="space-y-1">
              <p className="text-base sm:text-lg font-bold text-slate-900">
                {lang === 'hi'
                  ? 'अपनी त्वचा की फोटो यहाँ खींचें या चुनें'
                  : 'Drag and drop your skin photo here'}
              </p>
              <p className="text-xs sm:text-sm text-slate-500">
                {lang === 'hi'
                  ? 'समर्थित प्रारूप: JPG, JPEG, PNG, WEBP • अधिकतम आकार: 10 MB'
                  : 'Supported formats: JPG, JPEG, PNG, WEBP • Maximum size: 10 MB'}
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              <button
                type="button"
                disabled={!consentGiven}
                onClick={(e) => {
                  e.stopPropagation();
                  fileInputRef.current?.click();
                }}
                className="min-h-[46px] px-5 py-2.5 rounded-xl bg-[#5B2BE0] hover:bg-[#4C1D95] text-white text-sm font-semibold shadow-xs transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {lang === 'hi' ? 'फोटो चुनें' : 'Upload Image'}
              </button>

              <CameraCapture onCapture={validateAndLoad} disabled={!consentGiven} />
            </div>

            {import.meta.env.VITE_ENABLE_DEMO_MODE === 'true' && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleLoadDemoSample();
                }}
                className="text-xs font-semibold text-[#5B2BE0] hover:underline pt-1 cursor-pointer"
              >
                {lang === 'hi'
                  ? 'या डेमो नमूना त्वचा फोटो के साथ परीक्षण करें'
                  : 'Or try with a demo sample skin photo'}
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-xs space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div className="flex items-center space-x-2 text-slate-900 font-bold text-sm">
              <CheckCircle2 className="w-4.5 h-4.5 text-emerald-600" />
              <span>{lang === 'hi' ? 'फोटो पूर्वावलोकन तैयार है' : 'Photograph Ready'}</span>
            </div>
            <span className="text-xs font-medium text-slate-500 tabular-nums">{fileSizeFormatted}</span>
          </div>

          <div className="flex flex-col sm:flex-row items-center gap-5">
            <div className="w-full sm:w-56 h-48 rounded-xl bg-[#F8F9FE] border border-slate-200 overflow-hidden flex items-center justify-center shrink-0">
              <img
                src={previewUrl}
                alt="Uploaded skin area preview"
                className="max-w-full max-h-full object-contain"
              />
            </div>

            <div className="flex-1 space-y-3 text-center sm:text-left min-w-0">
              <div>
                <p className="text-sm font-bold text-slate-900 truncate">{selectedFile.name}</p>
                <p className="text-xs text-slate-600 mt-0.5">
                  {lang === 'hi'
                    ? 'फोटो स्पष्ट दिखाई दे रही है। आप आगे बढ़ सकते हैं या इसे बदल सकते हैं।'
                    : 'Verify that the affected skin area is well-lit and in sharp focus.'}
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2.5">
                <button
                  type="button"
                  onClick={() => replaceInputRef.current?.click()}
                  className="min-h-[42px] px-4 py-2 rounded-xl border border-slate-300 hover:bg-[#F8F9FE] text-slate-800 text-xs sm:text-sm font-semibold inline-flex items-center space-x-1.5 transition cursor-pointer"
                >
                  <RefreshCw className="w-4 h-4 text-[#5B2BE0]" />
                  <span>{lang === 'hi' ? 'फोटो बदलें' : 'Replace Image'}</span>
                </button>
                <input
                  ref={replaceInputRef}
                  type="file"
                  accept="image/jpeg,image/jpg,image/png,image/webp"
                  onChange={handleInputChange}
                  className="sr-only"
                />

                <button
                  type="button"
                  onClick={() => {
                    onImageRemove();
                    setError(null);
                  }}
                  className="min-h-[42px] px-4 py-2 rounded-xl border border-rose-200 hover:bg-rose-50 text-rose-700 text-xs sm:text-sm font-semibold inline-flex items-center space-x-1.5 transition cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>{lang === 'hi' ? 'हटाएं' : 'Remove Image'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 text-sm flex items-start space-x-2.5"
        >
          <AlertCircle className="w-4.5 h-4.5 text-rose-600 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {/* Photography Instructions */}
      <div className="rounded-2xl bg-[#F8F9FE] border border-purple-100 p-4 sm:p-5 space-y-3">
        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-900">
          {lang === 'hi' ? 'स्पष्ट फोटो लेने के निर्देश' : 'Photography Guidelines'}
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {photoTips.map((tip, idx) => {
            const Icon = tip.icon;
            return (
              <div key={idx} className="flex items-start space-x-2.5 text-xs sm:text-sm text-slate-700">
                <Icon className="w-4 h-4 text-[#5B2BE0] shrink-0 mt-0.5" />
                <span>{lang === 'hi' ? tip.hi : tip.en}</span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

export default ImageUploader;

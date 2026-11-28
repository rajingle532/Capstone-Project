import React from 'react';

export const ConsentCheckbox = ({ checked, onChange, disabled }) => {
  return (
    <div className="p-3.5 rounded-xl bg-purple-50/70 border border-purple-200/80 transition-colors">
      <label className="flex items-start space-x-3 cursor-pointer select-none">
        <input
          type="checkbox"
          checked={checked}
          onChange={(e) => onChange(e.target.checked)}
          disabled={disabled}
          className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[#5B2BE0] focus:ring-[#5B2BE0] cursor-pointer"
        />
        <span className="text-xs sm:text-sm text-slate-700 leading-snug">
          I agree to share this photo for AI analysis. It is stored securely for 30 days and only I can see it unless I choose to send it to a doctor.
        </span>
      </label>
    </div>
  );
};

export default ConsentCheckbox;

import React, { createContext, useContext, useState, useEffect } from 'react';
import { Language } from '../types/assessment';

interface LanguageContextType {
  lang: Language;
  setLang: (lang: Language) => void;
  t: (en: string, hi?: string) => string;
}

const LanguageContext = createContext<LanguageContextType>({
  lang: 'en',
  setLang: () => {},
  t: (en) => en,
});

export const LanguageProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [lang, setLangState] = useState<Language>(() => {
    const saved = localStorage.getItem('bytemed_lang');
    return saved === 'hi' ? 'hi' : 'en';
  });

  const setLang = (nextLang: Language) => {
    setLangState(nextLang);
    localStorage.setItem('bytemed_lang', nextLang);
  };

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  const t = (en: string, hi?: string) => {
    if (lang === 'hi' && hi) return hi;
    return en;
  };

  return (
    <LanguageContext.Provider value={{ lang, setLang, t }}>
      {children}
    </LanguageContext.Provider>
  );
};

export const useLanguage = () => useContext(LanguageContext);

export const UI_COPY = {
  brandName: { en: 'ByteMed', hi: 'ByteMed' },
  nav: {
    portal: { en: 'Care Portal', hi: 'केयर पोर्टल' },
    assessment: { en: 'AI Skin Check', hi: 'AI त्वचा जांच' },
    history: { en: 'My Reports', hi: 'मेरी रिपोर्ट्स' },
    knowledge: { en: 'Skin Health', hi: 'त्वचा जानकारी' },
    directory: { en: 'Specialist Directory', hi: 'डॉक्टर निर्देशिका' },
  },
};

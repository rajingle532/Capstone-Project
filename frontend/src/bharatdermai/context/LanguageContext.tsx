import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { Language } from '../types/assessment';
import { LanguageContext } from './languageContextStore';

export const LanguageProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [lang, setLangState] = useState<Language>(() => {
    const saved = localStorage.getItem('bytemed_lang');
    return saved === 'hi' ? 'hi' : 'en';
  });

  const setLang = useCallback((nextLang: Language) => {
    setLangState(nextLang);
    localStorage.setItem('bytemed_lang', nextLang);
  }, []);

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  const t = useCallback(
    (en: string, hi?: string) => {
      if (lang === 'hi' && hi) return hi;
      return en;
    },
    [lang]
  );

  const value = useMemo(() => ({ lang, setLang, t }), [lang, setLang, t]);

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
};

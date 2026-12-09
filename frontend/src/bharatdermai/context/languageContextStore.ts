import { createContext, useContext } from 'react';
import { Language } from '../types/assessment';

export interface LanguageContextType {
  lang: Language;
  setLang: (lang: Language) => void;
  t: (en: string, hi?: string) => string;
}

export const LanguageContext = createContext<LanguageContextType>({
  lang: 'en',
  setLang: () => {},
  t: (en) => en,
});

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

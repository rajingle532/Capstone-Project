import React, { useMemo } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import {
  Sparkles,
  ShieldAlert,
  AlertCircle,
  Sun,
  Layers,
  SearchCheck,
  Flame,
  Activity,
  ArrowLeft,
  ArrowRight,
  Stethoscope,
  CheckCircle2,
  Camera,
} from 'lucide-react';
import Navbar from '../../components/Navbar';
import { SKIN_HEALTH_CATEGORIES } from '../data/mockSkinData';
import { useLanguage } from '../context/languageContextStore';
import MedicalDisclaimer from '../components/common/MedicalDisclaimer';

const ICON_MAP: Record<string, React.ComponentType<{ className?: string }>> = {
  Sparkles,
  ShieldAlert,
  AlertCircle,
  Sun,
  Layers,
  SearchCheck,
  Flame,
  Activity,
};

export const SkinHealthInfoPage: React.FC = () => {
  const { slug } = useParams<{ slug?: string }>();
  const [searchParams] = useSearchParams();
  const query = (searchParams.get('q') || '').toLowerCase();
  const { lang, setLang } = useLanguage();

  const selectedArticle = useMemo(() => {
    if (!slug) return null;
    return SKIN_HEALTH_CATEGORIES.find((c) => c.slug === slug) || null;
  }, [slug]);

  const filteredCategories = useMemo(() => {
    if (!query) return SKIN_HEALTH_CATEGORIES;
    return SKIN_HEALTH_CATEGORIES.filter(
      (c) =>
        c.title.toLowerCase().includes(query) ||
        c.summary.toLowerCase().includes(query) ||
        c.description.toLowerCase().includes(query)
    );
  }, [query]);

  return (
    <div className="min-h-screen bg-[#F8F9FE] text-slate-800 flex flex-col font-sans">
      <Navbar />

      <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
        {selectedArticle ? (
          <div className="max-w-4xl mx-auto space-y-6">
            <Link
              to="/patient/skin-health"
              className="inline-flex items-center space-x-2 text-sm font-semibold text-[#5B2BE0] hover:underline"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>{lang === 'hi' ? 'सभी श्रेणियों पर लौटें' : 'Back to Skin Health Information'}</span>
            </Link>

            <article className="bg-white rounded-3xl border border-purple-100/90 shadow-xs p-6 sm:p-10 space-y-6">
              <div className="flex items-start space-x-4">
                <div className="w-12 h-12 rounded-2xl bg-purple-50 text-[#5B2BE0] flex items-center justify-center shrink-0">
                  {React.createElement(ICON_MAP[selectedArticle.iconName] || Layers, {
                    className: 'w-6 h-6',
                  })}
                </div>
                <div>
                  <span className="text-xs font-bold uppercase tracking-wider text-[#5B2BE0]">
                    {lang === 'hi' ? 'शैक्षिक त्वचा स्वास्थ्य मार्गदर्शिका' : 'Educational Skin Health Guide'}
                  </span>
                  <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 mt-0.5">
                    {lang === 'hi' ? selectedArticle.titleHi : selectedArticle.title}
                  </h1>
                </div>
              </div>

              <p className="text-base text-slate-700 leading-relaxed">{selectedArticle.description}</p>

              <div className="p-4 rounded-2xl bg-[#F8F9FE] border-l-4 border-[#5B2BE0] space-y-1">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-900">
                  {lang === 'hi' ? 'भारतीय त्वचा के लिए विशेष जानकारी' : 'Indian Skin Context'}
                </span>
                <p className="text-sm text-slate-700 leading-relaxed">
                  {selectedArticle.indianSkinNote}
                </p>
              </div>

              <div className="space-y-3">
                <h2 className="text-lg font-bold text-slate-900">
                  {lang === 'hi' ? 'सामान्य दिखाई देने वाले लक्षण' : 'Common Visual Signs'}
                </h2>
                <ul className="space-y-2">
                  {selectedArticle.commonVisualSigns.map((sign, i) => (
                    <li key={i} className="flex items-start space-x-2.5 text-sm text-slate-700">
                      <CheckCircle2 className="w-4.5 h-4.5 text-[#5B2BE0] shrink-0 mt-0.5" />
                      <span>{sign}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="space-y-3 pt-2 border-t border-slate-100">
                <h2 className="text-lg font-bold text-slate-900 flex items-center space-x-2">
                  <Stethoscope className="w-5 h-5 text-[#5B2BE0]" />
                  <span>
                    {lang === 'hi'
                      ? 'त्वचा विशेषज्ञ से परामर्श कब उचित है'
                      : 'When Professional Evaluation Is Appropriate'}
                  </span>
                </h2>
                <ul className="space-y-2">
                  {selectedArticle.whenToConsultDoctor.map((item, i) => (
                    <li key={i} className="flex items-start space-x-2.5 text-sm text-slate-700">
                      <span className="w-2 h-2 rounded-full bg-amber-500 shrink-0 mt-2" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="pt-2 flex flex-wrap gap-3">
                <Link
                  to="/patient/skin-assessment"
                  className="min-h-[44px] px-5 py-2 rounded-xl bg-[#5B2BE0] hover:bg-[#4C1D95] text-white text-sm font-semibold inline-flex items-center space-x-2 transition"
                >
                  <Camera className="w-4 h-4" />
                  <span>{lang === 'hi' ? 'AI त्वचा जांच करें' : 'Start AI Skin Check'}</span>
                </Link>
              </div>

              <MedicalDisclaimer
                customText={
                  lang === 'hi'
                    ? 'यह शैक्षिक सामग्री केवल सामान्य जागरूकता के लिए है और व्यक्तिगत चिकित्सा निदान नहीं है।'
                    : 'This educational article provides general skin health awareness only and should never be used as an individual medical diagnosis.'
                }
              />
            </article>
          </div>
        ) : (
          <>
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900">
                  {lang === 'hi' ? 'त्वचा स्वास्थ्य जानकारी केंद्र' : 'Skin Health Knowledge Center'}
                </h1>
                <p className="text-sm sm:text-base text-slate-600 mt-1">
                  {lang === 'hi'
                    ? 'विभिन्न त्वचा स्थितियों, उनके सामान्य लक्षणों और डॉक्टर से कब मिलें, इसके बारे में जानें।'
                    : 'Explore educational guides covering common dermatological conditions across Indian skin types.'}
                </p>
              </div>

              <div className="flex items-center bg-white border border-purple-100 rounded-xl p-1 self-start sm:self-auto">
                <button
                  type="button"
                  onClick={() => setLang('en')}
                  className={`px-3 py-1 rounded-lg text-xs font-bold cursor-pointer transition ${
                    lang === 'en' ? 'bg-[#5B2BE0] text-white' : 'text-slate-600'
                  }`}
                >
                  English
                </button>
                <button
                  type="button"
                  onClick={() => setLang('hi')}
                  className={`px-3 py-1 rounded-lg text-xs font-bold cursor-pointer transition ${
                    lang === 'hi' ? 'bg-[#5B2BE0] text-white' : 'text-slate-600'
                  }`}
                >
                  हिंदी
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              {filteredCategories.map((cat) => {
                const Icon = ICON_MAP[cat.iconName] || Layers;
                return (
                  <Link
                    key={cat.slug}
                    to={`/patient/skin-health/${cat.slug}`}
                    className="bg-white rounded-2xl border border-purple-100/90 shadow-xs p-6 flex flex-col justify-between space-y-4 hover:border-[#5B2BE0] hover:shadow-md transition-all group"
                  >
                    <div className="space-y-3">
                      <div className="w-11 h-11 rounded-xl bg-purple-50 text-[#5B2BE0] flex items-center justify-center group-hover:bg-[#5B2BE0] group-hover:text-white transition-colors">
                        <Icon className="w-5.5 h-5.5" />
                      </div>
                      <h2 className="text-lg font-bold text-slate-900">
                        {lang === 'hi' ? cat.titleHi : cat.title}
                      </h2>
                      <p className="text-sm text-slate-600 leading-relaxed">
                        {lang === 'hi' ? cat.summaryHi : cat.summary}
                      </p>
                    </div>

                    <div className="flex items-center space-x-1.5 text-sm font-semibold text-[#5B2BE0]">
                      <span>{lang === 'hi' ? 'लेख पढ़ें' : 'Read Guide'}</span>
                      <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
                    </div>
                  </Link>
                );
              })}
            </div>

            <MedicalDisclaimer />
          </>
        )}
      </main>
    </div>
  );
};

export default SkinHealthInfoPage;

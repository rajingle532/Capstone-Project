import React, { useState, useMemo, useEffect } from 'react';
import { Link } from 'react-router-dom';
import {
  Download,
  Eye,
  PlusCircle,
  Image as ImageIcon,
  X,
  CheckCircle2,
  AlertTriangle,
  Clock,
} from 'lucide-react';
import Navbar from '../../components/Navbar';
import { AssessmentResult, AssessmentStatus } from '../types/assessment';
import {
  getAssessmentHistory,
  fetchAssessmentHistoryFromServer,
  downloadAssessmentReport,
} from '../services/bharatDermService';
import { useLanguage } from '../context/languageContextStore';
import AssessmentResults from '../components/assessment/AssessmentResults';
import { resolveMediaUrl } from '../../api';

type FilterTab = 'All' | AssessmentStatus;

export const AssessmentHistoryPage: React.FC = () => {
  const { lang } = useLanguage();
  const [filter, setFilter] = useState<FilterTab>('All');
  const [selectedAssessment, setSelectedAssessment] = useState<AssessmentResult | null>(null);
  const [history, setHistory] = useState<AssessmentResult[]>(() => getAssessmentHistory());

  useEffect(() => {
    let active = true;
    fetchAssessmentHistoryFromServer().then((items) => {
      if (active) setHistory(items);
    });
    return () => {
      active = false;
    };
  }, []);

  const filtered = useMemo(() => {
    if (filter === 'All') return history;
    return history.filter((item) => item.status === filter);
  }, [history, filter]);

  const filterTabs: Array<{ id: FilterTab; en: string; hi: string }> = [
    { id: 'All', en: 'All Assessments', hi: 'सभी आकलन' },
    { id: 'Completed', en: 'Completed', hi: 'पूर्ण' },
    { id: 'Inconclusive', en: 'Inconclusive', hi: 'अस्पष्ट' },
    { id: 'Processing', en: 'Processing', hi: 'प्रक्रिया में' },
  ];

  const renderStatusBadge = (status: AssessmentStatus) => {
    if (status === 'Completed') {
      return (
        <span className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-xs font-bold">
          <CheckCircle2 className="w-3.5 h-3.5" />
          <span>Completed</span>
        </span>
      );
    }
    if (status === 'Inconclusive') {
      return (
        <span className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-full bg-amber-50 text-amber-800 border border-amber-200 text-xs font-bold">
          <AlertTriangle className="w-3.5 h-3.5" />
          <span>Inconclusive</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-full bg-slate-100 text-slate-600 text-xs font-bold">
        <Clock className="w-3.5 h-3.5" />
        <span>Processing</span>
      </span>
    );
  };

  return (
    <div className="min-h-screen bg-[#F8F9FE] text-slate-800 flex flex-col font-sans">
      <Navbar />

      <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900">
              {lang === 'hi' ? 'मेरे त्वचा आकलन' : 'My Skin Assessment Reports'}
            </h1>
            <p className="text-sm text-slate-600 mt-0.5">
              {lang === 'hi'
                ? 'पिछले AI त्वचा आकलन और डाउनलोड करने योग्य रिपोर्ट्स देखें।'
                : 'Review previous preliminary AI skin assessments, download reports, or forward to ByteMed doctors.'}
            </p>
          </div>

          <Link
            to="/patient/skin-assessment"
            className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#5B2BE0] hover:bg-[#4C1D95] text-white text-sm font-semibold inline-flex items-center space-x-2 shadow-xs transition self-start sm:self-auto"
          >
            <PlusCircle className="w-4 h-4" />
            <span>{lang === 'hi' ? 'नई जांच शुरू करें' : 'Start New Skin Check'}</span>
          </Link>
        </div>

        {/* Filters */}
        <div className="flex flex-wrap items-center gap-2">
          {filterTabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`min-h-[40px] px-4 py-1.5 rounded-xl text-xs sm:text-sm font-semibold border transition cursor-pointer ${
                filter === tab.id
                  ? 'bg-[#5B2BE0] text-white border-[#5B2BE0]'
                  : 'bg-white text-slate-600 border-slate-200 hover:text-[#5B2BE0]'
              }`}
            >
              {lang === 'hi' ? tab.hi : tab.en}
            </button>
          ))}
        </div>

        {/* Table */}
        {filtered.length === 0 ? (
          <div className="bg-white rounded-2xl border border-purple-100/90 p-10 text-center space-y-3">
            <p className="text-base font-bold text-slate-900">
              {history.length === 0
                ? lang === 'hi'
                  ? 'अभी तक कोई त्वचा आकलन नहीं है'
                  : 'No skin assessments yet'
                : lang === 'hi'
                ? 'कोई आकलन नहीं मिला'
                : 'No assessments match this filter'}
            </p>
            <p className="text-sm text-slate-500">
              {history.length === 0
                ? lang === 'hi'
                  ? 'AI त्वचा विश्लेषण शुरू करने के लिए ऊपर "New Skin Assessment" पर क्लिक करें।'
                  : 'Upload a skin photo from New Skin Assessment to generate your first confidential clinical screening.'
                : lang === 'hi'
                ? 'अन्य फ़िल्टर टैब चुनें या नया आकलन शुरू करें।'
                : 'Switch filter tabs above or start a new AI skin assessment.'}
            </p>
          </div>
        ) : (
          <div className="bg-white rounded-2xl border border-purple-100/90 shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[#F8F9FE] border-b border-slate-200 text-xs font-bold uppercase tracking-wider text-slate-500">
                    <th className="py-3.5 px-5">Assessment ID</th>
                    <th className="py-3.5 px-5">Date</th>
                    <th className="py-3.5 px-5">Uploaded Image</th>
                    <th className="py-3.5 px-5">AI Assessment Status</th>
                    <th className="py-3.5 px-5">Report</th>
                    <th className="py-3.5 px-5 text-right">View Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {filtered.map((item) => (
                    <tr key={item.id} className="hover:bg-[#F8F9FE]/70 transition-colors">
                      <td className="py-4 px-5 font-mono font-semibold text-slate-900">
                        {item.id}
                        <span
                          className={`block text-xs font-sans font-bold ${
                            item.isDemoData ? 'text-amber-700' : 'text-[#5B2BE0]'
                          }`}
                        >
                          {item.isDemoData ? 'DEMO DATA' : item.modelName || 'SWIN-CBM AI'}
                        </span>
                      </td>
                      <td className="py-4 px-5 text-slate-600 whitespace-nowrap">
                        {new Date(item.createdAt).toLocaleDateString('en-IN', {
                          day: '2-digit',
                          month: 'short',
                          year: 'numeric',
                        })}
                      </td>
                      <td className="py-4 px-5">
                        <div className="flex items-center space-x-2.5">
                          <div className="w-10 h-10 rounded-lg bg-[#F8F9FE] border border-slate-200 overflow-hidden flex items-center justify-center shrink-0">
                            {item.imageUrl ? (
                              <img
                                src={resolveMediaUrl(item.imageUrl)}
                                alt={item.imageName}
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <ImageIcon className="w-4 h-4 text-slate-400" />
                            )}
                          </div>
                          <span className="text-xs text-slate-700 font-medium truncate max-w-[160px]">
                            {item.imageName}
                          </span>
                        </div>
                      </td>
                      <td className="py-4 px-5">{renderStatusBadge(item.status)}</td>
                      <td className="py-4 px-5">
                        <button
                          type="button"
                          onClick={() => downloadAssessmentReport(item)}
                          className="inline-flex items-center space-x-1.5 text-xs font-semibold text-[#5B2BE0] hover:underline cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>Download</span>
                        </button>
                      </td>
                      <td className="py-4 px-5 text-right">
                        <button
                          type="button"
                          onClick={() => setSelectedAssessment(item)}
                          className="px-3.5 py-1.5 rounded-xl bg-purple-50 hover:bg-purple-100 text-[#5B2BE0] border border-purple-200 text-xs font-semibold inline-flex items-center space-x-1.5 cursor-pointer transition"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>View Details</span>
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Detail Modal */}
        {selectedAssessment && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs overflow-y-auto"
            role="dialog"
            aria-modal="true"
          >
            <div className="bg-[#F8F9FE] rounded-3xl max-w-4xl w-full max-h-[90vh] overflow-y-auto p-6 sm:p-8 relative shadow-2xl border border-purple-100">
              <div className="sticky top-0 z-10 flex items-center justify-between bg-[#F8F9FE]/95 backdrop-blur-xs pb-3 mb-4 border-b border-purple-100">
                <span className="text-xs font-bold uppercase tracking-wider text-[#5B2BE0]">
                  Assessment Report Details • {selectedAssessment.id}
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedAssessment(null)}
                  className="p-2 rounded-xl bg-white border border-slate-200 text-slate-700 hover:bg-slate-100 cursor-pointer shadow-xs"
                  aria-label="Close assessment details"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <AssessmentResults
                assessment={selectedAssessment}
                onStartNew={() => setSelectedAssessment(null)}
                isModal
              />
            </div>
          </div>
        )}
      </main>
    </div>
  );
};

export default AssessmentHistoryPage;

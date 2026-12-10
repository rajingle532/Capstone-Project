import React, { useState, useEffect, useContext } from 'react';
import { AuthContext } from '../context/authContextStore';
import { useToast } from '../context/useToast';
import api from '../api';
import Navbar from '../components/Navbar';
import { useNavigate } from 'react-router-dom';
import {
  Trophy,
  Star,
  ShieldCheck,
  Video,
  Search,
  Sparkles,
} from 'lucide-react';
import { RankBadge, parseRankLevel, Button } from '../components/ui';

const Leaderboard = () => {
  const { user } = useContext(AuthContext);
  const toast = useToast();
  const navigate = useNavigate();

  const [doctors, setDoctors] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [rankFilter, setRankFilter] = useState('ALL'); // 'ALL' | 'PLUS_8' | 'SENIOR'
  const [bookingDocId, setBookingDocId] = useState(null);

  const isPatientView = user?.role === 'PATIENT';

  const fetchDoctors = async () => {
    try {
      const { data } = await api.get('/doctors');
      const sorted = [...data].sort((a, b) => {
        const rankA = parseRankLevel(a.plusRank);
        const rankB = parseRankLevel(b.plusRank);
        if (rankB !== rankA) return rankB - rankA;
        const avgA = a.ratingCount ? a.ratingSum / a.ratingCount : 0;
        const avgB = b.ratingCount ? b.ratingSum / b.ratingCount : 0;
        return avgB - avgA;
      });
      setDoctors(sorted);
    } catch (err) {
      console.error(err);
      toast.error('Could not load specialists directory');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const { data } = await api.get('/doctors');
        if (!active) return;
        const sorted = [...data].sort((a, b) => {
          const rankA = parseRankLevel(a.plusRank);
          const rankB = parseRankLevel(b.plusRank);
          if (rankB !== rankA) return rankB - rankA;
          const avgA = a.ratingCount ? a.ratingSum / a.ratingCount : 0;
          const avgB = b.ratingCount ? b.ratingSum / b.ratingCount : 0;
          return avgB - avgA;
        });
        setDoctors(sorted);
      } catch (err) {
        console.error(err);
        if (active) toast.error('Could not load specialists directory');
      } finally {
        if (active) setLoading(false);
      }
    };
    load();
    return () => {
      active = false;
    };
  }, [toast]);

  const handleBookDoctor = async (doctorId) => {
    setBookingDocId(doctorId);
    try {
      const { data } = await api.post(`/doctors/${doctorId}/book`, {
        patientId: user?.id,
      });
      toast.success('Doctor reserved! Connecting to encrypted telehealth room...');
      navigate(data.roomUrl);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Doctor is no longer available.');
      fetchDoctors();
    } finally {
      setBookingDocId(null);
    }
  };

  const filteredDoctors = doctors.filter((doc) => {
    const term = searchQuery.toLowerCase();
    const matchesSearch =
      doc.name?.toLowerCase().includes(term) ||
      doc.specialty?.toLowerCase().includes(term) ||
      doc.credentials?.toLowerCase().includes(term);
    if (!matchesSearch) return false;

    const rankLvl = parseRankLevel(doc.plusRank);
    if (rankFilter === 'PLUS_8') return rankLvl === 8;
    if (rankFilter === 'SENIOR') return rankLvl >= 5;

    return true;
  });

  return (
    <div className="min-h-[100dvh] flex flex-col font-sans bg-[#F6F4FE] text-slate-800 selection:bg-purple-100 selection:text-[#5B2BE0]">
      <Navbar />

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6 sm:space-y-8">
        {/* Header Banner — Unified ByteMed Royal Purple Hero */}
        <div className="rounded-2xl p-6 sm:p-8 border relative overflow-hidden bg-gradient-to-br from-[#180C42] via-[#2D176E] to-[#5B2BE0] text-white border-purple-400/20 shadow-[0_16px_40px_rgba(30,16,80,0.14)]">
          <div className="absolute -top-12 -right-12 w-80 h-80 rounded-full blur-3xl pointer-events-none bg-purple-400/20" />
          <div className="relative z-10 flex flex-col md:flex-row md:items-center md:justify-between gap-6">
            <div>
              <div className="inline-flex items-center space-x-2 text-xs font-semibold px-3 py-1 rounded-full border mb-2.5 bg-white/10 text-purple-100 border-white/20 backdrop-blur-md">
                <Trophy className="w-3.5 h-3.5 text-amber-300" />
                <span>
                  {isPatientView
                    ? 'Verified ByteMed Specialists'
                    : 'ByteMed Contribution Leaderboard'}
                </span>
              </div>
              <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
                {isPatientView
                  ? 'Top Rated Clinical Specialists'
                  : 'Physician Peer Contribution Ranks'}
              </h1>
              <p className="text-sm mt-1 max-w-2xl leading-relaxed text-purple-100/90">
                {isPatientView
                  ? 'Browse verified ByteMed doctors ranked across Plus 1 to Plus 8 based on peer reviews, response clarity, and patient helpfulness ratings.'
                  : 'Byte = 8 bits → 8 ranks (Plus 1 to Plus 8). Physicians earn reputation points from verified advice, version updates, follow-up replies, peer endorsements, and patient helpfulness ratings.'}
              </p>
            </div>

            {/* Quick Metrics */}
            <div className="flex items-center gap-3">
              <div className="p-3.5 rounded-xl border text-center min-w-[115px] bg-white/10 border-white/15 backdrop-blur-md">
                <div className="text-xl font-extrabold tabular-nums text-white">
                  {doctors.length}
                </div>
                <div className="text-xs font-medium text-purple-200">
                  Verified Doctors
                </div>
              </div>
              <div className="p-3.5 rounded-xl border text-center min-w-[115px] bg-white/10 border-white/15 backdrop-blur-md">
                <div className="text-xl font-extrabold tabular-nums text-emerald-300">
                  {doctors.filter((d) => parseRankLevel(d.plusRank) === 8).length}
                </div>
                <div className="text-xs font-medium text-purple-200">
                  Master Ranks (8)
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Filter & Search Bar */}
        <div className="rounded-2xl p-4 border flex flex-col sm:flex-row gap-3 items-center justify-between bg-white border-purple-200/70 shadow-xs">
          <div className="relative w-full sm:w-80">
            <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              placeholder="Search by doctor name or specialty..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full min-h-[42px] pl-9 pr-3.5 py-2 text-xs sm:text-sm rounded-xl border focus:outline-none focus:ring-2 bg-slate-50 border-slate-200 text-slate-900 placeholder:text-slate-500 focus:ring-[#5B2BE0]"
            />
          </div>

          <div className="flex items-center space-x-1.5 self-end sm:self-center text-xs flex-wrap gap-y-1">
            <button
              type="button"
              onClick={() => setRankFilter('ALL')}
              className={`min-h-[36px] px-3.5 py-1.5 rounded-xl font-semibold transition cursor-pointer ${
                rankFilter === 'ALL'
                  ? 'bg-[#5B2BE0] text-white shadow-xs'
                  : 'text-slate-600 hover:bg-purple-50 hover:text-[#5B2BE0]'
              }`}
            >
              All Tiers
            </button>
            <button
              type="button"
              onClick={() => setRankFilter('SENIOR')}
              className={`min-h-[36px] px-3.5 py-1.5 rounded-xl font-semibold transition cursor-pointer ${
                rankFilter === 'SENIOR'
                  ? 'bg-[#5B2BE0] text-white shadow-xs'
                  : 'text-slate-600 hover:bg-purple-50 hover:text-[#5B2BE0]'
              }`}
            >
              Plus 5+ Senior
            </button>
            <button
              type="button"
              onClick={() => setRankFilter('PLUS_8')}
              className={`min-h-[36px] px-3.5 py-1.5 rounded-xl font-semibold transition flex items-center space-x-1 cursor-pointer ${
                rankFilter === 'PLUS_8'
                  ? 'bg-amber-50 text-amber-800 border border-amber-300'
                  : 'text-amber-700 hover:bg-amber-50'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Plus 8 Master</span>
            </button>
          </div>
        </div>

        {/* Top 3 Physician Podium Cards */}
        {!loading && filteredDoctors.length >= 3 && rankFilter === 'ALL' && !searchQuery.trim() && (
          <div className="grid md:grid-cols-3 gap-4 pt-2 items-end">
            {/* 2nd Place */}
            <div className="order-2 md:order-1 rounded-2xl p-5 border relative overflow-hidden text-center space-y-3 transition bg-white border-purple-200/80 shadow-xs hover:border-purple-300">
              <div className="inline-flex items-center justify-center w-10 h-10 rounded-full border text-sm font-bold mx-auto bg-slate-100 text-slate-700 border-slate-300">
                #2
              </div>
              <div>
                <h3 className="font-extrabold text-base text-slate-900">
                  Dr. {filteredDoctors[1].name}
                </h3>
                <p className="text-xs truncate mt-0.5 text-slate-600">
                  {filteredDoctors[1].specialty || 'General'} •{' '}
                  {filteredDoctors[1].credentials || 'Medical Specialist'}
                </p>
              </div>
              <div className="flex justify-center">
                <RankBadge
                  rank={filteredDoctors[1].plusRank || 'Plus 5 (+++++)'}
                  size="sm"
                  showTitle={true}
                  patientFriendly={isPatientView}
                />
              </div>
              <div className="flex items-center justify-center space-x-1 text-xs font-mono text-amber-700 font-semibold">
                <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                <span>
                  {filteredDoctors[1].ratingCount
                    ? (filteredDoctors[1].ratingSum / filteredDoctors[1].ratingCount).toFixed(1)
                    : '5.0'}
                </span>
                <span className="text-slate-500">
                  ({filteredDoctors[1].ratingCount || 1} reviews)
                </span>
              </div>
            </div>

            {/* 1st Place */}
            <div className="order-1 md:order-2 rounded-2xl p-6 border-2 relative overflow-hidden text-center space-y-3.5 shadow-xl transform md:-translate-y-2 bg-white border-[#5B2BE0]/40 shadow-purple-900/10">
              <div className="absolute top-0 inset-x-0 h-1.5 bg-gradient-to-r from-[#5B2BE0] via-purple-500 to-amber-400" />
              <div className="inline-flex items-center justify-center w-12 h-12 rounded-full border-2 text-base font-extrabold mx-auto shadow-sm bg-amber-50 text-amber-700 border-amber-300">
                #1
              </div>
              <div>
                <div className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full border text-xs font-bold uppercase tracking-wider mb-1 bg-purple-50 text-[#5B2BE0] border-purple-200">
                  Top Peer Contributor
                </div>
                <h3 className="font-extrabold text-lg text-slate-900">
                  Dr. {filteredDoctors[0].name}
                </h3>
                <p className="text-xs truncate mt-0.5 text-slate-600">
                  {filteredDoctors[0].specialty || 'General'} •{' '}
                  {filteredDoctors[0].credentials || 'Chief Physician'}
                </p>
              </div>
              <div className="flex justify-center">
                <RankBadge
                  rank={filteredDoctors[0].plusRank || 'Plus 8 (++++++++)'}
                  size="sm"
                  showTitle={true}
                  patientFriendly={isPatientView}
                />
              </div>
              <div className="flex items-center justify-center space-x-1.5 text-xs font-mono font-bold text-amber-700">
                <Star className="w-4 h-4 fill-amber-400 text-amber-400" />
                <span>
                  {filteredDoctors[0].ratingCount
                    ? (filteredDoctors[0].ratingSum / filteredDoctors[0].ratingCount).toFixed(1)
                    : '5.0'}{' '}
                  Rating
                </span>
                <span className="text-slate-500 font-normal">
                  ({filteredDoctors[0].ratingCount || 10} verified)
                </span>
              </div>
              {filteredDoctors[0].availability === 'AVAILABLE' && isPatientView && (
                <button
                  type="button"
                  disabled={bookingDocId === filteredDoctors[0]._id}
                  onClick={() => handleBookDoctor(filteredDoctors[0]._id)}
                  className="w-full min-h-[44px] mt-2 px-4 py-2 rounded-xl bg-gradient-to-r from-[#5B2BE0] to-[#6D28D9] hover:from-[#4C1D95] hover:to-[#5B2BE0] text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-2 shadow-sm cursor-pointer disabled:opacity-60"
                >
                  <Video className="w-4 h-4" />
                  <span>Consult Live Now</span>
                </button>
              )}
            </div>

            {/* 3rd Place */}
            <div className="order-3 rounded-2xl p-5 border relative overflow-hidden text-center space-y-3 transition bg-white border-purple-200/80 shadow-xs hover:border-purple-300">
              <div className="inline-flex items-center justify-center w-10 h-10 rounded-full border text-sm font-bold mx-auto bg-amber-50 text-amber-800 border-amber-200">
                #3
              </div>
              <div>
                <h3 className="font-extrabold text-base text-slate-900">
                  Dr. {filteredDoctors[2].name}
                </h3>
                <p className="text-xs truncate mt-0.5 text-slate-600">
                  {filteredDoctors[2].specialty || 'General'} •{' '}
                  {filteredDoctors[2].credentials || 'Practitioner'}
                </p>
              </div>
              <div className="flex justify-center">
                <RankBadge
                  rank={filteredDoctors[2].plusRank || 'Plus 4 (++++)'}
                  size="sm"
                  showTitle={true}
                  patientFriendly={isPatientView}
                />
              </div>
              <div className="flex items-center justify-center space-x-1 text-xs font-mono text-amber-700 font-semibold">
                <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                <span>
                  {filteredDoctors[2].ratingCount
                    ? (filteredDoctors[2].ratingSum / filteredDoctors[2].ratingCount).toFixed(1)
                    : '4.8'}
                </span>
                <span className="text-slate-500">
                  ({filteredDoctors[2].ratingCount || 1} reviews)
                </span>
              </div>
            </div>
          </div>
        )}

        {/* Leaderboard Table / Cards */}
        {loading ? (
          <div className="rounded-2xl p-12 text-center border text-sm animate-pulse bg-white border-purple-200/70 text-slate-600">
            Loading ByteMed physician directory...
          </div>
        ) : filteredDoctors.length === 0 ? (
          <div className="rounded-2xl p-12 text-center border text-sm bg-white border-purple-200/70 text-slate-600">
            No doctors found matching your filter criteria.
          </div>
        ) : (
          <div className="space-y-3">
            {filteredDoctors.map((doc, index) => {
              const avgRating = doc.ratingCount
                ? (doc.ratingSum / doc.ratingCount).toFixed(1)
                : '5.0';

              return (
                <div
                  key={doc._id}
                  className="rounded-2xl p-4 sm:p-5 border flex flex-col sm:flex-row sm:items-center justify-between gap-4 transition bg-white border-purple-200/70 hover:border-purple-300 shadow-xs"
                >
                  {/* Left: Position Rank & Info */}
                  <div className="flex items-center space-x-4">
                    <div
                      className={`w-9 h-9 rounded-xl flex items-center justify-center font-mono font-bold text-xs flex-shrink-0 border ${
                        index === 0
                          ? 'bg-amber-50 text-amber-800 border-amber-300'
                          : index === 1
                            ? 'bg-slate-100 text-slate-700 border-slate-300'
                            : index === 2
                              ? 'bg-orange-50 text-orange-800 border-orange-200'
                              : 'bg-[#F8F9FE] text-slate-600 border-slate-200'
                      }`}
                    >
                      #{index + 1}
                    </div>

                    <div>
                      <div className="flex items-center space-x-2 flex-wrap gap-y-1">
                        <span className="font-bold text-sm sm:text-base text-slate-900">
                          Dr. {doc.name}
                        </span>
                        <ShieldCheck className="w-4 h-4 text-emerald-600" />
                        {doc.availability === 'AVAILABLE' && (
                          <span className="text-xs px-2.5 py-0.5 rounded-full border flex items-center gap-1.5 font-semibold bg-emerald-50 text-emerald-700 border-emerald-200">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-ping" />
                            <span>Live Now</span>
                          </span>
                        )}
                      </div>
                      <div className="text-xs mt-0.5 text-slate-600">
                        {doc.specialty || 'General'} •{' '}
                        {doc.credentials || 'Licensed Medical Practitioner'}
                      </div>
                    </div>
                  </div>

                  {/* Right: Plus Rank & Rating & Live Action */}
                  <div className="flex items-center space-x-4 self-end sm:self-center flex-wrap gap-y-2">
                    <RankBadge
                      rank={doc.plusRank || 'Plus 1 (+)'}
                      size="sm"
                      showTitle={true}
                      patientFriendly={isPatientView}
                    />

                    <div className="flex items-center space-x-1.5 text-xs font-mono text-amber-700 font-semibold">
                      <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                      <span>{avgRating}</span>
                      <span className="text-slate-500">({doc.ratingCount || 1})</span>
                    </div>

                    {doc.availability === 'AVAILABLE' && isPatientView && (
                      <Button
                        size="sm"
                        variant="brand"
                        disabled={bookingDocId === doc._id}
                        isLoading={bookingDocId === doc._id}
                        onClick={() => handleBookDoctor(doc._id)}
                        icon={Video}
                      >
                        Consult
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
};

export default Leaderboard;

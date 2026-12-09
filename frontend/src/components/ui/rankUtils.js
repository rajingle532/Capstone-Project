export const parseRankLevel = (rankString) => {
  if (!rankString) return 1;
  if (typeof rankString === 'number') return Math.max(1, Math.min(8, rankString));

  // Extract number from "Plus 3" or count '+' symbols
  const match = rankString.match(/plus\s*(\d)/i);
  if (match) return parseInt(match[1], 10);

  const plusCount = (rankString.match(/\+/g) || []).length;
  if (plusCount > 0) return Math.min(8, plusCount);

  return 1;
};

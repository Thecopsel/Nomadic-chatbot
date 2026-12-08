import knowledge from '../data/felt-footwear-knowledge.json' with { type: 'json' };
export const normalize = text => text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const fallback = 'Энэ асуултад баталгаатай мэдээлэл одоогоор алга. Nomadicstep-ийн ажилтантай 9152 0402 дугаараар холбогдож тодруулаарай.';
export function answerFor(text) {
  const query = normalize(text);
  if (!query) return fallback;
  if (/^(сайн уу|сайн байна уу|hello|hi|sain uu|sain baina uu)$/.test(query)) return 'Сайн байна уу! Nomadicstep-ийн автомат туслах байна. Эсгий гутлын загвар, материал, размер, арчилгаа, захиалгын талаар асуугаарай.';
  // Deliberately conservative FAQ matching: avoid inventing business facts.
  const candidates = knowledge.records.map(record => {
    let score = 0;
    for (const phrase of [record.question, ...(record.aliases ?? [])]) {
      const key = normalize(phrase);
      if (key === query) score = Math.max(score, 100);
      else if (key.length >= 4 && (` ${query} `).includes(` ${key} `)) score = Math.max(score, 40 + key.length);
    }
    return {record, score};
  }).filter(x => x.score > 0).sort((a,b) => b.score - a.score);
  if (!candidates.length || (candidates[1] && candidates[1].score === candidates[0].score)) return fallback;
  const record = candidates[0].record;
  return record.answer + (record.requiresStaffConfirmation ? '\n\nБодит үнэ, сонголт, нөхцөлийг ажилтнаар баталгаажуулна: 9152 0402.' : '');
}

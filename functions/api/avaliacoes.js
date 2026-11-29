// Salvar como: functions/api/avaliacoes.js   (GET /api/avaliacoes) -> média e total de avaliações por card
import { json, T } from '../../lib/util.js';

export async function onRequestGet({ env }) {
  const { results } = await env.DB.prepare(
    `SELECT card_id, ROUND(AVG(nota),1) AS media, COUNT(*) AS total FROM ${T.av} GROUP BY card_id`).all();
  const out = {};
  for (const r of results) out[r.card_id] = { media: r.media, total: r.total };
  return json(out, 200, { 'cache-control': 'public, max-age=60' });
}

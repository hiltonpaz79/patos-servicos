// Salvar como: functions/api/avaliar.js   (POST /api/avaliar)  corpo JSON: { card_id, nota (1-5), dispositivo, website }
import { json, T, hashTexto, lerArquivoEstatico } from '../../lib/util.js';

const MAX_POR_IP_DIA = 60;       // total de gravações por IP em 24 h (todos os cards)
const MAX_VOTANTES_POR_IP = 5;   // dispositivos diferentes avaliando o mesmo card pelo mesmo IP

export async function onRequestPost({ request, env }) {
  // só aceita chamadas feitas a partir do próprio site
  const origem = request.headers.get('Origin');
  if (origem && new URL(origem).host !== new URL(request.url).host) return json({ erro: 'Origem não permitida.' }, 403);

  let c;
  try { c = await request.json(); } catch (_) { return json({ erro: 'Requisição inválida.' }, 400); }
  if (c.website) return json({ ok: true });                                  // honeypot anti-robô

  const cardId = String(c.card_id || '').slice(0, 80);
  const nota = Number(c.nota);
  const disp = String(c.dispositivo || '').slice(0, 64);
  if (!cardId || !Number.isInteger(nota) || nota < 1 || nota > 5) return json({ erro: 'Nota inválida.' }, 400);
  if (!/^[\w-]{8,64}$/.test(disp)) return json({ erro: 'Dispositivo inválido.' }, 400);

  // o card precisa existir e estar ativo
  let existe = false;
  if (cardId.startsWith('d1-')) {
    const r = await env.DB.prepare(
      `SELECT 1 FROM ${T.cad} WHERE id=? AND status IN ('ativo','arquivado')`).bind(cardId.slice(3)).first();
    existe = !!r;
  }
  if (!existe) {
    try {
      const cad = await lerArquivoEstatico(env, request, 'cadastros.json');
      existe = (cad.cadastros || []).some(x => x.id === cardId && x.ativo !== false);
    } catch (_) {}
  }
  if (!existe) return json({ erro: 'Card não encontrado.' }, 404);

  const ip = request.headers.get('CF-Connecting-IP') || '';
  const ipHash = await hashTexto(ip + '|av|' + T.av, 8);
  const votante = await hashTexto(ip + '|' + disp + '|' + T.av, 16);
  const agora = Date.now();
  const dia = agora - 24 * 3600 * 1000;

  const lim = await env.DB.prepare(
    `SELECT COUNT(*) n FROM ${T.av} WHERE ip_hash=? AND atualizado_em>?`).bind(ipHash, dia).first();
  if (lim.n >= MAX_POR_IP_DIA) return json({ erro: 'Muitas avaliações deste local hoje. Tente amanhã.' }, 429);

  const jaVotou = await env.DB.prepare(
    `SELECT 1 FROM ${T.av} WHERE card_id=? AND votante=?`).bind(cardId, votante).first();
  if (!jaVotou) {
    const v = await env.DB.prepare(
      `SELECT COUNT(*) n FROM ${T.av} WHERE card_id=? AND ip_hash=?`).bind(cardId, ipHash).first();
    if (v.n >= MAX_VOTANTES_POR_IP) return json({ erro: 'Este card já recebeu avaliações demais deste local.' }, 429);
  }

  await env.DB.prepare(
    `INSERT INTO ${T.av} (card_id, votante, ip_hash, nota, criado_em, atualizado_em) VALUES (?,?,?,?,?,?)
     ON CONFLICT(card_id, votante) DO UPDATE SET nota=excluded.nota, atualizado_em=excluded.atualizado_em`
  ).bind(cardId, votante, ipHash, nota, agora, agora).run();

  const r = await env.DB.prepare(
    `SELECT ROUND(AVG(nota),1) AS media, COUNT(*) AS total FROM ${T.av} WHERE card_id=?`).bind(cardId).first();
  return json({ ok: true, media: r.media, total: r.total, nota });
}

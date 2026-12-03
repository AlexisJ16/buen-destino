// Punto de entrada del Worker de Cloudflare.
//   POST /telegram   -> mensajes que manda Telegram (webhook)
//   GET  /           -> página en vivo del prototipo (y conecta el bot la primera vez)
//   GET  /setup      -> vuelve a conectar el bot con Telegram
//   GET  /api/estado -> cifras en vivo para la página
//   cada 5 minutos   -> cierre de las 2 p.m., recordatorios e informes

import { Cerebro } from './cerebro.js';
import { secretoWebhook } from './telegram.js';
import { paginaInicio, paginaConfiguracion } from './pagina.js';

export { Cerebro };

const NOMBRE_WORKER = 'buen-destino'; // igual al "name" de wrangler.jsonc
const cerebro = (env) => env.CEREBRO.get(env.CEREBRO.idFromName('buen-destino'));
const SEGURIDAD = { 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'x-frame-options': 'DENY' };
const html = (cuerpo, status = 200) => new Response(cuerpo, { status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', ...SEGURIDAD } });
const json = (datos) => new Response(JSON.stringify(datos), { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...SEGURIDAD } });

/** Compara sin filtrar por tiempo cuántos caracteres coinciden. */
function iguales(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

/**
 * Dirección pública con la que se conecta el webhook. Solo la dirección principal del Worker
 * (buen-destino.<subdominio>.workers.dev, un dominio propio o localhost en pruebas) puede
 * mover el webhook; cualquier otra devuelve null y no toca la conexión con Telegram.
 */
function origenPublico(url) {
  const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
  if (url.hostname.endsWith('.workers.dev') && url.hostname.split('.')[0] !== NOMBRE_WORKER) return null;
  return local ? url.origin : `https://${url.host}`;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const c = cerebro(env);

    if (url.pathname === '/telegram' && request.method === 'POST') {
      if (!env.BOT_TOKEN || !iguales(request.headers.get('x-telegram-bot-api-secret-token'), await secretoWebhook(env.BOT_TOKEN))) {
        return new Response('no autorizado', { status: 401 });
      }
      const update = await request.json().catch(() => null);
      if (update) await c.procesar(update);
      return new Response('ok');
    }

    if (request.method !== 'GET') return new Response('Método no permitido', { status: 405 });

    if (url.pathname === '/') {
      let aviso = null;
      const origen = origenPublico(url);
      if (env.BOT_TOKEN && origen) {
        const r = await c.configurar(origen);
        if (!r.ok) aviso = r.error;
      } else if (!env.BOT_TOKEN) {
        aviso = 'El bot aún no tiene su token de Telegram. Guárdalo como secreto BOT_TOKEN en Cloudflare y recarga esta página.';
      }
      return html(paginaInicio(await c.estadisticas(), aviso, origen || url.origin));
    }
    if (url.pathname === '/setup') {
      const origen = origenPublico(url);
      return html(paginaConfiguracion(origen ? await c.configurar(origen, true) : { ok: false, error: 'Abre /setup desde la dirección principal del bot.' }));
    }
    if (url.pathname === '/api/estado') return json(await c.estadisticas());
    if (url.pathname === '/salud') return new Response('ok');

    // Solo para las pruebas automáticas (MODO_PRUEBA=1): mover el reloj y forzar las tareas programadas.
    if (env.MODO_PRUEBA === '1' && url.pathname === '/prueba/reloj') return json({ ahora: await c.moverReloj(url.searchParams.get('ms')) });
    if (env.MODO_PRUEBA === '1' && url.pathname === '/prueba/tick') { await c.tick(); return json({ ok: true }); }

    return new Response('No encontrado', { status: 404 });
  },

  async scheduled(evento, env, ctx) {
    ctx.waitUntil(cerebro(env).tick());
  },
};

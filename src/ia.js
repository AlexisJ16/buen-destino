// Inteligencia artificial gratis de Cloudflare (Workers AI, 10.000 "neuronas" diarias sin costo).
// Se usa para dos cosas opcionales: entender notas de voz y leer la foto de la factura del mayorista.
// Si algo falla, el bot pide que lo escriban; nada del flujo principal depende de esto.

function base64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** Nota de voz -> texto ("Naranja, ocho kilos"). */
export async function transcribir(env, bytes) {
  if (!bytes) return null;
  if (!env.AI) {
    // En las pruebas automáticas no hay IA: el "audio" falso trae el texto.
    return env.MODO_PRUEBA === '1' ? new TextDecoder().decode(bytes) : null;
  }
  try {
    const r = await env.AI.run('@cf/openai/whisper-large-v3-turbo', {
      audio: base64(bytes),
      language: 'es',
      initial_prompt: 'Producto y kilos de una canasta de fruta o verdura. Ejemplo: naranja, 8 kilos.',
    });
    if (r?.text?.trim()) return r.text.trim();
  } catch (e) {
    console.log(`whisper-large-v3-turbo: ${e}`);
  }
  try {
    const r = await env.AI.run('@cf/openai/whisper', { audio: [...bytes] });
    if (r?.text?.trim()) return r.text.trim();
  } catch (e) {
    console.log(`whisper: ${e}`);
  }
  return null;
}

const INSTRUCCION_FACTURA =
  'Es la foto de una factura de compra de frutas y verduras de un mayorista en Colombia. ' +
  'Lee cada producto y los kilos comprados. Responde SOLO con JSON, sin texto extra, así: ' +
  '{"items":[{"producto":"naranja","kg":50}]}. Si la factura dice bultos o canastillas sin kilos, omite ese producto.';

function extraerItems(respuesta) {
  let texto = respuesta;
  if (respuesta && typeof respuesta === 'object') {
    if (Array.isArray(respuesta.items)) return respuesta.items;
    texto = respuesta.response ?? respuesta.result ?? respuesta.choices?.[0]?.message?.content ?? '';
    if (texto && typeof texto === 'object' && Array.isArray(texto.items)) return texto.items;
  }
  const m = String(texto || '').match(/\{[\s\S]*\}/);
  if (!m) return null;
  try {
    const j = JSON.parse(m[0]);
    return Array.isArray(j.items) ? j.items : null;
  } catch {
    return null;
  }
}

/** Foto de factura -> [{ producto, kg }] o null. */
export async function leerFactura(env, bytes) {
  if (!bytes) return null;
  if (!env.AI) {
    if (env.MODO_PRUEBA !== '1') return null;
    return extraerItems(new TextDecoder().decode(bytes));
  }
  const url = `data:image/jpeg;base64,${base64(bytes)}`;
  const intentos = [
    () => env.AI.run('@cf/meta/llama-4-scout-17b-16e-instruct', {
      messages: [{ role: 'user', content: [{ type: 'text', text: INSTRUCCION_FACTURA }, { type: 'image_url', image_url: { url } }] }],
      max_tokens: 800,
    }),
    () => env.AI.run('@cf/mistralai/mistral-small-3.1-24b-instruct', {
      messages: [{ role: 'user', content: [{ type: 'text', text: INSTRUCCION_FACTURA }, { type: 'image_url', image_url: { url } }] }],
      max_tokens: 800,
    }),
  ];
  for (const intento of intentos) {
    try {
      const items = extraerItems(await intento());
      const limpios = (items || [])
        .map((i) => ({ producto: String(i.producto || '').trim(), kg: Number(String(i.kg).replace(',', '.')) }))
        .filter((i) => i.producto && Number.isFinite(i.kg) && i.kg > 0);
      if (limpios.length) return limpios;
    } catch (e) {
      console.log(`Lectura de factura: ${e}`);
    }
  }
  return null;
}

// Precios al por mayor en Cali (SIPSA-DANE vía Agronegocios), los mismos del documento.
// Para cualquier otro producto se usa el promedio de esos tres: $2.400 el kilo.
// Cada frutería puede poner su propio precio con /precio tomate 2800.
export const PRECIOS_KG = {
  naranja: 1552,
  limon: 3796,
  'limon tahiti': 3796,
  guayaba: 1852,
};
export const PRECIO_PROMEDIO = 2400;

// Suscripción mensual (sección 2.5 y 3.2 del documento).
export const PLANES = { mediana: 30000, grande: 60000 };

export function precioKg(clave, propios = {}) {
  if (propios[clave]) return propios[clave];
  if (PRECIOS_KG[clave]) return PRECIOS_KG[clave];
  const primera = clave.split(' ')[0];
  if (propios[primera]) return propios[primera];
  if (PRECIOS_KG[primera]) return PRECIOS_KG[primera];
  return PRECIO_PROMEDIO;
}

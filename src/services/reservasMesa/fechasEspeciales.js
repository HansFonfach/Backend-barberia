// Fechas especiales y feriados de las reservas de mesa (pura, sin base de datos).
//
// Una fecha especial reemplaza el horario semanal SOLO ese día:
//  - abierto: true  → se reciben reservas con su propio horario de llegadas
//                     (ej. abrir los lunes 14, 21 y 28 de diciembre).
//  - abierto: false → ese día no se reciben reservas aunque el horario
//                     semanal diga que se abre.
//
// Feriados: si el local tiene "cerrar los feriados" (por defecto sí), los
// feriados quedan cerrados salvo que se abran con una fecha especial.
// `config.feriados` (fechas "YYYY-MM-DD") lo agrega cargarConfigMesa.js.
//
// Los bloqueos siguen funcionando igual por encima de esto.
import { esFechaValida, esHoraValida, minutosDeHora, diaSemana } from "./tiempo.js";
import { limpiarTexto } from "./utilidades.js";

/** La fecha especial de ese día (o null). */
export const fechaEspecialDe = (config, fecha) =>
  (config?.fechasEspeciales || []).find((f) => f.fecha === fecha) || null;

/** Horario semanal de ese día de la semana (o null). */
export const horarioSemanalDe = (config, fecha) =>
  (config?.horario || []).find((h) => h.dia === diaSemana(fecha)) || null;

/** ¿El local cierra los feriados? (por defecto sí; las configs antiguas no traen el campo) */
export const cierraFeriados = (config) => config?.feriadosCerrados !== false;

export const esFeriado = (config, fecha) => (config?.feriados || []).includes(fecha);

/** Feriado que queda cerrado por la regla general (sin fecha especial que lo abra). */
export const cerradoPorFeriado = (config, fecha) =>
  cierraFeriados(config) && esFeriado(config, fecha) && !fechaEspecialDe(config, fecha);

/**
 * Cómo queda un día: { abierto, desde, hasta, especial, esFeriado,
 * cerradoPorFeriado, abiertoNormal, desdeNormal, hastaNormal }.
 * "Normal" es lo que diría el horario semanal de ese día de la semana.
 */
export const estadoDelDia = (config, fecha) => {
  const semanal = horarioSemanalDe(config, fecha);
  const especial = fechaEspecialDe(config, fecha);
  const porFeriado = cerradoPorFeriado(config, fecha);
  const fuente = especial || (porFeriado ? null : semanal);
  return {
    abierto: !!fuente?.abierto,
    desde: fuente?.abierto ? fuente.desde : null,
    hasta: fuente?.abierto ? fuente.hasta : null,
    especial,
    esFeriado: esFeriado(config, fecha),
    cerradoPorFeriado: porFeriado,
    abiertoNormal: !!semanal?.abierto,
    desdeNormal: semanal?.abierto ? semanal.desde : null,
    hastaNormal: semanal?.abierto ? semanal.hasta : null,
  };
};

/** @returns {{datos:object} | {error:string}} */
export const validarFechaEspecial = (fecha, body = {}) => {
  if (!esFechaValida(fecha)) return { error: "Fecha inválida" };
  const abierto = body.abierto === true || body.abierto === "true";
  const motivo = limpiarTexto(body.motivo, 120);

  if (!abierto) return { datos: { fecha, abierto: false, desde: null, hasta: null, motivo } };

  if (!esHoraValida(body.desde) || !esHoraValida(body.hasta)) {
    return { error: "Indica la primera y la última hora de llegada de ese día" };
  }
  if (minutosDeHora(body.hasta) < minutosDeHora(body.desde)) {
    return { error: "La última llegada no puede ser antes de la primera" };
  }
  return { datos: { fecha, abierto: true, desde: body.desde, hasta: body.hasta, motivo } };
};

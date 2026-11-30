// Carga la configuración de reservas de mesa de un local junto con las fechas
// de los feriados (para cerrarlos por defecto, ver fechasEspeciales.js).
import ConfiguracionReservasMesa from "../../models/configuracionReservasMesa.model.js";
import Feriado from "../../models/feriados.js";
import { fechaChile, hoyChile, sumarDias, instante } from "./tiempo.js";

// Los feriados son los mismos para toda la plataforma y cambian muy poco:
// se guardan en memoria unos minutos para no consultarlos en cada reserva.
const DURACION_CACHE_MS = 10 * 60 * 1000;
let cache = { hasta: 0, fechas: [] };

/** Fechas ("YYYY-MM-DD", día de Chile) de los feriados activos de los próximos meses. */
export const fechasFeriado = async () => {
  if (Date.now() < cache.hasta) return cache.fechas;
  const hoy = hoyChile();
  const feriados = await Feriado.find({
    activo: true,
    fecha: {
      $gte: instante(sumarDias(hoy, -1), "00:00").toDate(),
      $lte: instante(sumarDias(hoy, 400), "23:59").toDate(),
    },
  })
    .select("fecha")
    .lean();
  cache = { hasta: Date.now() + DURACION_CACHE_MS, fechas: feriados.map((f) => fechaChile(f.fecha)) };
  return cache.fechas;
};

/** Configuración del local (lean) con `feriados`, o null si aún no configura. */
export const cargarConfigMesa = async (empresaId) => {
  const [config, feriados] = await Promise.all([
    ConfiguracionReservasMesa.findOne({ empresa: empresaId }).lean(),
    fechasFeriado().catch((e) => {
      console.error("❌ No se pudieron leer los feriados para reservas de mesa:", e.message);
      return [];
    }),
  ]);
  return config ? { ...config, feriados } : null;
};

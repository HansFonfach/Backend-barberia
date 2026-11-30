// services/feriadosChile.js
//
// Carga los feriados de Chile de un año desde la API pública Nager.Date
// (https://date.nager.at) al catálogo compartido de feriados. Es la misma
// fuente que se usaba antes, con dos cambios:
//  - Se puede elegir el año (antes solo el año en curso).
//  - Solo se cargan los feriados NACIONALES. Los regionales (ej. uno que es
//    solo de Arica o de Ñuble) no se cargan, porque cerrarían a todos los
//    negocios del país. Si alguno regional ya estaba cargado, se informa
//    para revisarlo a mano (no se toca solo).
// Es idempotente: si el feriado ya existe ese día, solo actualiza el nombre.
import axios from "axios";
import dayjs from "dayjs";
import utc from "dayjs/plugin/utc.js";
import timezone from "dayjs/plugin/timezone.js";
import Feriado from "../models/feriados.js";

dayjs.extend(utc);
dayjs.extend(timezone);

const ZONA = "America/Santiago";

const rangoDiaChile = (fechaStr) => ({
  $gte: dayjs.tz(fechaStr, "YYYY-MM-DD", ZONA).startOf("day").toDate(),
  $lte: dayjs.tz(fechaStr, "YYYY-MM-DD", ZONA).endOf("day").toDate(),
});

/**
 * @returns {{ anio, nuevos, actualizados, regionalesOmitidos: string[], regionalesYaCargados: string[] }}
 */
export const cargarFeriadosDeAnio = async (anio) => {
  const { data } = await axios.get(`https://date.nager.at/api/v3/PublicHolidays/${anio}/CL`, {
    timeout: 15000,
  });
  if (!Array.isArray(data)) throw new Error("Respuesta inesperada de la API de feriados");

  const resumen = { anio, nuevos: 0, actualizados: 0, regionalesOmitidos: [], regionalesYaCargados: [] };
  const fechasNacionales = new Set(data.filter((f) => f.global !== false).map((f) => f.date));

  for (const f of data) {
    const nombre = f.localName || f.name;
    const existe = await Feriado.findOne({ fecha: rangoDiaChile(f.date) });

    // Regional (no aplica a todo el país): no se carga
    if (f.global === false) {
      if (fechasNacionales.has(f.date)) continue; // ese día igual hay uno nacional
      resumen.regionalesOmitidos.push(`${f.date} ${nombre}`);
      if (existe?.activo) resumen.regionalesYaCargados.push(`${f.date} ${existe.nombre}`);
      continue;
    }

    if (existe) {
      if (existe.nombre !== nombre) {
        existe.nombre = nombre;
        await existe.save();
        resumen.actualizados += 1;
      }
      continue;
    }

    // Mediodía UTC = mismo día en Chile (igual que se guardaban antes)
    await Feriado.create({ fecha: new Date(`${f.date}T12:00:00.000Z`), nombre, activo: true });
    resumen.nuevos += 1;
  }

  return resumen;
};

/** Año en curso y el siguiente (para tener siempre cargado el año que viene). */
export const cargarFeriadosActualYSiguiente = async () => {
  const anio = dayjs().tz(ZONA).year();
  const resultados = [];
  for (const a of [anio, anio + 1]) {
    try {
      resultados.push(await cargarFeriadosDeAnio(a));
    } catch (e) {
      // La API puede no tener aún el año siguiente: se reintenta el próximo mes
      resultados.push({ anio: a, error: e.message });
    }
  }
  return resultados;
};

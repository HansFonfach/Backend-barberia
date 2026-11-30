import cron from "node-cron";
import { cargarFeriadosActualYSiguiente } from "../services/feriadosChile.js";

// Feriados de Chile: se cargan solos el año en curso y el siguiente.
//  - Un minuto después de arrancar el servidor (así un deploy deja el año
//    nuevo cargado al tiro).
//  - El día 1 de cada mes a las 05:10 (hora de Chile), por si la API
//    publica cambios o el año siguiente aún no estaba disponible.
const cargar = async () => {
  try {
    const resultados = await cargarFeriadosActualYSiguiente();
    for (const r of resultados) {
      if (r.error) {
        console.warn(`⚠️ Feriados ${r.anio}: no se pudieron cargar (${r.error})`);
        continue;
      }
      console.log(`📅 Feriados ${r.anio}: ${r.nuevos} nuevo(s), ${r.actualizados} actualizado(s)`);
      if (r.regionalesYaCargados.length) {
        console.warn(
          `⚠️ Feriados regionales activos (cierran a todos los negocios), revisarlos: ${r.regionalesYaCargados.join(" | ")}`,
        );
      }
    }
  } catch (e) {
    console.error("❌ Cron de feriados:", e.message);
  }
};

export const iniciarCronFeriados = () => {
  setTimeout(cargar, 60 * 1000);
  cron.schedule("10 5 1 * *", cargar, { timezone: "America/Santiago" });
};

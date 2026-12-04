import cron from "node-cron";
import { enviarSaludosCumpleanos, enviarResumenesMensuales } from "../services/reservasMesa/automatizaciones.js";

// Reservas de mesa:
//  - Todos los días a las 10:05 (Chile): saludos de cumpleaños.
//  - El día 1 de cada mes a las 09:10 (Chile): resumen del mes anterior al dueño.
export const iniciarCronAutomatizacionesMesa = () => {
  cron.schedule(
    "5 10 * * *",
    async () => {
      try {
        const n = await enviarSaludosCumpleanos();
        if (n) console.log(`🎂 Saludos de cumpleaños (mesas) enviados: ${n}`);
      } catch (e) {
        console.error("❌ Cron cumpleaños (mesas):", e.message);
      }
    },
    { timezone: "America/Santiago" },
  );

  cron.schedule(
    "10 9 1 * *",
    async () => {
      try {
        const n = await enviarResumenesMensuales();
        console.log(`📊 Resúmenes del mes (mesas) enviados: ${n}`);
      } catch (e) {
        console.error("❌ Cron resumen mensual (mesas):", e.message);
      }
    },
    { timezone: "America/Santiago" },
  );
};

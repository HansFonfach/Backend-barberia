// scripts/corregirDuracionSuscripciones.js
//
// Corrige UNA VEZ las suscripciones que quedaron con la duración vieja de su
// plan (ej. se suscribieron a "La Santa Dupla" cuando duraba 30 días y
// después el plan pasó a 40), incluidas las suscripciones antiguas con el
// mismo nombre de plan. Desde ahora esto se hace solo al editar el plan;
// este script es para las que quedaron mal antes del cambio.
//
// Usa la MONGO_URI del .env (no se escriben credenciales aquí).
//
//   Ver qué cambiaría (no modifica nada):
//     node scripts/corregirDuracionSuscripciones.js
//   Ver también a quiénes NO se toca y por qué:
//     node scripts/corregirDuracionSuscripciones.js --detalle
//   Aplicar los cambios:
//     node scripts/corregirDuracionSuscripciones.js --aplicar
//   Solo un negocio (por su slug):
//     node scripts/corregirDuracionSuscripciones.js --negocio lasantabarberia --aplicar
import "dotenv/config";
import mongoose from "mongoose";
import PlanSuscripcion from "../src/models/planSuscripcion.model.js";
import Empresa from "../src/models/empresa.model.js";
import "../src/models/usuario.model.js";
import "../src/models/reserva.model.js";
import { ajustarDuracionSuscripcionesDePlan } from "../src/utils/ajustarDuracionSuscripciones.js";

const args = process.argv.slice(2);
const aplicar = args.includes("--aplicar");
const detalle = args.includes("--detalle");
const iNegocio = args.indexOf("--negocio");
const slugNegocio = iNegocio >= 0 ? args[iNegocio + 1] : null;

const fecha = (d) => new Date(d).toLocaleDateString("es-CL", { timeZone: "America/Santiago" });

const main = async () => {
  if (!process.env.MONGO_URI) {
    console.error("Falta MONGO_URI en el .env");
    process.exit(1);
  }
  await mongoose.connect(process.env.MONGO_URI);

  const filtro = {};
  if (slugNegocio) {
    const empresa = await Empresa.findOne({ slug: slugNegocio }).select("_id nombre");
    if (!empresa) {
      console.error(`No existe un negocio con slug "${slugNegocio}"`);
      process.exit(1);
    }
    filtro.empresa = empresa._id;
  }

  const planes = await PlanSuscripcion.find(filtro);
  console.log(aplicar ? "== APLICANDO CAMBIOS ==" : "== PRUEBA (no se modifica nada; usa --aplicar) ==");

  let total = 0;
  for (const plan of planes) {
    const filas = await ajustarDuracionSuscripcionesDePlan(plan, { aplicar, incluirOmitidas: detalle });
    if (!filas.length) continue;
    console.log(`\nPlan "${plan.nombre}" (${plan.duracionDias} días)`);
    for (const f of filas) {
      const quien = `${f.usuario}${f.antigua ? " [antigua]" : ""}`;
      const fechas = `inicio ${fecha(f.fechaInicio)} · vence ${fecha(f.finAntes)}`;
      if (f.accion === "sin cambios") {
        console.log(`  - ${quien}: ${fechas} — no se toca: ${f.motivo}`);
      } else {
        console.log(`  ✔ ${quien}: ${fechas} → ${fecha(f.finNuevo)} (${f.accion})`);
        total += 1;
      }
    }
  }

  console.log(`\n${total} suscripción(es) ${aplicar ? "corregidas" : "por corregir"}.`);
  await mongoose.disconnect();
};

main().catch(async (e) => {
  console.error(e);
  await mongoose.disconnect();
  process.exit(1);
});

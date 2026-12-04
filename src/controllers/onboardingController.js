// controllers/onboardingController.js
//
// Asistente de primer ingreso del panel (wizard): lo ven los negocios NUEVOS
// (registroPublicoEmpresa marca onboarding.pendiente) la primera vez que
// entra el admin. Los negocios que ya existían no lo ven (no tienen la marca).
//
// El asistente guarda de verdad usando los endpoints de siempre (empresa,
// profesionales, servicios, horarios). Acá solo se guarda en qué quedó
// (pendiente / omitido / completado) y un resumen de lo que ya está listo
// para retomarlo donde quedó.
import Empresa from "../models/empresa.model.js";
import Usuario from "../models/usuario.model.js";
import Servicio from "../models/servicio.model.js";
import Horario from "../models/horario.model.js";

// Rubros que no se configuran con servicios/profesionales/horarios: tienen
// su propia configuración y el asistente solo los lleva a ella
const TIPO_POR_RUBRO = { restaurante: "restaurante", cancha: "cancha", gimnasio: "gimnasio" };

export const tipoAsistente = (empresa) => TIPO_POR_RUBRO[empresa?.rubro] || "servicios";

const resumenDe = async (empresa) => {
  const profesionales = await Usuario.find({
    empresa: empresa._id,
    rol: "barbero",
    atiendeClientes: { $ne: false },
    estado: { $ne: "inactivo" },
  })
    .select("_id")
    .lean();
  const ids = profesionales.map((p) => p._id);
  const [servicios, conHorario] = await Promise.all([
    Servicio.countDocuments({ empresa: empresa._id }),
    ids.length ? Horario.distinct("barbero", { barbero: { $in: ids } }) : [],
  ]);
  return {
    negocio: !!(empresa.direccion && empresa.telefono),
    profesionales: ids.length,
    servicios,
    profesionalesConHorario: conHorario.length,
  };
};

const respuesta = async (empresa) => ({
  mostrar: empresa.onboarding?.pendiente === true,
  omitido: empresa.onboarding?.omitido === true,
  tipo: tipoAsistente(empresa),
  rubro: empresa.rubro,
  resumen: await resumenDe(empresa),
});

/** GET /empresa/onboarding */
export const estadoOnboarding = async (req, res) => {
  try {
    const empresa = await Empresa.findById(req.usuario.empresaId)
      .select("rubro direccion telefono onboarding")
      .lean();
    if (!empresa) return res.status(404).json({ message: "Empresa no encontrada" });
    return res.json(await respuesta(empresa));
  } catch (error) {
    console.error("❌ Onboarding (estado):", error);
    return res.status(500).json({ message: "Error al leer el asistente" });
  }
};

/** PATCH /empresa/onboarding  { accion: "omitir" | "retomar" | "completar" } */
export const actualizarOnboarding = async (req, res) => {
  try {
    const { accion } = req.body || {};
    const cambios = {
      omitir: { "onboarding.omitido": true },
      retomar: { "onboarding.omitido": false },
      completar: { "onboarding.pendiente": false, "onboarding.omitido": false, "onboarding.completadoEn": new Date() },
    }[accion];
    if (!cambios) return res.status(400).json({ message: "Acción inválida" });

    const empresa = await Empresa.findByIdAndUpdate(req.usuario.empresaId, { $set: cambios }, { new: true })
      .select("rubro direccion telefono onboarding")
      .lean();
    if (!empresa) return res.status(404).json({ message: "Empresa no encontrada" });
    return res.json(await respuesta(empresa));
  } catch (error) {
    console.error("❌ Onboarding (actualizar):", error);
    return res.status(500).json({ message: "Error al guardar el asistente" });
  }
};

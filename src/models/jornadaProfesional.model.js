import mongoose from "mongoose";

const { Schema } = mongoose;

/**
 * Jornada por fecha de un profesional (módulo "sucursales"): "el sábado 10
 * atiendo en Viña de 10:00 a 19:00". Ese día REEMPLAZA su horario semanal
 * (como un horario puntual). Pensado para profesionales que rotan entre
 * ciudades por fechas y no con un horario fijo por día de la semana.
 *
 * Un profesional atiende en una sola sucursal por día (una jornada por fecha).
 */
const JornadaProfesionalSchema = new Schema(
  {
    empresa: { type: Schema.Types.ObjectId, ref: "Empresa", required: true, index: true },
    barbero: { type: Schema.Types.ObjectId, ref: "Usuario", required: true },
    fecha: { type: String, required: true }, // "YYYY-MM-DD", día de Chile
    sucursal: { type: Schema.Types.ObjectId, ref: "Sucursal", required: true },
    horaInicio: { type: String, required: true }, // "10:00"
    horaFin: { type: String, required: true }, // "19:00"
    colacionInicio: { type: String, default: null },
    colacionFin: { type: String, default: null },
    duracionBloque: { type: Number, default: 30 }, // cada cuántos minutos se ofrecen horas
    nota: { type: String, default: "", trim: true, maxlength: 120 },
  },
  { timestamps: true },
);

JornadaProfesionalSchema.index({ barbero: 1, fecha: 1 }, { unique: true });

export default mongoose.model("JornadaProfesional", JornadaProfesionalSchema, "jornadasProfesional");

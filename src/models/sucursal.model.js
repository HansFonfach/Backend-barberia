import mongoose from "mongoose";

const { Schema } = mongoose;

/**
 * Sucursal de un negocio (módulo "sucursales"). La crea y edita el mismo
 * negocio desde su panel, hasta el límite de su plan (empresa.limiteSucursales).
 *
 * Compatibilidad: los horarios, servicios y reservas que no tienen sucursal
 * pertenecen a la sucursal principal. Mientras el negocio no tenga el módulo
 * activo o no tenga ninguna sucursal activa, todo funciona como antes.
 */
const SucursalSchema = new Schema(
  {
    empresa: { type: Schema.Types.ObjectId, ref: "Empresa", required: true, index: true },
    nombre: { type: String, required: true, trim: true, maxlength: 60 },
    // Para el link de la página pública: /:slugEmpresa/reservar?sucursal=vina
    slug: { type: String, required: true, trim: true, lowercase: true, maxlength: 60 },
    direccion: { type: String, default: "", trim: true, maxlength: 160 },
    comuna: { type: String, default: "", trim: true, maxlength: 60 },
    ciudad: { type: String, default: "", trim: true, maxlength: 60 },
    mapaUrl: { type: String, default: "", trim: true, maxlength: 500 },
    telefono: { type: String, default: "", trim: true, maxlength: 25 },
    indicaciones: { type: String, default: "", trim: true, maxlength: 400 },
    principal: { type: Boolean, default: false },
    activa: { type: Boolean, default: true },
    orden: { type: Number, default: 0 },
  },
  { timestamps: true },
);

SucursalSchema.index({ empresa: 1, slug: 1 }, { unique: true });

export default mongoose.model("Sucursal", SucursalSchema, "sucursales");

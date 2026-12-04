import mongoose from "mongoose";

const { Schema } = mongoose;

const ReservaSchema = new Schema(
  {
    empresa: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Empresa",
      required: true,
    },
    cliente: {
      type: Schema.Types.ObjectId,
      ref: "Usuario",
      required: false,
    },
    invitado: {
      nombre: { type: String },
      telefono: { type: String },
      email: { type: String },
      token: { type: String }, // UUID único para acceder/cancelar
    },
    barbero: { type: Schema.Types.ObjectId, ref: "Usuario", required: true },
    servicio: { type: Schema.Types.ObjectId, ref: "Servicio", required: true },

    fecha: { type: Date, required: true }, // inicio real
    duracion: { type: Number, required: true }, // ⬅️ NUEVO (minutos)

    estado: {
      type: String,
      enum: [
        "pendiente",
        "confirmada",
        "cancelada",
        "completada",
        "no_asistio",
        "reagendada",
      ],
      default: "pendiente",
    },

    reagendamiento: {
      reagendadaDe: {
        type: Schema.Types.ObjectId,
        ref: "Reserva",
        default: null,
      }, // ID de la reserva original
      fechaAnterior: { type: Date, default: null }, // fecha antes del cambio
      reagendadaEn: { type: Date, default: null }, // cuándo se hizo el cambio
      reagendadaPor: {
        type: Schema.Types.ObjectId,
        ref: "Usuario",
        default: null,
      }, // admin que lo hizo
    },

    abono: {
      requerido: { type: Boolean, default: false },
      monto: { type: Number, default: 0 },
      tipoCalculo: {
        type: String,
        enum: ["fijo", "porcentaje"],
        default: "fijo",
      },
      porcentajeAplicado: { type: Number, default: 0 },

      estado: {
        type: String,
        enum: ["pendiente", "pagado", "rechazado"],
        default: "pendiente",
      },

      controlClinico: {
        type: Schema.Types.ObjectId,
        ref: "ControlNutricional",
        default: null,
      },
      metodo: {
        type: String,
        enum: ["transferencia", "mercadopago", "webpay", "efectivo"],
        default: "transferencia",
      },
      comprobante: {
        url: String,
        publicId: String,
      },
      transaccion: {
        proveedor: String,
        idTransaccion: String,
        estadoPago: String,
        montoPagado: Number,
        moneda: { type: String, default: "CLP" },
        fechaPago: Date,
        respuestaProveedor: Schema.Types.Mixed,
      },
      pagadoEn: Date,
    },

    // pagos[] queda igual que antes, sin tocar
    pagos: [
      {
        tipo: { type: String, enum: ["abono", "pago_total", "saldo"] },
        monto: Number,
        metodo: String,
        estado: String,
        proveedor: String,
        idTransaccion: String,
        fechaPago: Date,
      },
    ],

    puntosOtorgados: { type: Number, default: 10 },
    puntosSumados: { type: Boolean, default: false },

    fechaRecordatorio: { type: Date },

    confirmacionUsuario: { type: Boolean, default: false },
    fechaConfirmacion: { type: Date },

    motivoCancelacion: { type: String },
    cancelToken: {
      type: String,
      default: null,
    },
    cancelTokenExpira: {
      type: Date,
    },

    recordatorioEnviado: { type: Boolean, default: false }, // 24h — ya existe
    recordatorio3hEnviado: { type: Boolean, default: false }, // 3h — ya existe
    whatsappBotonesEnviado: { type: Boolean, default: false }, // 🆕 flag independiente para el whatsapp con botones

    confirmacionAsistencia: {
      solicitada: { type: Boolean, default: false },
      respondida: { type: Boolean, default: false },
      respuesta: { type: String, enum: ["confirma", "cancela"], default: null },
      token: { type: String, default: null }, // para el link del correo
      enviadaEn: { type: Date },
      respondidaEn: { type: Date },
    },
    confirmacionAsistenciaEnviada: { type: Boolean, default: false }, // flag para el cron

    // 🆕 Confirmación vía WhatsApp con botones (3h antes) — independiente del correo
    confirmacionAsistenciaWhatsapp: {
      solicitada: { type: Boolean, default: false },
      respondida: { type: Boolean, default: false },
      respuesta: { type: String, enum: ["confirma", "cancela"], default: null },
      token: { type: String, default: null }, // para el botón de WhatsApp
      enviadaEn: { type: Date },
      respondidaEn: { type: Date },
    },

    // SNAPSHOT DEL SERVICIO
    servicioSnapshot: {
      nombre: String,
      precio: Number,
      duracion: Number,
    },

    // Módulo "sucursales": dónde es la atención (null en negocios sin
    // sucursales). La copia sirve para correos/avisos aunque después se
    // edite o desactive la sucursal.
    sucursal: { type: Schema.Types.ObjectId, ref: "Sucursal", default: null },
    sucursalSnapshot: {
      nombre: String,
      direccion: String,
      comuna: String,
      ciudad: String,
      mapaUrl: String,
    },

    // PRODUCTOS VENDIDOS
    productos: [
      {
        producto: {
          type: Schema.Types.ObjectId,
          ref: "Producto",
        },

        // snapshot histórico
        nombre: String,
        precio: Number,
        categoria: String,

        cantidad: {
          type: Number,
          default: 1,
        },

        subtotal: Number,
      },
    ],

    extras: [
      {
        // Referencia opcional a un catálogo de extras (si lo creas después)
        extra: {
          type: Schema.Types.ObjectId,
          ref: "Extra",
          default: null,
        },

        // Snapshot histórico (igual que productos)
        nombre: { type: String, required: true }, // "Diseño de uñas", "Degradado", etc.
        precio: { type: Number, required: true },
        categoria: { type: String }, // "Diseño", "Tratamiento", etc.

        cantidad: { type: Number, default: 1 },

        subtotal: { type: Number }, // precio * cantidad
      },
    ],

    totalExtras: {
      type: Number,
      default: 0,
    },

    cuidadosEnviados: {
      type: Boolean,
      default: false,
    },

    // OBSERVACIÓN FINAL
    observacionFinal: {
      type: String,
      trim: true,
      default: "",
    },

    // TOTALES
    totalServicio: {
      type: Number,
      default: 0,
    },

    totalProductos: {
      type: Number,
      default: 0,
    },

    totalFinal: {
      type: Number,
      default: 0,
    },

    finalizadaEn: {
      type: Date,
      default: null,
    },

    // Código de descuento aplicado al reservar (opcional). Guarda un resumen
    // para que la reserva conserve su precio aunque el código se edite o
    // borre después. Los usos de un código se cuentan desde acá.
    codigoDescuento: {
      codigoId: { type: Schema.Types.ObjectId, ref: "CodigoDescuento" },
      codigo: String,
      tipo: { type: String, enum: ["porcentaje", "monto"] },
      valor: Number,
      precioOriginal: Number,
      descuentoAplicado: Number,
    },

    // Giftcard usada al reservar (opcional). Lo usado de una giftcard se
    // calcula desde acá (sin contar canceladas ni reagendadas).
    giftcard: {
      giftcardId: { type: Schema.Types.ObjectId, ref: "GiftCard" },
      codigo: String,
      tipo: { type: String, enum: ["servicio", "monto"] },
      montoAplicado: Number,
      precioOriginal: Number,
    },

    descuento: {
      activo: {
        type: Boolean,
        default: false,
      },
      porcentaje: {
        type: Number,
        min: 0,
        max: 100,
        default: 0,
      },
      descripcion: {
        type: String,
        default: null, // ej: "Descuento invierno"
      },
      fechaFin: {
        type: Date,
        default: null, // null = sin fecha de término, se apaga manualmente con "activo"
      },
    },
  },

  { timestamps: true },
);

ReservaSchema.virtual("montoTotalReserva").get(function () {
  const totalServicio =
    this.totalServicio || this.servicioSnapshot?.precio || 0;
  const totalProductos = this.totalProductos || 0;
  const totalExtras = this.totalExtras || 0;

  return totalServicio + totalProductos + totalExtras;
});

ReservaSchema.virtual("montoPendiente").get(function () {
  const abonado = this.abono?.estado === "pagado" ? this.abono.monto || 0 : 0;

  const pendiente = this.montoTotalReserva - abonado;
  return pendiente > 0 ? pendiente : 0;
});

// 👇 ESTO es lo nuevo que falta agregar
ReservaSchema.set("toJSON", { virtuals: true });
ReservaSchema.set("toObject", { virtuals: true });

ReservaSchema.index({ barbero: 1, fecha: 1, estado: 1 });
ReservaSchema.index({ "codigoDescuento.codigoId": 1 }, { sparse: true });
ReservaSchema.index({ "giftcard.giftcardId": 1 }, { sparse: true });
ReservaSchema.index({ empresa: 1, fecha: 1 });

export default mongoose.model("Reserva", ReservaSchema);

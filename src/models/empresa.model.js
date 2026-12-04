import mongoose from "mongoose";

const EmpresaSchema = new mongoose.Schema({
  rutEmpresa: {
    type: String,
  },
  nombre: {
    type: String,
    required: true,
  },
  slug: {
    type: String,
    required: true,
    unique: true,
  },

  moduloProductos: { type: Boolean, default: false },

  rubro: {
    type: String,
    required: true,
    enum: [
      // Belleza (lo que ya tienes)
      "barberia",
      "peluqueria",
      "salon_belleza",
      "salon de belleza",
      "spa",
      "centro_estetica",
      // Salud (nuevo)
      "nutricion",
      "kinesiologia",
      "psicologia",
      "medicina_general",
      // Deporte (nuevo)
      "gimnasio",
      // Gastronomía: bar / restaurante (módulo reservasMesas)
      "restaurante",
      // Deporte: arriendo de canchas (módulo canchas)
      "cancha",
      // Genérico
      "otros",
    ],
  },
  tipo: {
    type: String,
    enum: [
      "barberia",
      "peluqueria",
      "salon_belleza",
      "spa",
      "centro_estetica",
      "gimnasio",
      "otros",
    ],
  },

  // Módulos activos para esta empresa
  modulos: {
    fichaClinica: { type: Boolean, default: false }, // nutrición, kinesi, etc.
    historialControles: { type: Boolean, default: false },
    planAlimentario: { type: Boolean, default: false }, // específico nutrición
    examenesLab: { type: Boolean, default: false },
    clasesGrupales: { type: Boolean, default: false }, // gimnasios/boxes: clases con cupo
    entrenamientoPersonal: { type: Boolean, default: false }, // bitácora de entrenamiento libre + sugerencia del día (uso personal, no depende de clasesGrupales)
    reservasMesas: { type: Boolean, default: false }, // bares/restaurantes: reservas de mesa por sector con control de capacidad
    canchas: { type: Boolean, default: false }, // recintos deportivos: arriendo de cancha completa o media, por hora
    sucursales: { type: Boolean, default: false }, // un negocio que atiende en varias sucursales (ver models/sucursal.model.js)
    // En el futuro puedes agregar: recetas, derivaciones, etc.
  },

  estado: {
    type: String,
    enum: ["activo", "inactivo"],
    default: "activo",
  },
  logo: {
    type: String,
    default: null,
  },

  descripcion: String,
  direccion: String,
  // Directorio público (agendafonfach.cl/negocios/<ciudad>/<rubro>)
  ciudad: { type: String, trim: true, default: "" },
  directorioVisible: { type: Boolean, default: true },
  telefono: String,
  correo: String,
  horarios: String,

  redes: {
    instagram: String,
    facebook: String,
    tiktok: String,
    youtube: String,
  },

  // ====== CONFIGURACIÓN VISUAL ======
  configuracion: {
    modoOscuro: { type: Boolean, default: false },
    compacto: { type: Boolean, default: false },
    mostrarLogo: { type: Boolean, default: true },
    mostrarEstadisticas: { type: Boolean, default: true },
    tipoHero: {
      type: String,
      enum: ["centrado", "split", "minimal"],
      default: "centrado",
    },
    fuente: { type: String, default: "default" },
    borderRadius: { type: String, default: "24px" },
    usaHorasAncla: { type: Boolean, default: false },
    // Estilo de la página pública (LandingNegocio): auto | claro | oscuro | barberia
    estiloPagina: { type: String, enum: ["auto", "claro", "oscuro", "barberia"], default: "auto" },
  },

  configuracionRubro: {
    // Para rubros de salud
    salud: {
      especialidad: { type: String }, // "nutrición deportiva", "clínica", etc.
      requiereNumColegiado: { type: Boolean, default: false },
      duracionControlDefault: { type: Number, default: 45 }, // minutos
    },
    // Para rubros de belleza (ya los manejas, pero lo explicitamos)
    belleza: {
      usaProductos: { type: Boolean, default: false },
      usaFidelizacion: { type: Boolean, default: false },
    },
  },

  colores: {
    primario: String, // ✅ ya tienes — botones, íconos, badges
    secundario: String, // ✅ ya tienes — acento (dorado en Danails)
    fondo: String, // ✅ ya tienes — backgroundColor general
    texto: String, // ✅ ya tienes — textDark
    textoMuted: String, // ✅ ya tienes — subtítulos
    heroBg: String, // ✅ ya tienes — gradiente del hero
    heroEsClaro: Boolean, // ✅ ya tienes — controla variant light/dark
    acento: String, // ✅ ya tienes

    // 👇 estos te faltan para completar el tema
    primarioLight: String, // fondo de cards y badges
    primarioDark: String, // hover de botones
    softBg: String, // fondo de secciones alternadas
  },

  creadoEn: {
    type: Date,
    default: Date.now,
  },

  permiteSuscripcion: {
    type: Boolean,
    default: false,
  },
  diasMostradosCalendario: {
    type: Number,
    default: 15,
  },
  envioNotificacionReserva: { type: Boolean, default: false },
  // Dentro de lo anterior: si además del WhatsApp se avisa por correo al
  // profesional / al local (nueva reserva y cancelación). Se puede apagar
  // para no recibir el mismo aviso dos veces.
  notificacionReservaCorreo: { type: Boolean, default: true },

  pagos: {
    requiereAbono: { type: Boolean, default: false },
    tipoAbono: {
      type: String,
      enum: ["fijo", "porcentaje"],
      default: "fijo",
    },
    montoAbonoFijo: { type: Number, default: 0 }, // si tipoAbono === "fijo"
    porcentajeAbono: { type: Number, default: 0 }, // si tipoAbono === "porcentaje"
    transferencia: {
      banco: { type: String, default: "" },
      tipoCuenta: { type: String, default: "" },
      numeroCuenta: { type: String, default: "" },
      titular: { type: String, default: "" },
      rut: { type: String, default: "" },
      correo: { type: String, default: "" },
    },
  },

  // Giftcards (Servicios → Giftcards). Ver utils/giftcards.js
  giftcards: {
    activa: { type: Boolean, default: false },
    permitirServicio: { type: Boolean, default: true },
    permitirMonto: { type: Boolean, default: true },
    montoMinimo: { type: Number, default: 5000 },
    montoMaximo: { type: Number, default: 200000 },
    mesesVigencia: { type: Number, default: 6 },
    instrucciones: { type: String, default: "" },
  },

  estadoSuscripcion: {
    type: String,
    enum: ["trial", "activo", "suspendido", "cancelado"],
    default: "trial",
  },

  // Configuración de reservas
  anticipacionMinima: { type: Number, default: 30 }, // minutos mínimos antes de reservar
  anticipacionMaxima: { type: Number, default: 15 }, // días máximos hacia adelante (ya tienes diasMostradosCalendario, podrían unificarse)
  mensajeBienvenida: { type: String, default: "" }, // texto personalizado en la página pública
  // Título del recuadro de servicios destacados en la página pública
  // (vacío = "Servicios destacados"). Lo elige cada negocio en Configuración.
  tituloDestacados: { type: String, default: "", trim: true, maxlength: 40 },

  // Política de cancelación
  politicaCancelacion: {
    permiteCancelacion: { type: Boolean, default: true },
    horasLimite: { type: Number, default: 24 },
    mensajePolitica: { type: String, default: "" },
    mensajeCancelacionRecordatorio: { type: String, default: "" }, // 👈 agrega esto
  },

  recordatoriosRetencionActivo: {
    type: Boolean,
    default: false, // opt-in, no opt-out
  },

  trial: {
    activo: { type: Boolean, default: true },
    // Avisos de fin de prueba ya enviados (cron/pruebaGratisCron.js)
    avisoPrevio: { type: Date, default: null },
    avisoVencido: { type: Date, default: null },
    inicio: { type: Date, default: Date.now },
    fin: {
      type: Date,
      default: () => {
        const fecha = new Date();
        fecha.setDate(fecha.getDate() + 7);
        return fecha;
      },
    },
  },

  fechaPago: {
    type: Number, // 5, 15, 30
  },

  ultimoPago: Date,

  proximoPago: Date,

  suspendidaDesde: Date,

  motivoSuspension: String,

  // Pago automático de la mensualidad con Mercado Pago (suscripción).
  // estado: inactivo | pendiente | activo | pausado | cancelado
  pagoAutomatico: {
    proveedor: { type: String, default: "" },
    suscripcionId: { type: String, default: "" },
    estado: { type: String, default: "inactivo" },
    email: { type: String, default: "" },
    actualizadoEn: { type: Date, default: null },
  },

  // Notas internas del super-admin (acuerdos, contacto, etc.). El negocio no las ve.
  notasSuperAdmin: { type: String, default: "" },

  // Cuánto le cobra Hans (dueño del SaaS) a esta empresa por mes — para el
  // panel de super-admin, no confundir con "pagos" de arriba (eso es
  // abono/depósito que la empresa le cobra a SUS clientes).
  cuotaMensual: { type: Number, default: 0 },
  // Cuántas sucursales puede crear el negocio por su cuenta (módulo "sucursales").
  // Lo define el superadmin según el plan; para una más hay que subirlo.
  limiteSucursales: { type: Number, default: 3, min: 1 },

  // Asistente de primer ingreso del panel (ver onboardingController.js).
  // Solo los negocios nuevos nacen con pendiente: true.
  onboarding: {
    pendiente: { type: Boolean, default: false },
    omitido: { type: Boolean, default: false },
    completadoEn: { type: Date, default: null },
  },

  // Registro de cada pago que la empresa le hizo a Hans. Se usa para calcular
  // ganancias reales por mes (no solo "cuotaMensual x empresas activas"), y
  // como bitácora en vez de solo tener "ultimoPago" con el dato más reciente.
  historialPagos: [
    {
      fecha: { type: Date, default: Date.now },
      monto: { type: Number, required: true },
      notas: { type: String, default: "" },
    },
  ],

  plan: {
    type: String,
    default: "trial", // trial | activo | vencido
  },
});

EmpresaSchema.index({ rubro: 1 });
EmpresaSchema.index({ rubro: 1, estado: 1 });

export default mongoose.model("Empresa", EmpresaSchema);

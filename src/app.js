import express from "express";
import cors from "cors";

import usuarioRoutes from "./routes/usuarioRoutes.js";
import horarioRoutes from "./routes/horarioRoutes.js";
import servicioRoutes from "./routes/servicioRoutes.js";
import reservasRoutes from "./routes/reservaRoutes.js";
import authRoutes from "./routes/authRoutes.js";
import suscripcionRoutes from "./routes/suscripcionRoutes.js";
import excepcionRoutes from "./routes/excepcionHorario.js";
import estadisticasRoutes from "./routes/estadisticasRoutes.js";
import webhookRoutes from "./routes/webhooksRoutes.js";
import planSaasRoutes from "./routes/planSaasRoutes.js";
import cookieParser from "cookie-parser";
import testRoutes from "./routes/testRoutes.js";
import feriadoRoutes from "./routes/feriadoRoutes.js";
import sucursalRoutes from "./routes/sucursalRoutes.js";

import notificacionRoutes from "./routes/notificacionRoutes.js";
import pagosRoutes from "./routes/pagoRoutes.js";
import canjeRoutes from "./routes/canjeRoutes.js";
import barberoServicioRoutes from "./routes/barberoServicioRoutes.js";
import reservaInvitadoRoutes from "./routes/reservaInvitadoRoutes.js";
import empresaRoutes from "./routes/empresaRoutes.js";
import fichasRoutes from "./routes/fichasRoutes.js";
import productosRoutes from "./routes/productosRoutes.js";
import ventaDirectaRoutes from "./routes/ventaDirectaRoutes.js";
import categoriaRoutes from "./routes/cateogoriaRoutes.js";
import claseRoutes from "./routes/claseRoutes.js";
import membresiaClaseRoutes from "./routes/membresiaClaseRoutes.js";
import planMembresiaClaseRoutes from "./routes/planMembresiaClaseRoutes.js";
import planSuscripcionRoutes from "./routes/planSuscripcionRoutes.js";
import pagoMembresiaClaseRoutes from "./routes/pagoMembresiaClaseRoutes.js";
import solicitudMembresiaClaseRoutes from "./routes/solicitudMembresiaClaseRoutes.js";
import estadisticasGimnasioRoutes from "./routes/estadisticasGimnasioRoutes.js";
import progresoClienteRoutes from "./routes/progresoClienteRoutes.js";
import entrenamientoPersonalRoutes from "./routes/entrenamientoPersonalRoutes.js";
import diarioAlimenticioRoutes from "./routes/diarioAlimenticioRoutes.js";
import superAdminRoutes from "./routes/superAdminRoutes.js";
import codigoDescuentoRoutes from "./routes/codigoDescuentoRoutes.js";
import giftcardRoutes from "./routes/giftcardRoutes.js";
import seoRoutes from "./routes/seoRoutes.js";
import reservaMesaRoutes from "./routes/reservaMesaRoutes.js";
import canchaRoutes from "./routes/canchaRoutes.js";

const app = express();
app.use(cookieParser());

// Dominios permitidos (frontend Render + localhost)
const allowedOrigins = [
  "https://www.agendafonfach.cl",
  "https://agendafonfach.cl",
  "https://frontend-barberia-tcv6.onrender.com",
  "http://localhost:3000",
  "http://localhost:5173",
];
app.use(
  cors({
    origin: function (origin, callback) {
      // Permitir requests sin origin (ej: Postman)
      if (!origin || allowedOrigins.includes(origin)) {
        callback(null, true);
      } else {
        callback(new Error("Not allowed by CORS"));
      }
    },
    credentials: true, // ✅ permite enviar cookies
    methods: "GET,POST,PUT,DELETE,PATCH,OPTIONS",
    allowedHeaders:
      "Content-Type,Authorization,Accept,Origin,X-Requested-With,X-CSRF-Token",
    exposedHeaders: "Set-Cookie", // importante para leer cookies en frontend
  }),
);

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Rutas
app.get("/", (req, res) => {
  res.send("API Barbería funcionando 🚀");
});

app.use("/usuarios", usuarioRoutes);
app.use("/horarios", horarioRoutes);
app.use("/servicios", servicioRoutes);
app.use("/reservas", reservasRoutes);
app.use("/auth", authRoutes);
app.use("/suscripcion", suscripcionRoutes);
app.use("/excepcionHorario", excepcionRoutes);
app.use("/estadisticas", estadisticasRoutes);
app.use("/webhook", webhookRoutes);
app.use("/plan-saas", planSaasRoutes);
app.use("/test", testRoutes);
app.use("/feriados", feriadoRoutes);
app.use("/sucursales", sucursalRoutes); // módulo "sucursales" (y jornadas por fecha)
app.use("/notificaciones", notificacionRoutes);
app.use("/pagos", pagosRoutes);
app.use("/canjes", canjeRoutes);
app.use("/barberoServicio", barberoServicioRoutes);
app.use("/reserva/invitado", reservaInvitadoRoutes);
app.use("/empresa", empresaRoutes);
app.use("/fichas", fichasRoutes);
app.use("/productos", productosRoutes);
app.use("/ventasProductos", ventaDirectaRoutes);
app.use("/categoria", categoriaRoutes);
app.use("/clases", claseRoutes);
app.use("/membresiasClases", membresiaClaseRoutes);
app.use("/planesMembresia", planMembresiaClaseRoutes);
app.use("/planesSuscripcion", planSuscripcionRoutes);
app.use("/pagosMembresiaClase", pagoMembresiaClaseRoutes);
app.use("/solicitudesMembresia", solicitudMembresiaClaseRoutes);
app.use("/estadisticasGimnasio", estadisticasGimnasioRoutes);
app.use("/progreso-cliente", progresoClienteRoutes);
app.use("/entrenamiento-personal", entrenamientoPersonalRoutes);
app.use("/diario-alimenticio", diarioAlimenticioRoutes);
app.use("/superadmin", superAdminRoutes);
app.use("/codigos-descuento", codigoDescuentoRoutes);
app.use("/giftcards", giftcardRoutes);
app.use("/seo", seoRoutes);
app.use("/reservas-mesa", reservaMesaRoutes);
app.use("/canchas", canchaRoutes);

export default app;

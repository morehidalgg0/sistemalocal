// ===================== FACTURACIÓN ELECTRÓNICA ARCA (ex AFIP) =====================
// Conexión directa con los web services de ARCA (WSAA para el permiso + WSFEv1 para
// pedir el CAE), sin intermediarios. Basado en la integración de molux.
//
// Rutas:
//   GET  /api/arca/config               datos fiscales (sin secretos) y estado de los certificados
//   POST /api/arca/config               guardar datos fiscales y/o certificado y clave
//   POST /api/arca/generar-clave        crea la clave privada y el pedido de certificado (.csr)
//   GET  /api/arca/csr                  descargar el pedido de certificado
//   POST /api/arca/probar               prueba la conexión y lista los puntos de venta
//   GET  /api/arca/facturas             comprobantes emitidos (?origen=venta&origen_id=5)
//   POST /api/arca/facturas             emitir factura
//   GET  /api/arca/facturas/:id/imprimir  comprobante listo para imprimir / guardar en PDF

import crypto from "crypto";
import https from "https";
import forge from "node-forge";
import QRCode from "qrcode";

// ---------------- Cifrado de la clave privada ----------------
// AES-256-GCM. La llave sale de ENCRYPTION_KEY (64 hex) o, si no está, de DATABASE_URL:
// así una copia de la base sola no alcanza para leer la clave.
function llaveCifrado() {
  const hex = process.env.ENCRYPTION_KEY;
  if (hex && /^[0-9a-f]{64}$/i.test(hex)) return Buffer.from(hex, "hex");
  return crypto.createHash("sha256").update("newpoint-arca:" + (process.env.DATABASE_URL || "local")).digest();
}
function cifrar(texto) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", llaveCifrado(), iv);
  const enc = Buffer.concat([c.update(texto, "utf8"), c.final()]);
  return [iv.toString("hex"), c.getAuthTag().toString("hex"), enc.toString("hex")].join(":");
}
function descifrar(guardado) {
  const [iv, tag, enc] = String(guardado || "").split(":");
  const d = crypto.createDecipheriv("aes-256-gcm", llaveCifrado(), Buffer.from(iv, "hex"));
  d.setAuthTag(Buffer.from(tag, "hex"));
  return Buffer.concat([d.update(Buffer.from(enc, "hex")), d.final()]).toString("utf8");
}

// ---------------- WSAA / WSFE ----------------
const WSAA_URLS = {
  produccion: "https://wsaa.afip.gov.ar/ws/services/LoginCms",
  homologacion: "https://wsaahomo.afip.gov.ar/ws/services/LoginCms",
};
const WSFE_URLS = {
  produccion: "https://servicios1.afip.gov.ar/wsfev1/service.asmx",
  homologacion: "https://wswhomo.afip.gov.ar/wsfev1/service.asmx",
};
const WSFE_NS = "http://ar.gov.afip.dif.FEV1/";

// Los servidores de ARCA usan TLS viejo.
const agenteLegado = new https.Agent({
  ciphers: "DEFAULT:@SECLEVEL=0",
  secureOptions: crypto.constants.SSL_OP_LEGACY_SERVER_CONNECT,
});

function postSoap(url, body, soapAction) {
  return new Promise((resolve, reject) => {
    const req = https.request(
      url,
      {
        method: "POST",
        agent: agenteLegado,
        timeout: 25000,
        headers: {
          "Content-Type": "text/xml; charset=utf-8",
          "Content-Length": Buffer.byteLength(body),
          SOAPAction: soapAction,
        },
      },
      (res) => {
        let data = "";
        res.on("data", (ch) => (data += ch));
        res.on("end", () => resolve(data));
      }
    );
    req.on("timeout", () => req.destroy(new Error("ARCA no respondió a tiempo. Probá de nuevo en un rato.")));
    req.on("error", reject);
    req.write(body);
    req.end();
  });
}

const xmlUnescape = (x) =>
  x.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
const xmlEscape = (x) =>
  String(x).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function extraerFalla(xml) {
  const fs = xml.match(/<faultstring>([\s\S]*?)<\/faultstring>/)?.[1]?.trim();
  if (fs && !fs.startsWith("IMPORTANTE")) return fs;
  for (const m of xml.matchAll(/<Msg>([\s\S]*?)<\/Msg>/g)) {
    const t = m[1].trim();
    if (t && !t.startsWith("IMPORTANTE")) return t;
  }
  return null;
}

const huella = (certPem) => crypto.createHash("sha256").update(certPem).digest("hex").slice(0, 16);

function armarTra(servicio) {
  const ahora = Date.now();
  const id = Math.floor(ahora / 1000) + Math.floor(Math.random() * 1000);
  return (
    `<?xml version="1.0" encoding="UTF-8"?>\n<loginTicketRequest version="1.0"><header>` +
    `<uniqueId>${id}</uniqueId>` +
    `<generationTime>${new Date(ahora - 600000).toISOString()}</generationTime>` +
    `<expirationTime>${new Date(ahora + 600000).toISOString()}</expirationTime>` +
    `</header><service>${servicio}</service></loginTicketRequest>`
  );
}

function firmarTra(tra, certPem, keyPem) {
  const p7 = forge.pkcs7.createSignedData();
  p7.content = forge.util.createBuffer(tra, "utf8");
  p7.addCertificate(certPem);
  p7.addSigner({
    key: keyPem,
    certificate: certPem,
    digestAlgorithm: forge.pki.oids.sha256,
    authenticatedAttributes: [
      { type: forge.pki.oids.contentType, value: forge.pki.oids.data },
      { type: forge.pki.oids.messageDigest },
      { type: forge.pki.oids.signingTime, value: new Date() },
    ],
  });
  p7.sign();
  return forge.util.encode64(forge.asn1.toDer(p7.toAsn1()).getBytes());
}

// Ticket de acceso (dura 12 h). ARCA da uno solo por certificado a la vez: se guarda en la base.
async function obtenerTicket(q, cfg, certPem, keyPem) {
  const fp = huella(certPem) + ":" + cfg.modo;
  if (cfg.ta_token && cfg.ta_fp === fp && cfg.ta_exp && new Date(cfg.ta_exp).getTime() > Date.now() + 600000) {
    return { token: cfg.ta_token, sign: cfg.ta_sign };
  }
  const body =
    `<?xml version="1.0" encoding="utf-8"?>` +
    `<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:wsaa="http://wsaa.view.sua.dvadac.desein.afip.gov">` +
    `<soapenv:Header/><soapenv:Body><wsaa:loginCms><in0>${firmarTra(armarTra("wsfe"), certPem, keyPem)}</in0></wsaa:loginCms></soapenv:Body></soapenv:Envelope>`;
  const resp = await postSoap(WSAA_URLS[cfg.modo], body, '""');
  const ret = resp.match(/<loginCmsReturn>([\s\S]*?)<\/loginCmsReturn>/)?.[1];
  const ticket = xmlUnescape(ret || "").match(/<loginTicketResponse[\s\S]*?<\/loginTicketResponse>/)?.[0];
  if (!ticket) throw new Error(extraerFalla(resp) || "ARCA no devolvió el permiso (WSAA)");
  const token = ticket.match(/<token>([\s\S]*?)<\/token>/)?.[1];
  const sign = ticket.match(/<sign>([\s\S]*?)<\/sign>/)?.[1];
  const exp = ticket.match(/<expirationTime>([^<]+)<\/expirationTime>/)?.[1];
  if (!token || !sign || !exp) throw new Error("ARCA devolvió un permiso incompleto");
  await q("UPDATE arca_config SET ta_token=$1, ta_sign=$2, ta_exp=$3, ta_fp=$4 WHERE id=1", [token, sign, new Date(exp), fp]);
  return { token, sign };
}

async function llamarWsfe(q, cfg, operacion, contenido) {
  const { cert, key } = credenciales(cfg);
  const t = await obtenerTicket(q, cfg, cert, key);
  const auth = `<fe:Auth><fe:Token>${t.token}</fe:Token><fe:Sign>${t.sign}</fe:Sign><fe:Cuit>${cfg.cuit}</fe:Cuit></fe:Auth>`;
  const body =
    `<?xml version="1.0" encoding="utf-8"?>` +
    `<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:fe="${WSFE_NS}">` +
    `<soapenv:Header/><soapenv:Body><fe:${operacion}>${auth}${contenido}</fe:${operacion}></soapenv:Body></soapenv:Envelope>`;
  return xmlUnescape(await postSoap(WSFE_URLS[cfg.modo], body, `"${WSFE_NS}${operacion}"`));
}

function credenciales(cfg) {
  if (!cfg.cert_pem || !cfg.key_enc) throw new Error("Faltan el certificado o la clave privada. Cargalos en Facturación ARCA.");
  let key;
  try {
    key = descifrar(cfg.key_enc);
  } catch {
    throw new Error("No se pudo leer la clave privada guardada. Volvé a generar el pedido de certificado o a subir la clave.");
  }
  return { cert: cfg.cert_pem, key };
}

async function ultimoComprobante(q, cfg, cbteTipo) {
  const r = await llamarWsfe(q, cfg, "FECompUltimoAutorizado", `<fe:PtoVta>${cfg.punto_venta}</fe:PtoVta><fe:CbteTipo>${cbteTipo}</fe:CbteTipo>`);
  const falla = extraerFalla(r);
  if (falla) throw new Error(falla);
  const n = r.match(/<CbteNro>(\d+)<\/CbteNro>/)?.[1];
  return n ? parseInt(n, 10) : 0;
}

// ---------------- Reglas fiscales ----------------
const TIPOS = {
  "Factura A": 1,
  "Factura B": 6,
  "Factura C": 11,
};
const DOC_TIPO = { CUIT: 80, DNI: 96, "99": 99 };
const COND_RECEPTOR = { "Responsable Inscripto": 1, Exento: 4, "Consumidor Final": 5, Monotributista: 6 };
const IVA_ID = { 21: 5, 10.5: 4, 0: 3 };

function tipoSegunCondiciones(condEmisor, condCliente) {
  if (condEmisor === "Monotributista") return "Factura C";
  return condCliente === "Responsable Inscripto" || condCliente === "Monotributista" ? "Factura A" : "Factura B";
}

// Fecha de hoy en Argentina como AAAAMMDD (Vercel corre en UTC).
function hoyAR() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Buenos_Aires", year: "numeric", month: "2-digit", day: "2-digit" })
    .format(new Date())
    .replace(/-/g, "");
}

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const fmt = (n) => r2(n).toFixed(2);

function calcularImportes(tipo, items) {
  let neto = 0, iva = 0, exento = 0;
  const alic = {};
  for (const it of items) {
    const total = r2((Number(it.cantidad) || 1) * (Number(it.precio) || 0));
    if (tipo === "Factura C") { neto += total; continue; }
    const p = Number(it.iva);
    const pct = p === 10.5 || p === 0 ? p : 21;
    if (pct === 0) { exento += total; continue; }
    const base = r2(total / (1 + pct / 100));
    const imp = r2(total - base);
    neto += base; iva += imp;
    alic[pct] = alic[pct] || { base: 0, imp: 0 };
    alic[pct].base += base; alic[pct].imp += imp;
  }
  return { neto: r2(neto), iva: r2(iva), exento: r2(exento), total: r2(neto + iva + exento), alic };
}

// ---------------- Certificados ----------------
function infoCertificado(pem) {
  try {
    const c = forge.pki.certificateFromPem(pem);
    const sn = c.subject.getField({ type: "2.5.4.5" })?.value || "";
    return {
      vence: c.validity.notAfter.toISOString(),
      desde: c.validity.notBefore.toISOString(),
      cuit: (sn.match(/\d{11}/) || [""])[0],
      nombre: c.subject.getField("CN")?.value || "",
      emisor: c.issuer.getField("CN")?.value || "",
    };
  } catch {
    return null;
  }
}

function certCorrespondeAClave(certPem, keyPem) {
  try {
    const c = forge.pki.certificateFromPem(certPem);
    const k = forge.pki.privateKeyFromPem(keyPem);
    return c.publicKey.n.equals(k.n);
  } catch {
    return false;
  }
}

function soloDigitos(s) {
  return String(s || "").replace(/\D/g, "");
}

// ---------------- Instalación ----------------
export function installArca(app, q) {
  let esquemaListo = false;
  async function esquema() {
    if (esquemaListo) return;
    await q(`CREATE TABLE IF NOT EXISTS arca_config (
      id INT PRIMARY KEY DEFAULT 1,
      cuit VARCHAR(11), razon_social VARCHAR(200), nombre_fantasia VARCHAR(200),
      condicion_iva VARCHAR(40) DEFAULT 'Monotributista',
      punto_venta INT DEFAULT 1, modo VARCHAR(20) DEFAULT 'demo',
      domicilio VARCHAR(250), iibb VARCHAR(40), inicio_actividades VARCHAR(20),
      monto_identificacion NUMERIC DEFAULT 10000000,
      cert_pem TEXT, key_enc TEXT, csr_pem TEXT,
      ta_token TEXT, ta_sign TEXT, ta_exp TIMESTAMPTZ, ta_fp VARCHAR(80),
      updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
    )`);
    await q(`INSERT INTO arca_config (id) VALUES (1) ON CONFLICT (id) DO NOTHING`);
    await q(`CREATE TABLE IF NOT EXISTS facturas_arca (
      id SERIAL PRIMARY KEY,
      fecha TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
      modo VARCHAR(20), tipo VARCHAR(20), cbte_tipo INT, punto_venta INT, numero INT,
      cae VARCHAR(20), cae_vto VARCHAR(10), concepto INT,
      doc_tipo VARCHAR(5), doc_nro VARCHAR(20),
      cliente_nombre VARCHAR(200), cliente_condicion_iva VARCHAR(40), cliente_domicilio VARCHAR(250),
      items TEXT, importe_neto NUMERIC, importe_iva NUMERIC, importe_exento NUMERIC, importe_total NUMERIC,
      origen VARCHAR(20), origen_id VARCHAR(40),
      emisor TEXT
    )`);
    esquemaListo = true;
  }

  async function leerConfig() {
    await esquema();
    return (await q("SELECT * FROM arca_config WHERE id=1")).rows[0] || {};
  }

  function configPublica(c) {
    const cert = c.cert_pem ? infoCertificado(c.cert_pem) : null;
    return {
      cuit: c.cuit || "",
      razon_social: c.razon_social || "",
      nombre_fantasia: c.nombre_fantasia || "",
      condicion_iva: c.condicion_iva || "Monotributista",
      punto_venta: c.punto_venta || 1,
      modo: c.modo || "demo",
      domicilio: c.domicilio || "",
      iibb: c.iibb || "",
      inicio_actividades: c.inicio_actividades || "",
      monto_identificacion: Number(c.monto_identificacion ?? 10000000),
      tiene_clave: !!c.key_enc,
      tiene_certificado: !!c.cert_pem,
      tiene_csr: !!c.csr_pem,
      certificado: cert,
      certificado_ok: !!(c.cert_pem && c.key_enc),
    };
  }

  const errorJson = (res, e, status = 400) => res.status(status).json({ error: e?.message || String(e) });

  app.get("/api/arca/config", async (req, res) => {
    try {
      res.json(configPublica(await leerConfig()));
    } catch (e) {
      errorJson(res, e, 500);
    }
  });

  app.post("/api/arca/config", async (req, res) => {
    try {
      const c = await leerConfig();
      const b = req.body || {};
      const cuit = b.cuit !== undefined ? soloDigitos(b.cuit) : c.cuit;
      if (b.cuit !== undefined && cuit && cuit.length !== 11) throw new Error("El CUIT tiene que tener 11 números.");
      const modo = ["demo", "homologacion", "produccion"].includes(b.modo) ? b.modo : c.modo || "demo";

      let certPem = c.cert_pem;
      let keyEnc = c.key_enc;
      if (b.clavePrivada) {
        const k = String(b.clavePrivada).trim();
        try { forge.pki.privateKeyFromPem(k); } catch { throw new Error("El archivo de clave privada no es válido (tiene que ser un .key en formato PEM)."); }
        keyEnc = cifrar(k);
      }
      if (b.certificado) {
        const cp = String(b.certificado).trim();
        const info = infoCertificado(cp);
        if (!info) throw new Error("El certificado no es válido (tiene que ser el .crt que descargaste de ARCA).");
        const key = keyEnc ? descifrar(keyEnc) : null;
        if (!key) throw new Error("Primero generá el pedido de certificado (o subí tu clave privada), y después el certificado.");
        if (!certCorrespondeAClave(cp, key)) {
          throw new Error("Este certificado no corresponde a la clave guardada. Tiene que ser el que ARCA te dio para el último pedido (.csr) que descargaste de acá.");
        }
        certPem = cp;
      }
      if (modo !== "demo" && (!certPem || !keyEnc)) {
        throw new Error("Para facturar de verdad falta cargar el certificado de ARCA. Mientras tanto podés dejarlo en modo Demo.");
      }
      if (modo !== "demo" && (!cuit || !(b.razon_social ?? c.razon_social))) {
        throw new Error("Completá el CUIT y la razón social.");
      }
      const cambioCred = certPem !== c.cert_pem || keyEnc !== c.key_enc || modo !== c.modo || cuit !== c.cuit;
      await q(
        `UPDATE arca_config SET cuit=$1, razon_social=$2, nombre_fantasia=$3, condicion_iva=$4, punto_venta=$5, modo=$6,
           domicilio=$7, iibb=$8, inicio_actividades=$9, monto_identificacion=$10, cert_pem=$11, key_enc=$12,
           ta_token = CASE WHEN $13 THEN NULL ELSE ta_token END, updated_at=CURRENT_TIMESTAMP WHERE id=1`,
        [
          cuit || null,
          b.razon_social ?? c.razon_social ?? null,
          b.nombre_fantasia ?? c.nombre_fantasia ?? null,
          b.condicion_iva === "Responsable Inscripto" ? "Responsable Inscripto" : b.condicion_iva === "Monotributista" ? "Monotributista" : c.condicion_iva || "Monotributista",
          parseInt(b.punto_venta ?? c.punto_venta, 10) || 1,
          modo,
          b.domicilio ?? c.domicilio ?? null,
          b.iibb ?? c.iibb ?? null,
          b.inicio_actividades ?? c.inicio_actividades ?? null,
          b.monto_identificacion !== undefined ? parseFloat(b.monto_identificacion) || 0 : c.monto_identificacion ?? 10000000,
          certPem || null,
          keyEnc || null,
          cambioCred,
        ]
      );
      res.json({ success: true, config: configPublica(await leerConfig()) });
    } catch (e) {
      errorJson(res, e);
    }
  });

  // Genera la clave privada (queda guardada cifrada, nunca sale del sistema) y el pedido
  // de certificado (.csr) que se sube en ARCA.
  app.post("/api/arca/generar-clave", async (req, res) => {
    try {
      const c = await leerConfig();
      const b = req.body || {};
      const cuit = soloDigitos(b.cuit || c.cuit);
      const razon = String(b.razon_social || c.razon_social || "").trim();
      if (cuit.length !== 11) throw new Error("Primero completá el CUIT (11 números) y guardá.");
      if (!razon) throw new Error("Primero completá la razón social y guardá.");
      if (c.cert_pem && !b.reemplazar) {
        return res.status(409).json({ error: "Ya hay un certificado cargado. Si generás uno nuevo, el actual deja de servir hasta que cargues el nuevo.", confirmar: true });
      }
      const { privateKey } = crypto.generateKeyPairSync("rsa", {
        modulusLength: 2048,
        privateKeyEncoding: { type: "pkcs1", format: "pem" },
        publicKeyEncoding: { type: "spki", format: "pem" },
      });
      const k = forge.pki.privateKeyFromPem(privateKey);
      const csr = forge.pki.createCertificationRequest();
      csr.publicKey = forge.pki.setRsaPublicKey(k.n, k.e);
      csr.setSubject([
        { name: "countryName", value: "AR" },
        { name: "organizationName", value: razon.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9 .,&-]/g, "").slice(0, 60) || "Comercio" },
        { name: "commonName", value: "newpoint" },
        { type: "2.5.4.5", value: `CUIT ${cuit}` },
      ]);
      csr.sign(k, forge.md.sha256.create());
      const csrPem = forge.pki.certificationRequestToPem(csr);
      await q(
        "UPDATE arca_config SET cuit=$1, razon_social=$2, key_enc=$3, csr_pem=$4, cert_pem=NULL, ta_token=NULL, modo='demo', updated_at=CURRENT_TIMESTAMP WHERE id=1",
        [cuit, razon, cifrar(privateKey), csrPem]
      );
      res.json({ success: true, csr: csrPem, config: configPublica(await leerConfig()) });
    } catch (e) {
      errorJson(res, e);
    }
  });

  app.get("/api/arca/csr", async (req, res) => {
    try {
      const c = await leerConfig();
      if (!c.csr_pem) return res.status(404).send("Todavía no se generó el pedido de certificado.");
      res.setHeader("Content-Type", "application/pkcs10");
      res.setHeader("Content-Disposition", `attachment; filename="pedido-certificado-${c.cuit || "arca"}.csr"`);
      res.send(c.csr_pem);
    } catch (e) {
      res.status(500).send(e.message);
    }
  });

  // Prueba de conexión: pide el permiso y lista los puntos de venta habilitados.
  app.post("/api/arca/probar", async (req, res) => {
    try {
      const c = await leerConfig();
      if (c.modo === "demo") throw new Error("Estás en modo Demo: elegí Homologación o Producción para probar la conexión.");
      const r = await llamarWsfe(q, c, "FEParamGetPtosVenta", "");
      const bloque = r.match(/<ResultGet>([\s\S]*?)<\/ResultGet>/)?.[1] || "";
      const puntos = Array.from(bloque.matchAll(/<PtoVenta>([\s\S]*?)<\/PtoVenta>/g)).map((m) => {
        const get = (t) => m[1].match(new RegExp(`<${t}>([^<]*)</${t}>`))?.[1];
        return { numero: parseInt(get("Nro") || "0", 10), tipo: get("EmisionTipo"), bloqueado: get("Bloqueado") === "S", baja: get("FchBaja") && get("FchBaja") !== "NULL" ? get("FchBaja") : null };
      });
      const falla = puntos.length ? null : extraerFalla(r);
      let ultimo = null;
      try {
        ultimo = await ultimoComprobante(q, c, TIPOS[tipoSegunCondiciones(c.condicion_iva, "Consumidor Final")]);
      } catch (e) {
        ultimo = { error: e.message };
      }
      res.json({ success: true, puntos, aviso: falla, ultimo });
    } catch (e) {
      errorJson(res, { message: traducirError(e.message) });
    }
  });

  app.get("/api/arca/facturas", async (req, res) => {
    try {
      await esquema();
      const params = [];
      let where = "";
      if (req.query.origen) {
        params.push(req.query.origen);
        where = `WHERE origen=$1`;
        if (req.query.origen_id) {
          params.push(String(req.query.origen_id));
          where += ` AND origen_id=$2`;
        }
      }
      const r = await q(`SELECT * FROM facturas_arca ${where} ORDER BY id DESC LIMIT 500`, params);
      res.json(r.rows.map((f) => ({ ...f, items: leerItems(f.items), importe_total: Number(f.importe_total) })));
    } catch (e) {
      errorJson(res, e, 500);
    }
  });

  app.post("/api/arca/facturas", async (req, res) => {
    try {
      const c = await leerConfig();
      const b = req.body || {};
      const items = (Array.isArray(b.items) ? b.items : [])
        .map((i) => ({ descripcion: String(i.descripcion || "").trim() || "Ítem", cantidad: Number(i.cantidad) || 1, precio: r2(i.precio), iva: Number(i.iva ?? 21) }))
        .filter((i) => i.precio > 0);
      if (!items.length) throw new Error("Cargá al menos un renglón con precio.");

      const docTipo = ["CUIT", "DNI"].includes(b.doc_tipo) ? b.doc_tipo : "99";
      const docNro = docTipo === "99" ? "0" : soloDigitos(b.doc_nro);
      if (docTipo === "CUIT" && docNro.length !== 11) throw new Error("El CUIT del cliente tiene que tener 11 números.");
      if (docTipo === "DNI" && (docNro.length < 7 || docNro.length > 8)) throw new Error("El DNI del cliente tiene que tener 7 u 8 números.");
      const condCliente = COND_RECEPTOR[b.cliente_condicion_iva] ? b.cliente_condicion_iva : "Consumidor Final";
      if ((condCliente === "Responsable Inscripto" || condCliente === "Monotributista") && docTipo !== "CUIT") {
        throw new Error("Para un cliente " + condCliente + " hace falta su CUIT.");
      }
      const tipo = tipoSegunCondiciones(c.condicion_iva, condCliente);
      const cbteTipo = TIPOS[tipo];
      const imp = calcularImportes(tipo, items);
      const tope = Number(c.monto_identificacion || 0);
      if (tope > 0 && docTipo === "99" && imp.total >= tope) {
        throw new Error(`Desde $ ${tope.toLocaleString("es-AR")} ARCA pide identificar al comprador: cargá su DNI o CUIT.`);
      }
      const concepto = [1, 2, 3].includes(Number(b.concepto)) ? Number(b.concepto) : 1;
      const fecha = hoyAR();
      const emisor = JSON.stringify({
        cuit: c.cuit, razon_social: c.razon_social, nombre_fantasia: c.nombre_fantasia, condicion_iva: c.condicion_iva,
        domicilio: c.domicilio, iibb: c.iibb, inicio_actividades: c.inicio_actividades,
      });

      let numero, cae, caeVto;
      if (c.modo === "demo") {
        const ult = await q("SELECT COALESCE(MAX(numero),0)::int n FROM facturas_arca WHERE modo='demo' AND cbte_tipo=$1", [cbteTipo]);
        numero = ult.rows[0].n + 1;
        cae = null;
        caeVto = null;
      } else {
        if (!c.cuit) throw new Error("Falta el CUIT del comercio en Facturación ARCA.");
        numero = (await ultimoComprobante(q, c, cbteTipo)) + 1;
        let det =
          `<fe:Concepto>${concepto}</fe:Concepto><fe:DocTipo>${DOC_TIPO[docTipo]}</fe:DocTipo><fe:DocNro>${docNro}</fe:DocNro>` +
          `<fe:CbteDesde>${numero}</fe:CbteDesde><fe:CbteHasta>${numero}</fe:CbteHasta><fe:CbteFch>${fecha}</fe:CbteFch>` +
          `<fe:ImpTotal>${fmt(imp.total)}</fe:ImpTotal><fe:ImpTotConc>0.00</fe:ImpTotConc><fe:ImpNeto>${fmt(imp.neto)}</fe:ImpNeto>` +
          `<fe:ImpOpEx>${fmt(imp.exento)}</fe:ImpOpEx><fe:ImpTrib>0.00</fe:ImpTrib><fe:ImpIVA>${fmt(imp.iva)}</fe:ImpIVA>`;
        if (concepto !== 1) det += `<fe:FchServDesde>${fecha}</fe:FchServDesde><fe:FchServHasta>${fecha}</fe:FchServHasta><fe:FchVtoPago>${fecha}</fe:FchVtoPago>`;
        det += `<fe:MonId>PES</fe:MonId><fe:MonCotiz>1</fe:MonCotiz><fe:CondicionIVAReceptorId>${COND_RECEPTOR[condCliente]}</fe:CondicionIVAReceptorId>`;
        const alics = Object.entries(imp.alic);
        if (tipo !== "Factura C" && alics.length) {
          det += `<fe:Iva>${alics.map(([p, a]) => `<fe:AlicIva><fe:Id>${IVA_ID[p]}</fe:Id><fe:BaseImp>${fmt(a.base)}</fe:BaseImp><fe:Importe>${fmt(a.imp)}</fe:Importe></fe:AlicIva>`).join("")}</fe:Iva>`;
        }
        const r = await llamarWsfe(
          q, c, "FECAESolicitar",
          `<fe:FeCAEReq><fe:FeCabReq><fe:CantReg>1</fe:CantReg><fe:PtoVta>${c.punto_venta}</fe:PtoVta><fe:CbteTipo>${cbteTipo}</fe:CbteTipo></fe:FeCabReq>` +
            `<fe:FeDetReq><fe:FECAEDetRequest>${det}</fe:FECAEDetRequest></fe:FeDetReq></fe:FeCAEReq>`
        );
        const resultado = r.match(/<Resultado>([A-Z])<\/Resultado>/)?.[1];
        const msgs = Array.from(r.matchAll(/<Msg>([\s\S]*?)<\/Msg>/g)).map((m) => m[1].trim()).filter((m) => !m.startsWith("IMPORTANTE"));
        if (!resultado) throw new Error(extraerFalla(r) || "ARCA no respondió como se esperaba");
        cae = r.match(/<CAE>(\d+)<\/CAE>/)?.[1];
        caeVto = r.match(/<CAEFchVto>(\d+)<\/CAEFchVto>/)?.[1];
        if (resultado === "R" || !cae) throw new Error("ARCA rechazó la factura: " + (msgs.join(" - ") || "sin detalle"));
      }

      const ins = await q(
        `INSERT INTO facturas_arca (modo, tipo, cbte_tipo, punto_venta, numero, cae, cae_vto, concepto, doc_tipo, doc_nro,
           cliente_nombre, cliente_condicion_iva, cliente_domicilio, items, importe_neto, importe_iva, importe_exento, importe_total, origen, origen_id, emisor)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21) RETURNING *`,
        [
          c.modo, tipo, cbteTipo, c.punto_venta, numero, cae, caeVto, concepto, docTipo, docNro,
          String(b.cliente_nombre || "").trim() || "Consumidor Final", condCliente, String(b.cliente_domicilio || "").trim() || null,
          JSON.stringify(items), imp.neto, imp.iva, imp.exento, imp.total,
          b.origen || "manual", b.origen_id != null ? String(b.origen_id) : null, emisor,
        ]
      );
      res.json({ success: true, factura: ins.rows[0] });
    } catch (e) {
      errorJson(res, { message: traducirError(e.message) });
    }
  });

  // Solo se pueden borrar las de prueba (Demo / Homologación). Las reales se anulan con nota de crédito.
  app.delete("/api/arca/facturas/:id", async (req, res) => {
    try {
      await esquema();
      const r = await q("DELETE FROM facturas_arca WHERE id=$1 AND modo <> 'produccion' RETURNING id", [parseInt(req.params.id, 10) || 0]);
      if (!r.rows.length) throw new Error("Las facturas reales no se pueden borrar: se anulan con una nota de crédito.");
      res.json({ success: true });
    } catch (e) {
      errorJson(res, e);
    }
  });

  app.get("/api/arca/facturas/:id/imprimir", async (req, res) => {
    try {
      await esquema();
      const f = (await q("SELECT * FROM facturas_arca WHERE id=$1", [parseInt(req.params.id, 10) || 0])).rows[0];
      if (!f) return res.status(404).send("Factura no encontrada");
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.send(await htmlComprobante(f));
    } catch (e) {
      res.status(500).send(e.message);
    }
  });
}

function leerItems(t) {
  try { return JSON.parse(t || "[]"); } catch { return []; }
}

function traducirError(m) {
  m = String(m || "");
  if (/Computador no autorizado/i.test(m)) return "ARCA: el certificado todavía no está autorizado para \"Facturación Electrónica\" (wsfe). Falta el paso de asociarlo en el Administrador de Relaciones de Clave Fiscal.";
  if (/AC de confianza|untrusted/i.test(m)) return "ARCA: el certificado no sirve para este modo. Revisá que el modo (Homologación o Producción) sea el mismo donde sacaste el certificado.";
  if (/expired|vencid/i.test(m)) return "ARCA: el certificado digital está vencido. Generá un pedido nuevo y cargá el certificado nuevo.";
  if (/ya posee un TA valido/i.test(m)) return "ARCA todavía tiene abierto el permiso anterior. Esperá unos minutos y probá de nuevo.";
  if (/punto de venta/i.test(m) && /no se encuentra|no existe|inhabilitado/i.test(m)) return m + " — Revisá que el punto de venta esté creado en ARCA como \"Web Services\" (RECE).";
  return m;
}

// ---------------- Comprobante imprimible ----------------
async function htmlComprobante(f) {
  const e = (() => { try { return JSON.parse(f.emisor || "{}"); } catch { return {}; } })();
  const items = leerItems(f.items);
  const letra = (f.tipo || "").slice(-1);
  const pv = String(f.punto_venta || 0).padStart(5, "0");
  const nro = String(f.numero || 0).padStart(8, "0");
  const fecha = new Intl.DateTimeFormat("es-AR", { timeZone: "America/Argentina/Buenos_Aires" }).format(new Date(f.fecha));
  const pesos = (n) => "$ " + Number(n || 0).toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const vto = f.cae_vto ? `${f.cae_vto.slice(6, 8)}/${f.cae_vto.slice(4, 6)}/${f.cae_vto.slice(0, 4)}` : "";
  const demo = f.modo !== "produccion";
  const discrimina = letra === "A";

  let qr = "";
  if (f.cae && /^\d+$/.test(f.cae)) {
    const fechaIso = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Buenos_Aires" }).format(new Date(f.fecha));
    const datos = {
      ver: 1, fecha: fechaIso, cuit: parseInt(soloDigitos(e.cuit), 10), ptoVta: f.punto_venta, tipoCmp: f.cbte_tipo, nroCmp: f.numero,
      importe: Number(f.importe_total), moneda: "PES", ctz: 1, tipoDocRec: DOC_TIPO[f.doc_tipo] || 99,
      nroDocRec: parseInt(f.doc_nro || "0", 10) || 0, tipoCodAut: "E", codAut: parseInt(f.cae, 10),
    };
    const url = "https://www.afip.gob.ar/fe/qr/?p=" + Buffer.from(JSON.stringify(datos)).toString("base64");
    qr = await QRCode.toDataURL(url, { margin: 1, width: 150 });
  }

  const filas = items
    .map((i) => {
      const sub = (Number(i.cantidad) || 1) * Number(i.precio || 0);
      const base = discrimina && Number(i.iva) > 0 ? sub / (1 + Number(i.iva) / 100) : sub;
      return `<tr><td>${xmlEscape(i.descripcion)}</td><td class="n">${i.cantidad}</td><td class="n">${pesos(base / (Number(i.cantidad) || 1))}</td>${discrimina ? `<td class="n">${Number(i.iva)}%</td>` : ""}<td class="n">${pesos(base)}</td></tr>`;
    })
    .join("");

  const docTxt = f.doc_tipo === "99" ? "" : `${f.doc_tipo} ${f.doc_nro}`;
  return `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${xmlEscape(f.tipo)} ${pv}-${nro}</title>
<style>
*{box-sizing:border-box}body{font-family:Arial,Helvetica,sans-serif;color:#111;margin:0;padding:16px;background:#f3f4f6}
.hoja{max-width:800px;margin:0 auto;background:#fff;border:1px solid #333;padding:0;position:relative}
.cab{display:grid;grid-template-columns:1fr 70px 1fr;border-bottom:1px solid #333}
.cab>div{padding:12px 14px;font-size:12px;line-height:1.5}.cab h1{font-size:20px;margin:0 0 6px}
.letra{border-left:1px solid #333;border-right:1px solid #333;text-align:center;padding:6px 0!important}
.letra b{display:block;font-size:40px;line-height:1}.letra small{font-size:9px}
.der h2{margin:0 0 6px;font-size:18px}.cli{padding:10px 14px;border-bottom:1px solid #333;font-size:12px;line-height:1.6}
table{width:100%;border-collapse:collapse;font-size:12px}th{background:#e5e7eb;text-align:left;padding:6px 8px;border-bottom:1px solid #333}
td{padding:6px 8px;border-bottom:1px solid #e5e7eb}.n{text-align:right;white-space:nowrap}
.tot{padding:10px 14px;border-top:1px solid #333;font-size:13px;text-align:right;line-height:1.7}.tot b{font-size:18px}
.pie{display:flex;gap:14px;align-items:center;padding:10px 14px;border-top:1px solid #333;font-size:12px}
.demo{position:absolute;top:40%;left:0;right:0;text-align:center;font-size:44px;color:rgba(220,38,38,.18);font-weight:bold;transform:rotate(-18deg);pointer-events:none}
.acc{max-width:800px;margin:0 auto 12px;display:flex;gap:8px;justify-content:flex-end}
.acc button{padding:8px 14px;border:0;border-radius:8px;background:#4f46e5;color:#fff;font-weight:bold;cursor:pointer}
@media print{body{background:#fff;padding:0}.acc{display:none}.hoja{border:1px solid #333}}
</style></head><body>
<div class="acc"><button onclick="window.print()">Imprimir / Guardar PDF</button></div>
<div class="hoja">
${demo ? `<div class="demo">${f.modo === "demo" ? "DEMO — NO VÁLIDO" : "PRUEBA — NO VÁLIDO"}</div>` : ""}
<div class="cab">
 <div><h1>${xmlEscape(e.nombre_fantasia || e.razon_social || "")}</h1>
  ${e.nombre_fantasia ? `<div><b>Razón social:</b> ${xmlEscape(e.razon_social || "")}</div>` : ""}
  <div><b>Domicilio:</b> ${xmlEscape(e.domicilio || "-")}</div>
  <div><b>Condición frente al IVA:</b> ${e.condicion_iva === "Monotributista" ? "Responsable Monotributo" : xmlEscape(e.condicion_iva || "")}</div></div>
 <div class="letra"><b>${letra}</b><small>COD. ${String(f.cbte_tipo).padStart(2, "0")}</small></div>
 <div class="der"><h2>FACTURA</h2>
  <div><b>Punto de venta:</b> ${pv} &nbsp; <b>Comp. Nro:</b> ${nro}</div>
  <div><b>Fecha de emisión:</b> ${fecha}</div>
  <div><b>CUIT:</b> ${xmlEscape(e.cuit || "")}</div>
  <div><b>Ingresos Brutos:</b> ${xmlEscape(e.iibb || e.cuit || "")}</div>
  <div><b>Inicio de actividades:</b> ${xmlEscape(e.inicio_actividades || "-")}</div></div>
</div>
<div class="cli">
 <div><b>Cliente:</b> ${xmlEscape(f.cliente_nombre || "Consumidor Final")} ${docTxt ? `&nbsp; <b>${xmlEscape(docTxt)}</b>` : ""}</div>
 <div><b>Condición frente al IVA:</b> ${xmlEscape(f.cliente_condicion_iva || "Consumidor Final")}${f.cliente_domicilio ? ` &nbsp; <b>Domicilio:</b> ${xmlEscape(f.cliente_domicilio)}` : ""}</div>
 <div><b>Condición de venta:</b> Contado</div>
</div>
<table><thead><tr><th>Descripción</th><th class="n">Cant.</th><th class="n">Precio unit.</th>${discrimina ? `<th class="n">IVA</th>` : ""}<th class="n">Subtotal</th></tr></thead><tbody>${filas}</tbody></table>
<div class="tot">
 ${discrimina ? `<div>Importe neto gravado: ${pesos(f.importe_neto)}</div><div>IVA: ${pesos(f.importe_iva)}</div>` : ""}
 ${Number(f.importe_exento) > 0 ? `<div>Importe exento: ${pesos(f.importe_exento)}</div>` : ""}
 <div><b>Total: ${pesos(f.importe_total)}</b></div>
 ${letra === "B" ? `<div style="font-size:11px;color:#555">Régimen de Transparencia Fiscal al Consumidor (Ley 27.743) — IVA contenido: ${pesos(f.importe_iva)}</div>` : ""}
</div>
<div class="pie">
 ${qr ? `<img src="${qr}" width="120" height="120" alt="QR ARCA">` : ""}
 <div>${f.cae ? `<div><b>Comprobante autorizado por ARCA</b></div><div><b>CAE:</b> ${f.cae}</div><div><b>Vencimiento del CAE:</b> ${vto}</div>` : `<div><b>Comprobante de demostración: no tiene validez fiscal.</b></div>`}</div>
</div>
</div></body></html>`;
}

// Para pruebas locales.
export const _interno = { cifrar, descifrar, firmarTra, armarTra, infoCertificado, certCorrespondeAClave, calcularImportes, htmlComprobante, tipoSegunCondiciones, hoyAR };

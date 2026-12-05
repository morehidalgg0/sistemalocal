import React, { useEffect, useState } from 'react';
import { Receipt, Shield, Upload, Download, CheckCircle2, AlertTriangle, PlugZap, Plus, Printer, KeyRound, FileText, Trash2 } from 'lucide-react';
import FacturarModal, { imprimirFactura } from './FacturarModal';

// Apartado de Facturación electrónica ARCA (ex AFIP): datos fiscales, certificado y comprobantes emitidos.
const inputCls = 'w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-sm text-white disabled:opacity-60';
const labelCls = 'block text-xs font-semibold text-slate-300 uppercase mb-1';
const pesos = (n) => '$ ' + Number(n || 0).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fechaCorta = (f) => (f ? new Date(f).toLocaleDateString('es-AR') : '');

const MODOS = [
  ['demo', 'Demo (pruebas internas, sin ARCA)'],
  ['homologacion', 'Homologación (pruebas con ARCA)'],
  ['produccion', 'Producción (facturas reales)'],
];

export default function Arca() {
  const [cfg, setCfg] = useState(null);
  const [form, setForm] = useState(null);
  const [cert, setCert] = useState({ texto: '', nombre: '' });
  const [clave, setClave] = useState({ texto: '', nombre: '' });
  const [guardando, setGuardando] = useState(false);
  const [msg, setMsg] = useState({ ok: '', error: '' });
  const [prueba, setPrueba] = useState(null);
  const [probando, setProbando] = useState(false);
  const [facturas, setFacturas] = useState([]);
  const [nueva, setNueva] = useState(false);
  const [tengoClave, setTengoClave] = useState(false);

  const cargar = async () => {
    try {
      const c = await fetch('/api/arca/config').then(r => r.json());
      setCfg(c);
      setForm({
        razon_social: c.razon_social, nombre_fantasia: c.nombre_fantasia, cuit: c.cuit, condicion_iva: c.condicion_iva,
        punto_venta: c.punto_venta, modo: c.modo, domicilio: c.domicilio, iibb: c.iibb,
        inicio_actividades: c.inicio_actividades, monto_identificacion: c.monto_identificacion,
      });
    } catch {
      setCfg({});
      setForm({});
    }
    fetch('/api/arca/facturas').then(r => (r.ok ? r.json() : [])).then(d => setFacturas(Array.isArray(d) ? d : [])).catch(() => {});
  };
  useEffect(() => { cargar(); }, []);

  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));
  const leerArchivo = (e, setter) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const rd = new FileReader();
    rd.onload = ev => setter({ texto: String(ev.target.result || ''), nombre: file.name });
    rd.readAsText(file);
    e.target.value = '';
  };

  const guardar = async (extra = {}) => {
    setGuardando(true);
    setMsg({ ok: '', error: '' });
    try {
      const r = await fetch('/api/arca/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...form, ...extra,
          certificado: cert.texto || undefined,
          clavePrivada: clave.texto || undefined,
        }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'No se pudo guardar');
      setMsg({ ok: cert.texto ? '¡Certificado cargado! Ahora tocá "Probar conexión".' : 'Datos guardados.', error: '' });
      setCert({ texto: '', nombre: '' });
      setClave({ texto: '', nombre: '' });
      await cargar();
    } catch (e) {
      setMsg({ ok: '', error: e.message });
    } finally {
      setGuardando(false);
    }
  };

  const generarPedido = async (reemplazar = false) => {
    setMsg({ ok: '', error: '' });
    try {
      const r = await fetch('/api/arca/generar-clave', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cuit: form.cuit, razon_social: form.razon_social, reemplazar }),
      });
      const d = await r.json();
      if (r.status === 409 && d.confirmar) {
        if (window.confirm(d.error + '\n\n¿Generar uno nuevo igual?')) return generarPedido(true);
        return;
      }
      if (!r.ok) throw new Error(d.error || 'No se pudo generar');
      window.location.href = '/api/arca/csr';
      setMsg({ ok: 'Se descargó el archivo del pedido (.csr). Seguí con el paso 2.', error: '' });
      await cargar();
    } catch (e) {
      setMsg({ ok: '', error: e.message });
    }
  };

  const probar = async () => {
    setProbando(true);
    setPrueba(null);
    try {
      const r = await fetch('/api/arca/probar', { method: 'POST' });
      const d = await r.json();
      setPrueba(r.ok ? d : { error: d.error });
    } catch (e) {
      setPrueba({ error: e.message });
    } finally {
      setProbando(false);
    }
  };

  const borrarPrueba = async (f) => {
    if (!window.confirm(`¿Borrar la factura de prueba ${f.tipo} Nº ${f.numero}?`)) return;
    await fetch(`/api/arca/facturas/${f.id}`, { method: 'DELETE' }).catch(() => {});
    cargar();
  };

  if (!cfg || !form) return <div className="text-slate-400 p-6">Cargando…</div>;

  const venceCert = cfg.certificado?.vence ? new Date(cfg.certificado.vence) : null;
  const certVencido = venceCert && venceCert < new Date();
  const paso1 = cfg.tiene_clave;
  const paso3 = cfg.tiene_certificado;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between bg-slate-900/90 p-4 sm:p-6 rounded-2xl border border-slate-800 gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white flex items-center gap-2">
            <Receipt className="w-6 h-6 text-indigo-400" />
            Facturación electrónica ARCA
          </h1>
          <p className="text-slate-400 text-sm mt-1">Datos fiscales, certificado de ARCA y facturas emitidas.</p>
        </div>
        <div className="flex items-center gap-2">
          <span className={`px-3 py-1 rounded-full text-xs font-semibold border ${
            cfg.modo === 'produccion' ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
              : cfg.modo === 'homologacion' ? 'bg-sky-500/10 text-sky-400 border-sky-500/20'
              : 'bg-amber-500/10 text-amber-400 border-amber-500/20'}`}>
            {cfg.modo === 'produccion' ? 'Facturando de verdad' : cfg.modo === 'homologacion' ? 'Modo pruebas ARCA' : 'Modo Demo'}
          </span>
          <button onClick={() => setNueva(true)}
            className="bg-indigo-600 hover:bg-indigo-500 text-white font-medium px-4 py-2.5 rounded-xl shadow-lg shadow-indigo-600/30 transition flex items-center gap-2 text-sm">
            <Plus className="w-4 h-4" /> Nueva factura
          </button>
        </div>
      </div>

      {msg.ok && <div className="flex items-center gap-2 text-sm text-emerald-300 bg-emerald-500/10 border border-emerald-500/20 rounded-xl px-4 py-3"><CheckCircle2 className="w-4 h-4" />{msg.ok}</div>}
      {msg.error && <div className="flex items-center gap-2 text-sm text-rose-300 bg-rose-500/10 border border-rose-500/20 rounded-xl px-4 py-3"><AlertTriangle className="w-4 h-4" />{msg.error}</div>}

      <div className="grid grid-cols-1 xl:grid-cols-5 gap-6">
        {/* Datos fiscales */}
        <div className="xl:col-span-3 bg-slate-900/90 border border-slate-800 rounded-2xl p-4 sm:p-6 space-y-4">
          <h3 className="text-white font-bold">Datos del comercio</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="sm:col-span-2">
              <label className={labelCls}>Razón social (como figura en ARCA)</label>
              <input className={inputCls} value={form.razon_social} onChange={e => set('razon_social', e.target.value)} placeholder="Ej: Pérez Juan" />
            </div>
            <div>
              <label className={labelCls}>Nombre de fantasía</label>
              <input className={inputCls} value={form.nombre_fantasia} onChange={e => set('nombre_fantasia', e.target.value)} placeholder="NewPoint" />
            </div>
            <div>
              <label className={labelCls}>CUIT (11 números)</label>
              <input className={inputCls} inputMode="numeric" maxLength={13} value={form.cuit} onChange={e => set('cuit', e.target.value)} placeholder="20123456789" />
            </div>
            <div>
              <label className={labelCls}>Categoría</label>
              <select className={inputCls} value={form.condicion_iva} onChange={e => set('condicion_iva', e.target.value)}>
                <option value="Monotributista">Monotributista (Factura C)</option>
                <option value="Responsable Inscripto">Responsable Inscripto (Factura A / B)</option>
              </select>
            </div>
            <div>
              <label className={labelCls}>Punto de venta (Web Services)</label>
              <input className={inputCls} type="number" min="1" value={form.punto_venta} onChange={e => set('punto_venta', e.target.value)} />
            </div>
            <div className="sm:col-span-2">
              <label className={labelCls}>Domicilio comercial</label>
              <input className={inputCls} value={form.domicilio} onChange={e => set('domicilio', e.target.value)} placeholder="Calle 123, Mar del Plata" />
            </div>
            <div>
              <label className={labelCls}>Ingresos Brutos</label>
              <input className={inputCls} value={form.iibb} onChange={e => set('iibb', e.target.value)} placeholder="Igual al CUIT si no sabés" />
            </div>
            <div>
              <label className={labelCls}>Inicio de actividades</label>
              <input className={inputCls} value={form.inicio_actividades} onChange={e => set('inicio_actividades', e.target.value)} placeholder="01/03/2020" />
            </div>
            <div>
              <label className={labelCls}>Modo</label>
              <select className={inputCls} value={form.modo} onChange={e => set('modo', e.target.value)}>
                {MODOS.map(([id, l]) => <option key={id} value={id}>{l}</option>)}
              </select>
            </div>
            <div>
              <label className={labelCls}>Pedir DNI desde ($)</label>
              <input className={inputCls} type="number" min="0" value={form.monto_identificacion} onChange={e => set('monto_identificacion', e.target.value)} />
            </div>
          </div>
          <p className="text-[11px] text-slate-500">
            "Pedir DNI desde": a partir de ese total ARCA no acepta facturas a consumidor final sin DNI o CUIT. Confirmá el monto vigente con el contador.
          </p>

          {/* Certificado */}
          <div className="border-t border-dashed border-slate-700 pt-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-white font-semibold flex items-center gap-2"><KeyRound className="w-4 h-4 text-indigo-400" /> Certificado de ARCA</h4>
              {cfg.certificado_ok
                ? <span className={`px-2.5 py-0.5 rounded-full text-xs font-semibold ${certVencido ? 'bg-rose-500/10 text-rose-400' : 'bg-emerald-500/10 text-emerald-400'}`}>{certVencido ? 'Vencido' : 'Cargado'}</span>
                : <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-500/10 text-amber-400">Falta cargar</span>}
            </div>
            {cfg.certificado && (
              <div className="text-xs text-slate-400">
                CUIT del certificado: <b className="text-slate-200">{cfg.certificado.cuit || '—'}</b> · vence el <b className={certVencido ? 'text-rose-400' : 'text-slate-200'}>{fechaCorta(cfg.certificado.vence)}</b>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-sm text-slate-200 cursor-pointer">
                <Upload className="w-4 h-4" />
                <span className="truncate">{cert.nombre || 'Subir certificado (.crt)'}</span>
                <input type="file" accept=".crt,.pem,.cer" className="hidden" onChange={e => leerArchivo(e, setCert)} />
              </label>
              {tengoClave ? (
                <label className="flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-sm text-slate-200 cursor-pointer">
                  <Upload className="w-4 h-4" />
                  <span className="truncate">{clave.nombre || 'Subir clave privada (.key)'}</span>
                  <input type="file" accept=".key,.pem" className="hidden" onChange={e => leerArchivo(e, setClave)} />
                </label>
              ) : (
                <button type="button" onClick={() => setTengoClave(true)} className="text-xs text-slate-500 hover:text-slate-300 text-left sm:text-center">
                  ¿Ya tenés tu propia clave privada (.key)? Tocá acá
                </button>
              )}
            </div>
          </div>

          <div className="flex flex-col sm:flex-row gap-2 pt-2">
            <button onClick={() => guardar()} disabled={guardando}
              className="flex-1 bg-indigo-600 hover:bg-indigo-500 disabled:bg-slate-700 text-white font-semibold px-4 py-2.5 rounded-xl text-sm">
              {guardando ? 'Guardando…' : 'Guardar'}
            </button>
            <button onClick={probar} disabled={probando || cfg.modo === 'demo'} title={cfg.modo === 'demo' ? 'Elegí Homologación o Producción y guardá' : ''}
              className="flex-1 inline-flex items-center justify-center gap-2 bg-slate-800 hover:bg-slate-700 disabled:opacity-50 border border-slate-700 text-slate-200 font-semibold px-4 py-2.5 rounded-xl text-sm">
              <PlugZap className="w-4 h-4" /> {probando ? 'Probando…' : 'Probar conexión con ARCA'}
            </button>
          </div>

          {prueba && (
            prueba.error ? (
              <div className="text-sm text-rose-300 bg-rose-500/10 border border-rose-500/20 rounded-xl px-4 py-3">{prueba.error}</div>
            ) : (
              <div className="text-sm text-emerald-300 bg-emerald-500/10 border border-emerald-500/20 rounded-xl px-4 py-3 space-y-1">
                <div className="font-semibold">¡Conectado con ARCA!</div>
                <div className="text-slate-300 text-xs">
                  Puntos de venta habilitados: {prueba.puntos.length ? prueba.puntos.filter(p => !p.baja).map(p => `${p.numero}${p.bloqueado ? ' (bloqueado)' : ''}`).join(', ') : 'ninguno todavía'}
                  {prueba.puntos.length > 0 && !prueba.puntos.some(p => p.numero === Number(cfg.punto_venta)) && (
                    <span className="block text-amber-300">Ojo: el punto de venta {cfg.punto_venta} no figura. Poné uno de la lista y guardá.</span>
                  )}
                  {prueba.ultimo != null && typeof prueba.ultimo === 'number' && <span className="block">Última factura en ese punto de venta: Nº {prueba.ultimo}</span>}
                  {prueba.aviso && <span className="block text-amber-300">{prueba.aviso}</span>}
                </div>
              </div>
            )
          )}
        </div>

        {/* Pasos */}
        <div className="xl:col-span-2 space-y-4">
          <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-4 sm:p-6 space-y-4">
            <h3 className="text-white font-bold">Cómo activarlo (una sola vez)</h3>
            <ol className="space-y-4 text-sm text-slate-300">
              <li className="flex gap-3">
                <Paso n={1} hecho={paso1} />
                <div className="space-y-2">
                  <div>Completá <b>razón social</b> y <b>CUIT</b>, tocá <b>Guardar</b> y después:</div>
                  <button onClick={() => generarPedido()} className="inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold">
                    <FileText className="w-3.5 h-3.5" /> Generar pedido de certificado
                  </button>
                  {cfg.tiene_csr && (
                    <a href="/api/arca/csr" className="ml-2 inline-flex items-center gap-1 text-xs text-indigo-400 hover:underline"><Download className="w-3.5 h-3.5" /> Bajar de nuevo</a>
                  )}
                  <div className="text-xs text-slate-500">Se descarga un archivo <code>.csr</code>. La clave secreta queda guardada acá, cifrada.</div>
                </div>
              </li>
              <li className="flex gap-3">
                <Paso n={2} hecho={paso3} />
                <div>
                  Entrá a <b>arca.gob.ar</b> con la clave fiscal del dueño del CUIT → servicio <b>"Administración de Certificados Digitales"</b> → agregá un alias (ej. <i>newpoint</i>), subí el <code>.csr</code> y descargá el certificado <code>.crt</code>.
                </div>
              </li>
              <li className="flex gap-3">
                <Paso n={3} hecho={paso3} />
                <div>Acá: <b>Subir certificado (.crt)</b> y <b>Guardar</b>.</div>
              </li>
              <li className="flex gap-3">
                <Paso n={4} />
                <div>
                  En ARCA → <b>"Administrador de Relaciones de Clave Fiscal"</b> → Nueva relación → servicio <b>"Facturación Electrónica" (wsfe)</b> → representante: el alias del paso 2.
                </div>
              </li>
              <li className="flex gap-3">
                <Paso n={5} />
                <div>
                  En ARCA → <b>"Administración de puntos de venta y domicilios"</b> → crear un punto de venta tipo <b>"Factura electrónica – Monotributo / RECE – Web Services"</b>. Poné ese número arriba.
                </div>
              </li>
              <li className="flex gap-3">
                <Paso n={6} />
                <div>Elegí modo <b>Producción</b>, guardá y tocá <b>Probar conexión</b>. ¡Listo para facturar!</div>
              </li>
            </ol>
          </div>
          <div className="bg-indigo-500/5 border border-indigo-500/20 rounded-2xl p-4 text-xs text-slate-400 flex gap-3">
            <Shield className="w-5 h-5 text-indigo-400 shrink-0" />
            <div>La clave privada se guarda cifrada (AES-256) y nunca se muestra ni se descarga. Se usa solo para pedir la autorización de cada factura.</div>
          </div>
        </div>
      </div>

      {/* Facturas emitidas */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-2xl overflow-hidden">
        <div className="px-4 sm:px-6 py-4 border-b border-slate-800 text-white font-bold">Facturas emitidas ({facturas.length})</div>
        {facturas.length === 0 ? (
          <div className="text-center py-10 text-slate-500 text-sm">Todavía no hay facturas. Podés emitir desde Ventas, Servicio Técnico o con "Nueva factura".</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-800/60 text-xs font-semibold text-slate-400 uppercase">
                <tr>
                  <th className="py-3 px-4">Fecha</th><th className="py-3 px-4">Comprobante</th><th className="py-3 px-4">Cliente</th>
                  <th className="py-3 px-4 text-right">Total</th><th className="py-3 px-4">CAE</th><th className="py-3 px-4"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {facturas.map(f => (
                  <tr key={f.id} className="hover:bg-slate-800/40">
                    <td className="py-3 px-4 text-slate-400 whitespace-nowrap">{fechaCorta(f.fecha)}</td>
                    <td className="py-3 px-4 text-white whitespace-nowrap">
                      {f.tipo} {String(f.punto_venta).padStart(5, '0')}-{String(f.numero).padStart(8, '0')}
                      {f.modo !== 'produccion' && <span className="ml-2 text-[10px] px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-400">{f.modo === 'demo' ? 'DEMO' : 'PRUEBA'}</span>}
                    </td>
                    <td className="py-3 px-4 text-slate-300">{f.cliente_nombre}{f.doc_tipo !== '99' && <span className="text-xs text-slate-500 block">{f.doc_tipo} {f.doc_nro}</span>}</td>
                    <td className="py-3 px-4 text-right font-mono text-white">{pesos(f.importe_total)}</td>
                    <td className="py-3 px-4 text-xs text-slate-400 font-mono">{f.cae || '—'}</td>
                    <td className="py-3 px-4 text-right">
                      <button onClick={() => imprimirFactura(f.id)} title="Ver / imprimir" className="p-2 rounded-lg text-slate-400 hover:text-indigo-400 hover:bg-indigo-500/10"><Printer className="w-4 h-4" /></button>
                      {f.modo !== 'produccion' && (
                        <button onClick={() => borrarPrueba(f)} title="Borrar factura de prueba" className="p-2 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/10"><Trash2 className="w-4 h-4" /></button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {nueva && <FacturarModal inicial={{ origen: 'manual' }} onClose={() => setNueva(false)} onEmitida={() => cargar()} />}
    </div>
  );
}

function Paso({ n, hecho }) {
  return (
    <span className={`shrink-0 w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold ${hecho ? 'bg-emerald-500 text-white' : 'bg-slate-800 text-slate-300 border border-slate-700'}`}>
      {hecho ? '✓' : n}
    </span>
  );
}

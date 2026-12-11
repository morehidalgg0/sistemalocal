import fallbackData from "../data/fallbackData";
import React, { useState, useEffect, useMemo } from 'react';
import { Wrench, Plus, Search, Pencil, Trash2, MessageCircle, X, Package, ClipboardList, Users, Receipt } from 'lucide-react';
import FacturarModal, { imprimirFactura } from './FacturarModal';
import PanelTecnicos from './TecnicosPanel';

// ===================== Estados de una orden =====================
const ESTADOS = [
  { id: 'Presupuesto', label: 'Presupuesto (sin enviar)', color: 'bg-slate-500/10 text-slate-300 border-slate-500/30' },
  { id: 'Presupuesto enviado', label: 'Presupuesto enviado', color: 'bg-violet-500/10 text-violet-300 border-violet-500/30' },
  { id: 'En Taller', label: 'Aprobado / En taller', color: 'bg-amber-500/10 text-amber-400 border-amber-500/20' },
  { id: 'Listo para Retirar', label: 'Listo para retirar', color: 'bg-sky-500/10 text-sky-400 border-sky-500/20' },
  { id: 'Entregado y Cobrado', label: 'Entregado y cobrado', color: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20' },
  { id: 'Rechazado', label: 'Rechazado / Sin reparación', color: 'bg-rose-500/10 text-rose-400 border-rose-500/20' },
];
const estadoInfo = (id) => ESTADOS.find(e => e.id === id) || { id, label: id || 'Sin estado', color: 'bg-slate-500/10 text-slate-300 border-slate-500/30' };

const FILTROS = [
  { id: 'activas', label: 'Activas', match: (e) => e !== 'Entregado y Cobrado' && e !== 'Rechazado' },
  { id: 'presupuestos', label: 'Presupuestos', match: (e) => e === 'Presupuesto' || e === 'Presupuesto enviado' || e === 'Pendiente' },
  { id: 'taller', label: 'En taller', match: (e) => e === 'En Taller' },
  { id: 'listos', label: 'Listos', match: (e) => e === 'Listo para Retirar' },
  { id: 'cerradas', label: 'Entregadas / Rechazadas', match: (e) => e === 'Entregado y Cobrado' || e === 'Rechazado' },
  { id: 'todas', label: 'Todas', match: () => true },
];

const TECNICOS_DEFAULT = ['Taller Interno', 'Rosario Técnica', 'Apple Becker', 'Huevo y Alegre'];
const NOMBRE_LOCAL = 'New Point';

// ===================== Ayudas =====================
const num = (v) => parseFloat(String(v ?? '').replace(',', '.')) || 0;

function formatoMonto(valor, moneda) {
  const n = Math.round(num(valor) * 100) / 100;
  if (moneda === 'USD') return `US$ ${n.toLocaleString('es-AR', { maximumFractionDigits: 2 })}`;
  return `$ ${Math.round(n).toLocaleString('es-AR')}`;
}

// Lee el detalle del presupuesto guardado (texto JSON) o lo arma con los números de órdenes viejas.
function leerDetalle(r) {
  if (r && r.presupuesto_detalle) {
    try {
      const d = typeof r.presupuesto_detalle === 'string' ? JSON.parse(r.presupuesto_detalle) : r.presupuesto_detalle;
      if (d && Array.isArray(d.items)) return { moneda: 'ARS', validez_dias: 7, garantia: '', ...d };
    } catch {}
  }
  const items = [];
  if (num(r?.costo_repuesto_usd)) items.push({ descripcion: 'Repuesto', cantidad: 1, precio: num(r.costo_repuesto_usd), tipo: 'repuesto' });
  if (num(r?.mano_obra_usd)) items.push({ descripcion: 'Mano de obra', cantidad: 1, precio: num(r.mano_obra_usd), tipo: 'mano_obra' });
  if (!items.length && num(r?.total_presupuesto_usd)) items.push({ descripcion: 'Reparación', cantidad: 1, precio: num(r.total_presupuesto_usd), tipo: 'mano_obra' });
  return { moneda: 'USD', items, validez_dias: 7, garantia: '' };
}

const totalItems = (items, tipo) =>
  (items || []).filter(i => !tipo || i.tipo === tipo).reduce((a, i) => a + num(i.precio) * (num(i.cantidad) || 1), 0);

// Pasa el teléfono al formato que pide WhatsApp (Argentina: 549 + código de área + número).
// Si no tiene código de área se asume Mar del Plata (223).
function telefonoWhatsApp(tel) {
  let d = String(tel || '').replace(/\D/g, '');
  if (!d) return '';
  if (d.startsWith('00')) d = d.slice(2);
  if (d.startsWith('54')) {
    d = d.slice(2);
    if (d.startsWith('9')) d = d.slice(1);
  }
  if (d.startsWith('0')) d = d.slice(1);
  // Quitar el "15" que se escribe después del código de área (ej. 223 15 512-3456)
  if (d.length === 12) {
    for (const largoArea of [3, 4, 2]) {
      if (d.slice(largoArea, largoArea + 2) === '15') { d = d.slice(0, largoArea) + d.slice(largoArea + 2); break; }
    }
  }
  if (d.length === 9 && d.startsWith('15')) d = d.slice(2);
  if (d.length === 7) d = '223' + d;
  if (d.length !== 10) return '';
  return '549' + d;
}

function mostrarTelefono(wa) {
  if (!wa) return '';
  const d = wa.slice(3);
  return `+54 9 ${d.slice(0, 3)} ${d.slice(3, 6)}-${d.slice(6)}`;
}

const primerNombre = (nombre) => String(nombre || '').trim().split(/\s+/)[0] || '';

// Al cliente le llega solo el total: el detalle (mano de obra, repuestos) queda en el sistema.
function mensajePresupuesto(r, det) {
  const m = det.moneda;
  return [
    `Hola ${primerNombre(r.cliente_nombre)}! 👋 Te pasamos el presupuesto de *${NOMBRE_LOCAL}* para tu *${r.equipo}*.`,
    '',
    r.problema_reportado ? `🔧 *Falla:* ${r.problema_reportado}` : null,
    r.diagnostico_tecnico ? `🔎 *Diagnóstico:* ${r.diagnostico_tecnico}` : null,
    '',
    `💰 *Total de la reparación: ${formatoMonto(totalItems(det.items), m)}*`,
    num(det.validez_dias) ? `⏱ Presupuesto válido por ${num(det.validez_dias)} días.` : null,
    det.garantia ? `🛡 Garantía: ${det.garantia}.` : null,
    r.observaciones ? `📝 ${r.observaciones}` : null,
    '',
    '¿Querés que avancemos con la reparación? Respondé este mensaje para confirmar. ¡Gracias!',
  ].filter(p => p !== null).join('\n').replace(/\n{3,}/g, '\n\n');
}

function mensajeListo(r, det) {
  const total = totalItems(det.items);
  return [
    `Hola ${primerNombre(r.cliente_nombre)}! 👋 Te escribimos de *${NOMBRE_LOCAL}*.`,
    '',
    `✅ Tu *${r.equipo}* ya está listo para retirar.`,
    total ? `💰 Total a abonar: *${formatoMonto(total, det.moneda)}*` : null,
    '',
    '¡Te esperamos!',
  ].filter(p => p !== null).join('\n');
}

// Una orden puede tener varios técnicos: se guardan juntos como "Ana + Beto".
const SEP_TECNICOS = ' + ';
const tecnicosDe = (r) => String(r?.tecnico_asignado || '').split(SEP_TECNICOS).map(t => t.trim()).filter(Boolean);

const urlWhatsApp = (wa, texto) => `https://wa.me/${wa}?text=${encodeURIComponent(texto)}`;

export { ESTADOS, estadoInfo, leerDetalle, totalItems, formatoMonto, telefonoWhatsApp, mostrarTelefono, num, tecnicosDe };

// ===================== Formulario vacío =====================
const nuevoForm = () => ({
  id: null,
  equipo: '',
  imei: '',
  cliente_nombre: '',
  cliente_telefono: '',
  problema_reportado: '',
  diagnostico_tecnico: '',
  tecnicos: ['Taller Interno'],
  estado: 'Presupuesto',
  observaciones: '',
  moneda: 'ARS',
  validez_dias: 7,
  garantia: '30 días',
  items: [{ descripcion: 'Mano de obra', cantidad: 1, precio: '', tipo: 'mano_obra' }],
});

const inputCls = 'w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-sm text-white';
const labelCls = 'block text-xs font-semibold text-slate-300 uppercase mb-1';

export default function Taller({ config, onDataChange }) {
  const [reparaciones, setReparaciones] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [form, setForm] = useState(nuevoForm);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');
  const [filtro, setFiltro] = useState('activas');
  const [busqueda, setBusqueda] = useState('');
  const [inventario, setInventario] = useState([]);
  const [buscaRepuesto, setBuscaRepuesto] = useState('');
  const [vista, setVista] = useState('ordenes'); // 'ordenes' | 'tecnicos'
  const [perfilTecnico, setPerfilTecnico] = useState(null);
  const [tecnicos, setTecnicos] = useState([]);
  const [facturando, setFacturando] = useState(null);
  const [facturas, setFacturas] = useState({}); // id de orden -> factura emitida
  const cargarFacturas = () =>
    fetch('/api/arca/facturas?origen=reparacion').then(r => (r.ok ? r.json() : [])).then(d => {
      const m = {};
      (Array.isArray(d) ? d : []).forEach(f => { if (!m[f.origen_id]) m[f.origen_id] = f; });
      setFacturas(m);
    }).catch(() => {});
  useEffect(() => { cargarFacturas(); }, []);
  const abrirFactura = (r) => {
    const det = leerDetalle(r);
    const dolar = parseFloat(config?.dolar_blue) || 0;
    const aPesos = (n) => (det.moneda === 'USD' ? n * dolar : n);
    const items = (det.items || []).filter(i => num(i.precio) > 0).map(i => ({
      descripcion: i.tipo === 'mano_obra' ? (i.descripcion || 'Mano de obra') + ` - ${r.equipo || ''}`.replace(/ - $/, '') : (i.descripcion || 'Repuesto'),
      cantidad: num(i.cantidad) || 1,
      precio: aPesos(num(i.precio)),
    }));
    setFacturando({
      origen: 'reparacion',
      origen_id: r.id,
      cliente_nombre: r.cliente_nombre || '',
      concepto: (det.items || []).some(i => i.tipo !== 'mano_obra' && num(i.precio) > 0) ? 3 : 2, // 2 = servicios, 3 = productos y servicios
      items: items.length ? items : [{ descripcion: `Reparación ${r.equipo || ''}`.trim(), cantidad: 1, precio: aPesos(totalItems(det.items)) }],
    });
  };

  const dolarCotiz = num(config?.dolar_blue) || 1480;

  useEffect(() => {
    fetchReparaciones();
    fetchTecnicos();
    fetch('/api/inventario').then(r => (r.ok ? r.json() : [])).then(d => setInventario(Array.isArray(d) ? d : [])).catch(() => {});
  }, []);

  const fetchTecnicos = async () => {
    try {
      const data = await fetch('/api/tecnicos').then(r => (r.ok ? r.json() : null));
      if (Array.isArray(data)) setTecnicos(data);
    } catch {}
  };

  // Técnicos que se pueden elegir en una orden (activos); si la API no responde, la lista de siempre.
  const nombresTecnicos = tecnicos.length
    ? tecnicos.filter(t => t.activo !== false).map(t => t.nombre)
    : TECNICOS_DEFAULT;

  const verTecnico = (nombre) => {
    setPerfilTecnico(nombre);
    setVista('tecnicos');
  };

  const fetchReparaciones = async () => {
    try {
      const res = await fetch('/api/reparaciones');
      const data = await res.json();
      setReparaciones(Array.isArray(data) ? data : []);
    } catch (err) {
      console.warn("Using fallback reparaciones:", err);
      setReparaciones(fallbackData.reparaciones || []);
    } finally {
      setLoading(false);
    }
  };

  const lista = useMemo(() => {
    const f = FILTROS.find(x => x.id === filtro) || FILTROS[0];
    const q = busqueda.trim().toLowerCase();
    return reparaciones
      .filter(r => f.match(r.estado))
      .filter(r => !q || [r.cliente_nombre, r.cliente_telefono, r.equipo, r.imei, r.problema_reportado]
        .some(v => String(v || '').toLowerCase().includes(q)))
      .sort((a, b) => (new Date(b.fecha_ingreso || 0) - new Date(a.fecha_ingreso || 0)) || (b.id - a.id));
  }, [reparaciones, filtro, busqueda]);

  const contar = (id) => reparaciones.filter(r => FILTROS.find(x => x.id === id).match(r.estado)).length;

  // ---------- Modal ----------
  const abrirNueva = (tecnico) => {
    const f = nuevoForm();
    if (typeof tecnico === 'string' && tecnico) f.tecnicos = [tecnico];
    else if (nombresTecnicos.length && !nombresTecnicos.includes(f.tecnicos[0])) f.tecnicos = [nombresTecnicos[0]];
    setForm(f);
    setError('');
    setBuscaRepuesto('');
    setShowModal(true);
  };

  const abrirEditar = (r) => {
    const det = leerDetalle(r);
    setForm({
      id: r.id,
      equipo: r.equipo || '',
      imei: r.imei || '',
      cliente_nombre: r.cliente_nombre || '',
      cliente_telefono: r.cliente_telefono || '',
      problema_reportado: r.problema_reportado || '',
      diagnostico_tecnico: r.diagnostico_tecnico || '',
      tecnicos: tecnicosDe(r).length ? tecnicosDe(r) : ['Taller Interno'],
      estado: r.estado || 'Presupuesto',
      observaciones: r.observaciones || '',
      moneda: det.moneda,
      validez_dias: det.validez_dias,
      garantia: det.garantia || '',
      items: det.items.length ? det.items.map(i => ({ ...i })) : [{ descripcion: 'Mano de obra', cantidad: 1, precio: '', tipo: 'mano_obra' }],
    });
    setError('');
    setBuscaRepuesto('');
    setShowModal(true);
  };

  const setItem = (idx, campo, valor) =>
    setForm(f => ({ ...f, items: f.items.map((it, i) => (i === idx ? { ...it, [campo]: valor } : it)) }));
  const quitarItem = (idx) => setForm(f => ({ ...f, items: f.items.filter((_, i) => i !== idx) }));
  const agregarItem = (item) => setForm(f => ({ ...f, items: [...f.items, item] }));

  // Precio de un ítem del stock en la moneda del presupuesto (precio de venta; si no tiene, el costo)
  const precioInventario = (it, moneda) => {
    const usd = num(it.precio_venta_usd) || num(it.costo_usd);
    const ars = num(it.precio_venta_pesos) || num(it.costo_pesos);
    if (moneda === 'USD') return usd || (ars ? Math.round((ars / dolarCotiz) * 100) / 100 : 0);
    return ars || (usd ? Math.round(usd * dolarCotiz) : 0);
  };

  const sugerenciasRepuestos = useMemo(() => {
    const q = buscaRepuesto.trim().toLowerCase();
    if (q.length < 2) return [];
    return inventario
      .filter(i => String(i.nombre || '').toLowerCase().includes(q))
      .sort((a, b) => (/repuesto/i.test(b.categoria) ? 1 : 0) - (/repuesto/i.test(a.categoria) ? 1 : 0))
      .slice(0, 6);
  }, [inventario, buscaRepuesto]);

  // Al cambiar de moneda se convierten los precios ya cargados con el dólar del día
  const cambiarMoneda = (moneda) => {
    if (moneda === form.moneda) return;
    setForm(f => ({
      ...f,
      moneda,
      items: f.items.map(i => {
        if (i.precio === '' || i.precio === null || i.precio === undefined) return i;
        const p = num(i.precio);
        return { ...i, precio: moneda === 'USD' ? Math.round((p / dolarCotiz) * 100) / 100 : Math.round(p * dolarCotiz) };
      }),
    }));
  };

  const armarPayload = (f) => {
    const items = f.items
      .filter(i => String(i.descripcion || '').trim() || num(i.precio))
      .map(i => ({ descripcion: String(i.descripcion || '').trim(), cantidad: num(i.cantidad) || 1, precio: num(i.precio), tipo: i.tipo || 'repuesto' }));
    const aUSD = (v) => (f.moneda === 'USD' ? v : v / dolarCotiz);
    const aARS = (v) => (f.moneda === 'USD' ? v * dolarCotiz : v);
    const r2 = (v) => Math.round(v * 100) / 100;
    const rep = totalItems(items, 'repuesto');
    const mo = totalItems(items, 'mano_obra');
    const tot = totalItems(items);
    return {
      equipo: f.equipo.trim(),
      imei: f.imei.trim(),
      cliente_nombre: f.cliente_nombre.trim(),
      cliente_telefono: f.cliente_telefono.trim(),
      problema_reportado: f.problema_reportado.trim(),
      diagnostico_tecnico: f.diagnostico_tecnico.trim(),
      tecnico_asignado: f.tecnicos.join(SEP_TECNICOS),
      estado: f.estado,
      observaciones: f.observaciones.trim(),
      costo_repuesto_usd: r2(aUSD(rep)),
      costo_repuesto_pesos: r2(aARS(rep)),
      mano_obra_usd: r2(aUSD(mo)),
      mano_obra_pesos: r2(aARS(mo)),
      total_presupuesto_usd: r2(aUSD(tot)),
      total_presupuesto_pesos: r2(aARS(tot)),
      presupuesto_detalle: JSON.stringify({ moneda: f.moneda, items, validez_dias: num(f.validez_dias), garantia: f.garantia.trim(), cotizacion: dolarCotiz }),
    };
  };

  const guardar = async (f) => {
    const payload = armarPayload(f);
    const res = await fetch(f.id ? `/api/reparaciones/${f.id}` : '/api/reparaciones', {
      method: f.id ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) throw new Error('No se pudo guardar');
    return payload;
  };

  const handleSubmit = async (e, enviar = false) => {
    e?.preventDefault?.();
    setError('');
    if (!form.equipo.trim() || !form.cliente_nombre.trim() || !form.problema_reportado.trim()) {
      setError('Completá cliente, equipo y falla.');
      return;
    }
    if (!form.tecnicos.length) {
      setError('Elegí al menos un técnico.');
      return;
    }
    let wa = '';
    if (enviar) {
      wa = telefonoWhatsApp(form.cliente_telefono);
      if (!wa) { setError('Revisá el WhatsApp del cliente: tiene que tener código de área (ej. 223 512-3456).'); return; }
      if (!totalItems(form.items)) { setError('El presupuesto todavía no tiene montos.'); return; }
    }
    // ¿La orden pasa ahora a "Listo para retirar"? Entonces se avisa al cliente.
    const anterior = form.id ? reparaciones.find(x => x.id === form.id) : null;
    const waListo = !enviar && form.estado === 'Listo para Retirar' && anterior?.estado !== 'Listo para Retirar'
      ? telefonoWhatsApp(form.cliente_telefono) : '';
    // La pestaña de WhatsApp se abre en el momento del toque para que el navegador no la bloquee.
    const ventana = enviar || waListo ? window.open('', '_blank') : null;
    const f = enviar && form.estado === 'Presupuesto' ? { ...form, estado: 'Presupuesto enviado' } : form;
    setGuardando(true);
    try {
      const guardada = await guardar(f);
      if (enviar || waListo) {
        const url = enviar
          ? urlWhatsApp(wa, mensajePresupuesto(guardada, leerDetalle(guardada)))
          : urlWhatsApp(waListo, mensajeListo(guardada, leerDetalle(guardada)));
        if (ventana) ventana.location.href = url; else window.location.href = url;
      }
      setShowModal(false);
      fetchReparaciones();
      if (onDataChange) onDataChange();
    } catch (err) {
      if (ventana) ventana.close();
      setError('No se pudo guardar. Probá de nuevo.');
    } finally {
      setGuardando(false);
    }
  };

  // ---------- Acciones de cada tarjeta ----------
  // Al pasar una orden a "Listo para retirar" se abre WhatsApp con el aviso al cliente.
  const avisarSiQuedaLista = (r, estadoNuevo) => {
    if (estadoNuevo !== 'Listo para Retirar' || r.estado === 'Listo para Retirar') return;
    const wa = telefonoWhatsApp(r.cliente_telefono);
    if (wa) window.open(urlWhatsApp(wa, mensajeListo(r, leerDetalle(r))), '_blank');
  };

  const cambiarEstado = async (r, estado) => {
    setReparaciones(list => list.map(x => (x.id === r.id ? { ...x, estado } : x)));
    try {
      await fetch(`/api/reparaciones/${r.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ estado }),
      });
      if (onDataChange) onDataChange();
    } catch (err) {
      console.error("Error actualizando estado:", err);
    }
    fetchReparaciones();
  };

  const enviarWhatsApp = (r) => {
    const wa = telefonoWhatsApp(r.cliente_telefono);
    if (!wa) return;
    const det = leerDetalle(r);
    const texto = r.estado === 'Listo para Retirar' ? mensajeListo(r, det) : mensajePresupuesto(r, det);
    window.open(urlWhatsApp(wa, texto), '_blank');
    if (r.estado === 'Presupuesto') cambiarEstado(r, 'Presupuesto enviado');
  };

  const borrar = async (r) => {
    if (!window.confirm(`¿Borrar la orden de ${r.cliente_nombre} (${r.equipo})? No se puede deshacer.`)) return;
    try {
      await fetch(`/api/reparaciones/${r.id}`, { method: 'DELETE' });
    } catch {}
    fetchReparaciones();
    if (onDataChange) onDataChange();
  };

  const totalForm = totalItems(form.items);
  const waForm = telefonoWhatsApp(form.cliente_telefono);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between bg-slate-900/90 p-4 sm:p-6 rounded-2xl border border-slate-800 gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white flex items-center gap-2">
            <Wrench className="w-6 h-6 text-amber-400" />
            Servicio Técnico & Reparaciones
          </h1>
          <p className="text-slate-400 text-sm mt-1">
            Presupuestos, órdenes de trabajo y aviso al cliente por WhatsApp.
          </p>
        </div>
        <button
          onClick={() => abrirNueva()}
          className="bg-amber-600 hover:bg-amber-500 text-white font-medium px-4 py-2.5 rounded-xl shadow-lg shadow-amber-600/30 transition flex items-center gap-2 text-sm justify-center"
        >
          <Plus className="w-4 h-4" />
          Nuevo presupuesto
        </button>
      </div>

      {/* Pestañas: órdenes / técnicos */}
      <div className="flex gap-2 border-b border-slate-800">
        {[['ordenes', 'Órdenes y presupuestos', ClipboardList], ['tecnicos', 'Técnicos', Users]].map(([id, label, Icon]) => (
          <button
            key={id}
            onClick={() => { setVista(id); if (id === 'tecnicos') setPerfilTecnico(null); }}
            className={`inline-flex items-center gap-2 px-3 sm:px-4 py-2.5 text-sm font-semibold border-b-2 -mb-px transition ${vista === id
              ? 'border-amber-500 text-white'
              : 'border-transparent text-slate-400 hover:text-slate-200'}`}
          >
            <Icon className="w-4 h-4" /> {label}
          </button>
        ))}
      </div>

      {vista === 'tecnicos' && (
        <PanelTecnicos
          tecnicos={tecnicos}
          reparaciones={reparaciones}
          perfil={perfilTecnico}
          setPerfil={setPerfilTecnico}
          onCambio={() => { fetchTecnicos(); fetchReparaciones(); }}
          onAbrirOrden={abrirEditar}
          onNuevaOrden={(nombre) => abrirNueva(nombre)}
        />
      )}

      {vista === 'ordenes' && (<>
      {/* Filtros y búsqueda */}
      <div className="space-y-3">
        <div className="flex gap-2 overflow-x-auto pb-1">
          {FILTROS.map(f => (
            <button
              key={f.id}
              onClick={() => setFiltro(f.id)}
              className={`shrink-0 px-3 py-1.5 rounded-lg text-xs font-semibold border transition ${filtro === f.id
                ? 'bg-amber-600 text-white border-amber-500'
                : 'bg-slate-900 text-slate-400 border-slate-800 hover:text-slate-200'}`}
            >
              {f.label} <span className="opacity-70">({contar(f.id)})</span>
            </button>
          ))}
        </div>
        <div className="relative">
          <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={busqueda}
            onChange={e => setBusqueda(e.target.value)}
            placeholder="Buscar por cliente, teléfono, equipo o IMEI..."
            className="w-full bg-slate-900 border border-slate-800 rounded-xl pl-9 pr-3 py-2 text-sm text-white"
          />
        </div>
      </div>

      {/* Tarjetas de órdenes */}
      {loading ? (
        <div className="text-center py-12 text-slate-500">Cargando órdenes de taller...</div>
      ) : lista.length === 0 ? (
        <div className="text-center py-12 text-slate-500 bg-slate-900/60 rounded-2xl border border-slate-800 text-sm px-4">
          {reparaciones.length === 0 ? 'Todavía no hay órdenes. Tocá "Nuevo presupuesto" para empezar.' : 'No hay órdenes en esta lista.'}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {lista.map(r => {
            const det = leerDetalle(r);
            const est = estadoInfo(r.estado);
            const wa = telefonoWhatsApp(r.cliente_telefono);
            const listo = r.estado === 'Listo para Retirar';
            return (
              <div key={r.id} className="bg-slate-900/90 border border-slate-800 p-4 sm:p-5 rounded-2xl shadow-lg flex flex-col justify-between gap-4 min-w-0">
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="font-bold text-white text-base break-words">{r.equipo}</h3>
                      <div className="text-xs text-slate-400 mt-0.5 break-words">
                        {r.cliente_nombre}{r.cliente_telefono && ` · ${r.cliente_telefono}`}
                      </div>
                      {r.fecha_ingreso && (
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          Ingreso: {new Date(r.fecha_ingreso).toLocaleDateString('es-AR')}
                        </div>
                      )}
                    </div>
                    <span className={`shrink-0 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${est.color}`}>
                      {est.label}
                    </span>
                  </div>

                  <div className="mt-3 p-3 bg-slate-800/50 rounded-xl text-xs space-y-1.5 border border-slate-800">
                    <div className="text-slate-300"><strong>Falla:</strong> {r.problema_reportado}</div>
                    {r.diagnostico_tecnico && <div className="text-slate-300"><strong>Diagnóstico:</strong> {r.diagnostico_tecnico}</div>}
                    <div className="text-slate-400"><strong>{tecnicosDe(r).length > 1 ? 'Técnicos:' : 'Técnico:'}</strong>{' '}
                      {tecnicosDe(r).map((t, i) => (
                        <React.Fragment key={t}>
                          {i > 0 && ' + '}
                          <button type="button" onClick={() => verTecnico(t)} className="text-amber-400 hover:underline">{t}</button>
                        </React.Fragment>
                      ))}
                    </div>
                    {r.imei && <div className="text-slate-400 font-mono break-all"><strong>IMEI:</strong> {r.imei}</div>}
                  </div>

                  {det.items.length > 0 && (
                    <div className="mt-3 space-y-1 text-xs">
                      {det.items.map((i, idx) => (
                        <div key={idx} className="flex justify-between gap-2 text-slate-400">
                          <span className="min-w-0 truncate">{(num(i.cantidad) || 1) > 1 ? `${i.cantidad} x ` : ''}{i.descripcion || 'Ítem'}</span>
                          <span className="font-mono shrink-0">{formatoMonto(num(i.precio) * (num(i.cantidad) || 1), det.moneda)}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="pt-3 border-t border-slate-800 space-y-3">
                  <div className="flex items-end justify-between gap-2">
                    <div>
                      <div className="text-[10px] text-slate-500 uppercase">Presupuesto</div>
                      <div className="text-lg font-bold text-white font-mono">{formatoMonto(totalItems(det.items), det.moneda)}</div>
                    </div>
                    <select
                      value={r.estado || ''}
                      onChange={e => { avisarSiQuedaLista(r, e.target.value); cambiarEstado(r, e.target.value); }}
                      className="bg-slate-800 border border-slate-700 rounded-lg px-2 py-1.5 text-xs text-white max-w-[60%]"
                      title="Cambiar estado"
                    >
                      {!ESTADOS.some(e => e.id === r.estado) && <option value={r.estado || ''}>{r.estado || 'Sin estado'}</option>}
                      {ESTADOS.map(e => <option key={e.id} value={e.id}>{e.label}</option>)}
                    </select>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <button
                      onClick={() => enviarWhatsApp(r)}
                      disabled={!wa}
                      title={wa ? `Enviar a ${mostrarTelefono(wa)}` : 'Falta un WhatsApp válido: tocá Editar'}
                      className="flex-1 min-w-[9rem] inline-flex items-center justify-center gap-1.5 px-3 py-2 bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-700 disabled:text-slate-400 text-white text-xs font-semibold rounded-lg transition"
                    >
                      <MessageCircle className="w-4 h-4" />
                      {!wa ? 'Sin WhatsApp' : listo ? 'Avisar que está listo' : 'Enviar presupuesto'}
                    </button>
                    {facturas[String(r.id)] ? (
                      <button
                        onClick={() => imprimirFactura(facturas[String(r.id)].id)}
                        className="inline-flex items-center gap-1.5 px-3 py-2 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-400 text-xs font-semibold rounded-lg border border-emerald-500/20 transition"
                      >
                        <Receipt className="w-3.5 h-3.5" /> {facturas[String(r.id)].tipo}
                      </button>
                    ) : (listo || r.estado === 'Entregado y Cobrado') && (
                      <button
                        onClick={() => abrirFactura(r)}
                        className="inline-flex items-center gap-1.5 px-3 py-2 bg-indigo-600/15 hover:bg-indigo-600/25 text-indigo-300 text-xs font-semibold rounded-lg border border-indigo-500/30 transition"
                      >
                        <Receipt className="w-3.5 h-3.5" /> Facturar
                      </button>
                    )}
                    <button
                      onClick={() => abrirEditar(r)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold rounded-lg border border-slate-700 transition"
                    >
                      <Pencil className="w-3.5 h-3.5" /> Editar
                    </button>
                    <button
                      onClick={() => borrar(r)}
                      title="Borrar orden"
                      className="inline-flex items-center px-2.5 py-2 text-rose-400 hover:bg-rose-500/10 text-xs rounded-lg transition"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      </>)}

      {facturando && (
        <FacturarModal inicial={facturando} onClose={() => setFacturando(null)} onEmitida={() => cargarFacturas()} />
      )}

      {/* Ventana de presupuesto / orden */}
      {showModal && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm overflow-y-auto p-2 sm:p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-3xl max-w-2xl w-full mx-auto my-2 sm:my-8 p-4 sm:p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3 gap-2">
              <h2 className="text-lg sm:text-xl font-bold text-white flex items-center gap-2">
                <ClipboardList className="w-5 h-5 text-amber-400" />
                {form.id ? 'Editar presupuesto / orden' : 'Nuevo presupuesto'}
              </h2>
              <button type="button" onClick={() => setShowModal(false)} className="text-slate-400 hover:text-white p-1"><X className="w-5 h-5" /></button>
            </div>

            <form onSubmit={(e) => handleSubmit(e, false)} className="space-y-4">
              {/* Cliente */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className={labelCls}>Cliente *</label>
                  <input value={form.cliente_nombre} onChange={e => setForm({ ...form, cliente_nombre: e.target.value })} placeholder="Nombre y apellido" className={inputCls} />
                </div>
                <div>
                  <label className={labelCls}>WhatsApp del cliente</label>
                  <input type="tel" inputMode="tel" value={form.cliente_telefono} onChange={e => setForm({ ...form, cliente_telefono: e.target.value })} placeholder="ej. 223 512-3456" className={inputCls} />
                  {form.cliente_telefono && (
                    <p className={`text-[11px] mt-1 ${waForm ? 'text-emerald-400' : 'text-rose-400'}`}>
                      {waForm ? `Se envía a ${mostrarTelefono(waForm)}` : 'Número incompleto: poné el código de área (ej. 223).'}
                    </p>
                  )}
                </div>
              </div>

              {/* Equipo */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className={labelCls}>Equipo / Modelo *</label>
                  <input value={form.equipo} onChange={e => setForm({ ...form, equipo: e.target.value })} placeholder="ej. iPhone 13 Pro" className={inputCls} />
                </div>
                <div>
                  <label className={labelCls}>IMEI / Serie</label>
                  <input value={form.imei} onChange={e => setForm({ ...form, imei: e.target.value })} placeholder="opcional" className={`${inputCls} font-mono`} />
                </div>
              </div>

              <div>
                <label className={labelCls}>Falla que cuenta el cliente *</label>
                <input value={form.problema_reportado} onChange={e => setForm({ ...form, problema_reportado: e.target.value })} placeholder="ej. Pantalla rota, no carga" className={inputCls} />
              </div>
              <div>
                <label className={labelCls}>Diagnóstico del técnico</label>
                <textarea rows={2} value={form.diagnostico_tecnico} onChange={e => setForm({ ...form, diagnostico_tecnico: e.target.value })} placeholder="ej. Hay que cambiar el módulo de pantalla" className={inputCls} />
              </div>

              {/* Presupuesto */}
              <div className="bg-slate-800/40 border border-slate-800 rounded-2xl p-3 sm:p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-sm font-bold text-white">Presupuesto</div>
                  <div className="flex rounded-lg border border-slate-700 overflow-hidden text-xs font-semibold">
                    {[['ARS', 'En pesos'], ['USD', 'En dólares']].map(([m, l]) => (
                      <button type="button" key={m} onClick={() => cambiarMoneda(m)}
                        className={`px-3 py-1.5 ${form.moneda === m ? 'bg-amber-600 text-white' : 'bg-slate-900 text-slate-400'}`}>{l}</button>
                    ))}
                  </div>
                </div>

                {/* Buscador de repuestos del stock */}
                <div className="relative">
                  <Package className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    value={buscaRepuesto}
                    onChange={e => setBuscaRepuesto(e.target.value)}
                    placeholder="Agregar repuesto del stock (escribí para buscar)..."
                    className={`${inputCls} pl-9`}
                  />
                  {sugerenciasRepuestos.length > 0 && (
                    <div className="absolute z-10 left-0 right-0 mt-1 bg-slate-900 border border-slate-700 rounded-xl shadow-xl overflow-hidden">
                      {sugerenciasRepuestos.map(it => (
                        <button
                          type="button"
                          key={it.id}
                          onClick={() => {
                            agregarItem({ descripcion: it.nombre, cantidad: 1, precio: precioInventario(it, form.moneda), tipo: 'repuesto' });
                            setBuscaRepuesto('');
                          }}
                          className="w-full text-left px-3 py-2 text-sm hover:bg-slate-800 flex justify-between gap-2"
                        >
                          <span className="text-slate-200 min-w-0 truncate">{it.nombre} <span className="text-slate-500 text-xs">· stock {it.stock_actual ?? 0}</span></span>
                          <span className="font-mono text-emerald-400 shrink-0">{formatoMonto(precioInventario(it, form.moneda), form.moneda)}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Renglones */}
                <div className="space-y-2">
                  <div className="hidden sm:grid grid-cols-12 gap-2 text-[10px] uppercase text-slate-500 px-1">
                    <span className="col-span-6">Detalle</span><span className="col-span-2 text-center">Cant.</span><span className="col-span-3">Precio</span>
                  </div>
                  {form.items.map((it, idx) => (
                    <div key={idx} className="grid grid-cols-12 gap-2 items-center border-b border-slate-800/60 sm:border-0 pb-2 sm:pb-0">
                      <input
                        value={it.descripcion}
                        onChange={e => setItem(idx, 'descripcion', e.target.value)}
                        placeholder={it.tipo === 'mano_obra' ? 'Mano de obra' : 'Repuesto'}
                        className={`${inputCls} col-span-12 sm:col-span-6`}
                      />
                      <input
                        type="number" inputMode="numeric" min="1" step="1"
                        value={it.cantidad}
                        onChange={e => setItem(idx, 'cantidad', e.target.value)}
                        title="Cantidad"
                        className={`${inputCls} col-span-3 sm:col-span-2 text-center`}
                      />
                      <input
                        type="number" inputMode="decimal" step="any"
                        value={it.precio}
                        onChange={e => setItem(idx, 'precio', e.target.value)}
                        placeholder={form.moneda === 'USD' ? 'US$' : '$'}
                        className={`${inputCls} col-span-7 sm:col-span-3 font-mono`}
                      />
                      <button type="button" onClick={() => quitarItem(idx)} title="Quitar renglón"
                        className="col-span-2 sm:col-span-1 flex justify-center text-slate-500 hover:text-rose-400 p-2">
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={() => agregarItem({ descripcion: '', cantidad: 1, precio: '', tipo: 'repuesto' })}
                    className="text-xs font-semibold px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-slate-300 hover:text-white">+ Repuesto</button>
                  <button type="button" onClick={() => agregarItem({ descripcion: 'Mano de obra', cantidad: 1, precio: '', tipo: 'mano_obra' })}
                    className="text-xs font-semibold px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-slate-300 hover:text-white">+ Mano de obra</button>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs text-slate-400 mb-1">Válido por (días)</label>
                    <input type="number" min="0" value={form.validez_dias} onChange={e => setForm({ ...form, validez_dias: e.target.value })} className={inputCls} />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-400 mb-1">Garantía</label>
                    <input value={form.garantia} onChange={e => setForm({ ...form, garantia: e.target.value })} placeholder="ej. 30 días" className={inputCls} />
                  </div>
                </div>

                <div className="flex items-end justify-between gap-2 border-t border-slate-700/60 pt-3">
                  <div className="text-xs text-slate-400">
                    {form.moneda === 'ARS'
                      ? `≈ US$ ${(totalForm / dolarCotiz).toLocaleString('es-AR', { maximumFractionDigits: 0 })}`
                      : `≈ $ ${Math.round(totalForm * dolarCotiz).toLocaleString('es-AR')}`}
                    <span className="text-slate-500"> (dólar ${dolarCotiz})</span>
                  </div>
                  <div className="text-right">
                    <div className="text-[10px] uppercase text-slate-500">Total</div>
                    <div className="text-xl font-bold font-mono text-emerald-400">{formatoMonto(totalForm, form.moneda)}</div>
                  </div>
                </div>
              </div>

              <div>
                <label className={labelCls}>Nota para el cliente</label>
                <input value={form.observaciones} onChange={e => setForm({ ...form, observaciones: e.target.value })} placeholder="ej. Demora estimada 48 hs" className={inputCls} />
              </div>

              <div>
                <label className={labelCls}>Técnicos que trabajan en el arreglo</label>
                <div className="flex flex-wrap gap-2">
                  {[...new Set([...nombresTecnicos, ...form.tecnicos])].map(t => {
                    const elegido = form.tecnicos.includes(t);
                    return (
                      <button
                        type="button"
                        key={t}
                        onClick={() => setForm(f => ({ ...f, tecnicos: elegido ? f.tecnicos.filter(x => x !== t) : [...f.tecnicos, t] }))}
                        className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition ${elegido
                          ? 'bg-amber-600 text-white border-amber-500'
                          : 'bg-slate-800 text-slate-400 border-slate-700 hover:text-slate-200'}`}
                      >
                        {elegido ? '✓ ' : ''}{t}
                      </button>
                    );
                  })}
                </div>
                <p className="text-[11px] text-slate-500 mt-1">
                  {form.tecnicos.length > 1
                    ? `Comparten el arreglo: en el ranking a cada uno le cuenta 1/${form.tecnicos.length}.`
                    : 'Podés elegir más de uno si comparten la tarea.'}
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className={labelCls}>Estado</label>
                  <select value={form.estado} onChange={e => setForm({ ...form, estado: e.target.value })} className={inputCls}>
                    {!ESTADOS.some(e => e.id === form.estado) && <option value={form.estado}>{form.estado}</option>}
                    {ESTADOS.map(e => <option key={e.id} value={e.id}>{e.label}</option>)}
                  </select>
                </div>
              </div>

              {error && <div className="text-sm text-rose-400 bg-rose-500/10 border border-rose-500/20 rounded-xl px-3 py-2">{error}</div>}

              <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 sm:gap-3 pt-3 border-t border-slate-800">
                <button type="button" onClick={() => setShowModal(false)} className="px-4 py-2 text-slate-400 text-sm">Cancelar</button>
                <button type="submit" disabled={guardando}
                  className="bg-slate-800 hover:bg-slate-700 border border-slate-700 text-white font-semibold px-5 py-2.5 rounded-xl text-sm disabled:opacity-50">
                  Guardar
                </button>
                <button type="button" disabled={guardando} onClick={(e) => handleSubmit(e, true)}
                  className="bg-emerald-600 hover:bg-emerald-500 text-white font-semibold px-5 py-2.5 rounded-xl text-sm shadow-lg shadow-emerald-600/30 inline-flex items-center justify-center gap-2 disabled:opacity-50">
                  <MessageCircle className="w-4 h-4" />
                  Guardar y enviar por WhatsApp
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

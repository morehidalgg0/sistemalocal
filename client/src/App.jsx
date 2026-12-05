import React, { useState, useEffect } from "react";
import { 
  LayoutDashboard, 
  TrendingUp, 
  Smartphone, 
  Package, 
  Wrench, 
  DollarSign, 
  Users, 
  CreditCard,
  Receipt,
  Menu, 
  X,
  RefreshCw,
  Sun,
  Moon,
  LogOut
} from "lucide-react";

import Dashboard from "./pages/Dashboard";
import Ventas from "./pages/Ventas";
import Dispositivos from "./pages/Dispositivos";
import Inventario from "./pages/Inventario";
import Taller from "./pages/Taller";
import Cajas from "./pages/Cajas";
import CuentasCorrientes from "./pages/CuentasCorrientes";
import GastosFinanzas from "./pages/GastosFinanzas";
import Arca from "./pages/Arca";
import Login from "./pages/Login";
import fallbackData from "./data/fallbackData";

// Última cotización conocida guardada en el navegador para evitar el salto a 1480
const DOLAR_CACHE_KEY = "newpoint_dolar_blue";
const THEME_KEY = "np_theme";

function getTheme() {
  try {
    return localStorage.getItem(THEME_KEY) || "dark";
  } catch {
    return "dark";
  }
}

function getDolarCache() {
  try {
    const c = JSON.parse(localStorage.getItem(DOLAR_CACHE_KEY));
    return c && parseFloat(c.venta) > 0 ? c : null;
  } catch {
    return null;
  }
}

function saveDolarCache(info) {
  try {
    if (info && parseFloat(info.venta) > 0) {
      localStorage.setItem(DOLAR_CACHE_KEY, JSON.stringify({ venta: info.venta, actualizado: info.actualizado, fuente: info.fuente }));
    }
  } catch {}
}

export default function App() {
  const [activeTab, setActiveTab] = useState("dashboard");
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [user, setUser] = useState(null);
  const [authChecking, setAuthChecking] = useState(true);
  // true cuando el login está apagado en el servidor (LOGIN_ACTIVO = false)
  const [sinLogin, setSinLogin] = useState(false);
  const [dashboardData, setDashboardData] = useState(null);
  const [config, setConfig] = useState(() => {
    const c = getDolarCache();
    return c ? { ...fallbackData.configuracion, dolar_blue: String(c.venta) } : fallbackData.configuracion;
  });
  const [dolarInfo, setDolarInfo] = useState(() => getDolarCache() || { venta: null, actualizado: null, fuente: null });
  const [actualizandoDolar, setActualizandoDolar] = useState(false);
  const [loading, setLoading] = useState(true);
  const [theme, setTheme] = useState(getTheme);

  useEffect(() => {
    document.documentElement.classList.toggle("light", theme === "light");
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {}
  }, [theme]);

  const calculateFallbackDashboard = () => {
    const dolar = parseFloat(fallbackData.configuracion?.dolar_blue || 1480);
    const stockDisp = (fallbackData.dispositivos || [])
      .filter(d => d.estado === "En Stock" || d.estado === "Señado")
      .reduce((a, d) => a + (parseFloat(d.costo_usd) || 0) + (parseFloat(d.costo_reparacion_usd) || 0), 0);
    const stockAcc = (fallbackData.inventario_items || [])
      .reduce((a, i) => a + ((parseFloat(i.costo_usd) || ((parseFloat(i.costo_pesos)||0)/dolar)) * (i.stock_actual || 0)), 0);
    let saldoUSD = 0, saldoARS = 0;
    (fallbackData.cuentas_caja || []).forEach(c => {
      const s = parseFloat(c.saldo_actual) || 0;
      if (c.moneda === "USD" || c.moneda === "USDT") saldoUSD += s;
      else if (c.moneda === "ARS") saldoARS += s;
    });
    const totalLiquido = saldoUSD + (saldoARS / dolar);
    const ventas = fallbackData.ventas || [];
    const gananciaMes = ventas.reduce((a, v) => a + (parseFloat(v.ganancia_usd) || 0), 0);
    const totalVendidos = ventas.length;
    const promedio = totalVendidos > 0 ? gananciaMes / totalVendidos : 0;

    const deudores = (fallbackData.deudas_deudores || []).filter(d => d.tipo === "DEUDOR" && d.estado !== "Cancelado");
    const totalDeudoresUSD = deudores.reduce((a, d) => a + (parseFloat(d.monto_pendiente) || 0), 0);

    const deudas = (fallbackData.deudas_deudores || []).filter(d => d.tipo === "DEUDA" && d.estado !== "Cancelado");
    const totalDeudasUSD = deudas.reduce((a, d) => a + (parseFloat(d.monto_pendiente) || 0), 0);

    const ccProv = (fallbackData.entidades_cc || [])
      .filter(e => e.tipo === "PROVEEDOR")
      .reduce((a, e) => a + (parseFloat(e.saldo_adeudado) || 0), 0);

    return {
      kpis: {
        capitalTotalUSD: stockDisp + stockAcc + totalLiquido,
        stockDispositivosUSD: stockDisp,
        stockAccesoriosUSD: stockAcc,
        totalLiquidoUSD: totalLiquido,
        saldoCajasUSD: saldoUSD,
        saldoCajasARS: saldoARS,
        gananciaMesUSD: gananciaMes,
        totalEquiposVendidos: totalVendidos,
        promedioGananciaPorTel: promedio,
        totalDeudoresUSD: totalDeudoresUSD,
        totalDeudasUSD: totalDeudasUSD,
        saldoCCProveedores: ccProv,
        dolarActual: dolar
      },
      equiposEnStock: (fallbackData.dispositivos || []).filter(d => d.estado === "En Stock").length,
      reparacionesActivas: (fallbackData.reparaciones || []).filter(r => r.estado !== "Entregado y Cobrado").length,
      ultimasVentas: (fallbackData.ventas || []).slice(-5).reverse(),
      ultimosMovimientos: (fallbackData.caja_movimientos || []).slice(-6).reverse()
    };
  };

  const fetchGlobalData = async () => {
    try {
      const [resDashRaw, resConf] = await Promise.all([
        fetch("/api/dashboard").then(r => r.ok ? r.json() : null).catch(() => null),
        fetch("/api/config").then(r => r.ok ? r.json() : null).catch(() => null)
      ]);
      if (resDashRaw && resDashRaw.kpis) {
        const cache = getDolarCache();
        const resDash = cache
          ? { ...resDashRaw, kpis: { ...resDashRaw.kpis, dolarActual: parseFloat(cache.venta) } }
          : resDashRaw;
        setDashboardData(resDash);
      } else {
        setDashboardData(calculateFallbackDashboard());
      }
      // La cotización del dólar la manda /api/dolar (guardada en el navegador):
      // la configuración trae un valor viejo, así que no dejamos que lo pise.
      const dolarGuardado = getDolarCache();
      const conf = (resConf && resConf.config) ? resConf.config : fallbackData.configuracion;
      setConfig(dolarGuardado ? { ...conf, dolar_blue: String(dolarGuardado.venta) } : conf);
    } catch (err) {
      console.warn("Using fallback dashboard data:", err);
      setDashboardData(calculateFallbackDashboard());
      const dolarGuardado = getDolarCache();
      setConfig(dolarGuardado ? { ...fallbackData.configuracion, dolar_blue: String(dolarGuardado.venta) } : fallbackData.configuracion);
    } finally {
      setLoading(false);
    }
  };

  // Trae la cotización guardada; el backend la refresca solo si tiene +12hs
  const fetchDolar = async () => {
    try {
      const r = await fetch("/api/dolar").then(r => r.ok ? r.json() : null).catch(() => null);
      if (r && r.venta) {
        saveDolarCache(r);
        setDolarInfo(r);
        setConfig(prev => ({ ...prev, dolar_blue: String(r.venta) }));
        setDashboardData(prev => prev ? { ...prev, kpis: { ...prev.kpis, dolarActual: parseFloat(r.venta) } } : prev);
      }
    } catch (err) {
      console.warn("No se pudo obtener cotización del dólar:", err);
    }
  };

  // Actualización manual desde InfoDolar Mar del Plata
  const actualizarDolarManual = async () => {
    if (actualizandoDolar) return;
    setActualizandoDolar(true);
    try {
      const r = await fetch("/api/dolar/refresh", { method: "POST" }).then(r => r.ok ? r.json() : null).catch(() => null);
      if (r && r.success) {
        const info = { venta: r.venta, actualizado: r.actualizado, fuente: r.fuente };
        saveDolarCache(info);
        setDolarInfo(info);
        setConfig(prev => ({ ...prev, dolar_blue: String(r.venta) }));
        setDashboardData(prev => prev ? { ...prev, kpis: { ...prev.kpis, dolarActual: parseFloat(r.venta) } } : prev);
        fetchGlobalData();
      }
    } finally {
      setTimeout(() => setActualizandoDolar(false), 600);
    }
  };

  // Verificamos la sesión al abrir la app.
  useEffect(() => {
    let alive = true;
    fetch("/api/auth/status")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!alive) return;
        if (data && data.authenticated && data.user) setUser(data.user);
        if (data && data.loginDesactivado) setSinLogin(true);
      })
      .catch(() => {})
      .finally(() => {
        if (alive) setAuthChecking(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  // Si cualquier request devuelve 401, volvemos al login.
  useEffect(() => {
    const onUnauthorized = () => setUser(null);
    window.addEventListener("np:unauthorized", onUnauthorized);
    return () => window.removeEventListener("np:unauthorized", onUnauthorized);
  }, []);

  // Los datos se cargan recién cuando hay sesión iniciada.
  useEffect(() => {
    if (!user) return;
    fetchGlobalData();
    fetchDolar();
  }, [user]);

  const handleLogout = async () => {
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } catch {}
    setUser(null);
    setDashboardData(null);
    setActiveTab("dashboard");
    setSidebarOpen(false);
  };

  if (authChecking) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center">
        <div className="w-8 h-8 rounded-full border-2 border-sky-500 border-t-transparent animate-spin" />
      </div>
    );
  }

  if (!user) {
    return <Login onLogin={setUser} />;
  }

  const navItems = [
    { id: "dashboard", label: "Panel General", icon: LayoutDashboard },
    { id: "ventas", label: "Facturación / Ventas", icon: TrendingUp },
    { id: "dispositivos", label: "Stock Celulares", icon: Smartphone },
    { id: "inventario", label: "Accesorios & Repuestos", icon: Package },
    { id: "taller", label: "Servicio Técnico", icon: Wrench },
    { id: "cajas", label: "Cajas & Bancos", icon: DollarSign },
    { id: "cc", label: "Cuentas Corrientes", icon: Users },
    { id: "gastos", label: "Gastos & Finanzas", icon: CreditCard },
    { id: "arca", label: "Facturación ARCA", icon: Receipt },
  ];

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex">
      {/* Mobile Sidebar Overlay */}
      {sidebarOpen && (
        <div 
          onClick={() => setSidebarOpen(false)}
          className="fixed inset-0 z-40 bg-black/60 backdrop-blur-sm xl:hidden"
        />
      )}

      {/* Sidebar Navigation */}
      <aside className={`
        fixed xl:static top-0 bottom-0 left-0 z-50
        w-64 bg-slate-900 border-r border-slate-800/80 flex flex-col justify-between
        transform transition-transform duration-300 ease-in-out
        ${sidebarOpen ? "translate-x-0" : "-translate-x-full xl:translate-x-0"}
      `}>
        <div>
          {/* Logo & Store Branding */}
          <div className="p-6 border-b border-slate-800 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-sky-600 to-indigo-500 flex items-center justify-center font-bold text-white shadow-lg shadow-sky-500/20">
                NP
              </div>
              <div>
                <h1 className="font-extrabold text-base tracking-tight text-white">NEW POINT</h1>
                <p className="text-[11px] text-sky-400 font-semibold uppercase tracking-wider">Gestión & Lab</p>
              </div>
            </div>
            <button 
              onClick={() => setSidebarOpen(false)}
              className="xl:hidden text-slate-400 hover:text-white"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Navigation Links */}
          <nav className="p-4 space-y-1.5">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => {
                    setActiveTab(item.id);
                    setSidebarOpen(false);
                  }}
                  className={`
                    w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl font-medium text-sm transition-all
                    ${isActive 
                      ? "bg-sky-600 text-white shadow-md shadow-sky-600/25 font-semibold" 
                      : "text-slate-400 hover:text-slate-200 hover:bg-slate-800/60"
                    }
                  `}
                >
                  <Icon className={`w-4 h-4 ${isActive ? "text-white" : "text-slate-400"}`} />
                  {item.label}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Footer info & System Status */}
        <div className="p-4 border-t border-slate-800/80 bg-slate-900/50 space-y-3">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-full bg-sky-600/20 text-sky-300 flex items-center justify-center text-xs font-bold uppercase shrink-0">
              {(user?.nombre || user?.email || "?").slice(0, 2)}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm text-slate-200 font-medium truncate">
                {user?.nombre || "Usuario"}
              </p>
              <p className="text-[11px] text-slate-500 truncate">{user?.email}</p>
            </div>
            {!sinLogin && (
              <button
                onClick={handleLogout}
                title="Cerrar sesión"
                className="p-2 rounded-lg text-slate-400 hover:text-red-400 hover:bg-red-500/10 transition-colors shrink-0"
              >
                <LogOut className="w-4 h-4" />
              </button>
            )}
          </div>
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Base de Datos:</span>
            <span className="inline-flex items-center gap-1.5 font-medium text-emerald-400">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
              Sincronizado
            </span>
          </div>
          <div className="text-[10px] text-slate-500 text-center pt-1">
            Sistema Local v1.0 • Optimizado
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <main className="flex-1 flex flex-col min-w-0 h-screen h-[100dvh] overflow-y-auto">
        {/* Top Navbar */}
        <header className="sticky top-0 z-30 bg-slate-950/80 backdrop-blur-md border-b border-slate-800/80 px-3 sm:px-6 py-3 sm:py-3.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setSidebarOpen(true)}
              className="xl:hidden p-2 text-slate-400 hover:text-white bg-slate-900 rounded-lg border border-slate-800"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="text-sm font-semibold text-slate-300 truncate">
              {navItems.find(i => i.id === activeTab)?.label}
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-2.5 text-xs font-mono shrink-0">
            <button
              onClick={() => setTheme(t => (t === "dark" ? "light" : "dark"))}
              title={theme === "dark" ? "Cambiar a tema claro" : "Cambiar a tema oscuro"}
              className="p-2 rounded-lg bg-slate-900 border border-slate-800 text-slate-400 hover:text-sky-400 transition-colors"
            >
              {theme === "dark" ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <div className="flex items-center gap-2 bg-slate-900 border border-slate-800 px-3 py-1.5 rounded-lg text-slate-300">
            <span className="hidden sm:inline">Dólar Blue:</span><span className="sm:hidden">USD</span>
            <strong className="text-emerald-400">${config?.dolar_blue || "1480"}</strong>
            <button
              onClick={actualizarDolarManual}
              title={
                dolarInfo?.actualizado
                  ? `Fuente: ${dolarInfo.fuente || "InfoDolar MDP"} • Últ. act.: ${new Date(dolarInfo.actualizado).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}`
                  : "Actualizar cotización (InfoDolar Mar del Plata)"
              }
              className="text-slate-500 hover:text-emerald-400 transition-colors disabled:opacity-50"
              disabled={actualizandoDolar}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${actualizandoDolar ? "animate-spin text-sky-400" : ""}`} />
            </button>
          </div>
          </div>
        </header>

        {/* Dynamic Page Rendering */}
        <div className="p-3 sm:p-6 w-full">
          {activeTab === "dashboard" && (
            <Dashboard 
              data={dashboardData} 
              config={config} 
              dolarInfo={dolarInfo}
              onNavigate={(tab) => setActiveTab(tab)} 
            />
          )}

          {activeTab === "ventas" && (
            <Ventas 
              config={config} 
              onDataChange={fetchGlobalData} 
            />
          )}

          {activeTab === "dispositivos" && (
            <Dispositivos 
              config={config} 
              onDataChange={fetchGlobalData} 
            />
          )}

          {activeTab === "inventario" && (
            <Inventario 
              config={config} 
              onDataChange={fetchGlobalData} 
            />
          )}

          {activeTab === "taller" && (
            <Taller 
              config={config} 
              onDataChange={fetchGlobalData} 
            />
          )}

          {activeTab === "cajas" && (
            <Cajas 
              config={config} 
              onDataChange={fetchGlobalData} 
            />
          )}

          {activeTab === "cc" && (
            <CuentasCorrientes 
              config={config} 
              onDataChange={fetchGlobalData} 
            />
          )}

          {activeTab === "arca" && <Arca />}

          {activeTab === "gastos" && (
            <GastosFinanzas 
              config={config} 
              onDataChange={fetchGlobalData} 
            />
          )}
        </div>
      </main>
    </div>
  );
}
